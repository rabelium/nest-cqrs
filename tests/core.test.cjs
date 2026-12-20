const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const {
  EventBus,
  MemoryTransport,
  CqrsError,
  RequestTimeoutError,
  CqrsModule,
  CommandHandler,
  EventHandler,
  QueryHandler,
} = require('../packages/core');
const { NestFactory } = require('@nestjs/core');
const { Module, Controller } = require('@nestjs/common');

test('Discovery finds providers and controllers in a standalone Nest context', async t => {
  const log = [];
  class Service {
    async save(value) {
      log.push(value);
      return 123;
    }
  }
  class Api {
    load() {
      return 456;
    }
    created(value) {
      log.push(value);
    }
  }
  Controller()(Api);
  const bind = (type, method, decorator) =>
    decorator(type.prototype, method, Object.getOwnPropertyDescriptor(type.prototype, method));
  bind(Service, 'save', CommandHandler('save'));
  bind(Api, 'load', QueryHandler('load'));
  bind(Api, 'created', EventHandler('created'));
  class Root {}
  Module({ imports: [CqrsModule.forRoot()], providers: [Service], controllers: [Api] })(Root);
  const app = await NestFactory.createApplicationContext(Root, {
    logger: false,
    abortOnError: false,
  });
  t.after(() => app.close());
  const bus = app.get(EventBus);
  assert.equal(await bus.execute('save', 1), 123);
  assert.equal(await bus.execute('load'), 456);
  await bus.emit('created', 2);
  assert.deepEqual(log, [1, 2]);
});

test('registration, readiness, duplicate patterns, lifecycle and pending cancellation', async () => {
  const bus = new EventBus();
  await assert.rejects(bus.execute('x'), { code: 'NOT_READY' });
  bus.handle('x', () => 1);
  assert.throws(() => bus.handle('x', () => 2), /Duplicate/);
  assert.throws(() => bus.on('x.*', () => {}), /Invalid/);
  await bus.start();
  assert.throws(() => bus.on('late', () => {}), /before/);
  const cancelled = assert.rejects(bus.execute('missing'), { code: 'CLOSED' });
  await bus.close();
  await cancelled;
  await bus.close();
  await assert.rejects(bus.emit('x', {}), { code: 'NOT_READY' });
});
test('timeout rejects, late reply is ignored, transport stays usable', async t => {
  const bus = new EventBus({ timeoutMs: 100 });
  t.after(() => bus.close());
  bus.handle('delay', async n => {
    await wait(n);
    return n;
  });
  await bus.start();
  await assert.rejects(bus.execute('delay', 30, { timeoutMs: 5 }), RequestTimeoutError);
  await wait(35);
  assert.equal(await bus.execute('delay', 1), 1);
  await assert.rejects(bus.execute('none', null, { timeoutMs: 10 }), RequestTimeoutError);
  assert.equal(bus.pending.size, 0);
});
test('nested messages, multiple event subscribers, structured errors and redaction', async t => {
  const errors = [],
    values = [];
  const bus = new EventBus({ onError: err => errors.push(err) });
  t.after(() => bus.close());
  bus.on('created', v => values.push(v));
  bus.on('created', v => values.push(v * 2));
  bus.on('created', () => {
    throw new Error('event failure');
  });
  bus.handle('inner', () => {
    throw new CqrsError('EXISTS', 'Exists', { id: 2 }, false);
  });
  bus.handle('outer', () => bus.execute('inner'));
  bus.handle('secret', () => {
    throw new Error('connection string');
  });
  bus.handle('undefined', () => undefined);
  await bus.start();
  await bus.emit('created', 2);
  assert.deepEqual(values, [2, 4]);
  await assert.rejects(bus.execute('outer'), {
    code: 'EXISTS',
    message: 'Exists',
    details: { id: 2 },
  });
  await assert.rejects(bus.execute('secret'), { code: 'INTERNAL', message: 'Request failed' });
  assert.equal(await bus.execute('undefined'), undefined);
  assert.equal(errors.length, 2);
});
test('malformed frame is isolated and synchronous replies are matched', async t => {
  const errors = [];
  const transport = new MemoryTransport();
  transport.open = async (routes, receive) => {
    transport.receive = receive;
  };
  transport.send = async (_, json) => {
    const { id, from } = JSON.parse(json);
    await transport.receive('reply.' + from, '{');
    await transport.receive('reply.' + from, JSON.stringify({ id, payload: 123 }));
  };
  const bus = new EventBus({ transport, onError: e => errors.push(e) });
  t.after(() => bus.close());
  await bus.start();
  assert.equal(await bus.execute('x'), 123);
  assert.equal(errors.length, 1);
});
test('failed startup closes the transport and publishing failures clean up pending calls', async () => {
  let closed = 0;
  const fail = () => {
    throw new Error('offline');
  };
  const transport = {
    open: fail,
    send: fail,
    close: async () => {
      closed++;
    },
  };
  await assert.rejects(new EventBus({ transport }).start(), /offline/);
  assert.equal(closed, 1);
  const bus = new EventBus({ transport: { ...transport, open: async () => {} } });
  await bus.start();
  await assert.rejects(bus.execute('x'), /offline/);
  assert.equal(bus.pending.size, 0);
  await bus.close();
});
test('inbound validation can reject an unsafe request before the handler runs', async t => {
  let writes = 0;
  const bus = new EventBus({
    validate: (pattern, data) => {
      if (pattern === 'save' && typeof data !== 'number')
        throw new CqrsError('INVALID', 'Expected a number');
    },
  });
  t.after(() => bus.close());
  bus.handle('save', () => ++writes);
  await bus.start();
  await assert.rejects(bus.execute('save', 'bad'), { code: 'INVALID' });
  assert.equal(writes, 0);
  assert.equal(await bus.execute('save', 3), 1);
});
test('a queued request arriving during startup can make a nested request once ready', async t => {
  const { randomUUID } = require('node:crypto');
  const ready = Promise.withResolvers();
  class Queued extends MemoryTransport {
    async open(routes, receive, report) {
      await super.open(routes, receive, report);
      const from = randomUUID();
      void receive(
        'request.queued',
        JSON.stringify({ from, id: randomUUID(), expiresAt: Date.now() + 1000 }),
      ).catch(ready.reject);
      await tick();
    }
  }
  async function tick() {
    await wait(5);
  }
  const bus = new EventBus({ transport: new Queued(), onError: ready.reject });
  t.after(() => bus.close());
  bus.handle('queued', async () => ready.resolve(await bus.execute('nested')));
  bus.handle('nested', () => 5);
  await bus.start();
  assert.equal(await ready.promise, 5);
});

test('closing during startup releases late resources once and waits for cleanup', async () => {
  const opening = Promise.withResolvers();
  const cleanup = Promise.withResolvers();
  const calls = [];
  const transport = {
    async open() {
      await opening.promise;
      calls.push('opened');
    },
    async close() {
      calls.push('closing');
      await cleanup.promise;
      calls.push('closed');
    },
  };
  const bus = new EventBus({ transport });
  assert.throws(() => new EventBus({ transport }), /fresh transport/);
  const started = assert.rejects(bus.start(), /closed during startup/);
  const closed = bus.close();
  assert.equal(closed, bus.close());
  opening.resolve();
  await wait(0);
  assert.deepEqual(calls, ['opened', 'closing']);
  cleanup.resolve();
  await Promise.all([closed, started]);
  assert.deepEqual(calls, ['opened', 'closing', 'closed']);
});

test('a request expiring during validation cannot start a write', async t => {
  const validate = Promise.withResolvers();
  let writes = 0;
  const bus = new EventBus({ validate: () => validate.promise });
  t.after(() => bus.close());
  bus.handle('save', () => ++writes);
  await bus.start();
  await assert.rejects(bus.execute('save', 1, { timeoutMs: 10 }), RequestTimeoutError);
  await wait(5);
  validate.resolve();
  await wait(0);
  assert.equal(writes, 0);
});

test('a delayed event loop cannot accept an overdue reply', async t => {
  const now = t.mock.method(Date, 'now', () => 1000);
  const transport = new MemoryTransport();
  transport.open = async (_, receive) => {
    transport.receive = receive;
  };
  transport.send = async (_, json) => {
    const { id, from, expiresAt } = JSON.parse(json);
    now.mock.mockImplementation(() => expiresAt + 1);
    await transport.receive('reply.' + from, JSON.stringify({ id, payload: 42 }));
  };
  const bus = new EventBus({ transport });
  t.after(() => bus.close());
  await bus.start();
  await assert.rejects(bus.execute('save', 1), RequestTimeoutError);
});

test('invalid JavaScript input is rejected before routing', async t => {
  const { namespace } = require('../packages/core');
  assert.throws(() => namespace(null), /namespace/);
  assert.throws(() => new EventBus({ timeoutMs: Infinity }), RangeError);
  const bus = new EventBus();
  t.after(() => bus.close());
  for (const invalid of [null, '', '.a', 'a.', 'a..b', 'a.*', 'a'.repeat(141)]) {
    assert.throws(() => bus.on(invalid, () => {}), /pattern/);
  }
  bus.handle('prefix.' + 'x'.repeat(133), () => true);
  await bus.start();
  await assert.rejects(bus.execute(undefined), /pattern/);
  await assert.rejects(bus.execute('save', {}, { timeoutMs: 0 }), RangeError);
});

test('Nest rejects handlers whose provider lifetime is shorter than the bus', async () => {
  const { Injectable, Scope } = require('@nestjs/common');
  for (const scope of [Scope.REQUEST, Scope.TRANSIENT]) {
    class Worker {
      handle() {
        return 1;
      }
    }
    Injectable({ scope })(Worker);
    QueryHandler('load')(
      Worker.prototype,
      'handle',
      Object.getOwnPropertyDescriptor(Worker.prototype, 'handle'),
    );
    class Root {}
    Module({ imports: [CqrsModule.forRoot()], providers: [Worker] })(Root);
    await assert.rejects(
      NestFactory.createApplicationContext(Root, { logger: false, abortOnError: false }),
      /singleton handlers/,
    );
  }
});
