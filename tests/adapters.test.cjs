const deferred = require('./deferred.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const { setImmediate: tick } = require('node:timers/promises');

// Replace only the driver in the current test process. Exercise compiled adapters.
function load(t, name, driver, exports) {
  const entry = require.resolve('../packages/' + name);
  const dependency = createRequire(entry).resolve(driver);
  const previous = require.cache[dependency];
  require.cache[dependency] = { exports, loaded: true };
  t.after(() => {
    delete require.cache[entry];
    if (previous) require.cache[dependency] = previous;
    else delete require.cache[dependency];
  });
  return require(entry);
}
const routes = ['reply.123', 'request.save', 'event.saved'];
test('RabbitMQ waits for asynchronous work before ack, nacks failed delivery and confirms writes', async t => {
  const consumers = {},
    bindings = [],
    acks = [],
    nacks = [],
    errors = [];
  let confirm;
  const channel = Object.assign(new EventEmitter(), {
    prefetch() {},
    assertExchange() {},
    assertQueue: q => ({ queue: q || 'private' }),
    bindQueue: (q, e, k) => bindings.push([q, e, k]),
    consume: (q, cb) => {
      consumers[q] = cb;
    },
    ack: m => acks.push(m),
    nack: (m, all, requeue) => nacks.push([m, all, requeue]),
    publish: (exchange, key, data, options, cb) => {
      confirm = cb;
    },
  });
  const conn = Object.assign(new EventEmitter(), {
    createConfirmChannel: () => channel,
    close() {},
  });
  const { RabbitMqTransport } = load(t, 'rabbitmq', 'amqplib', { connect: async () => conn });
  const transport = new RabbitMqTransport();
  const work = deferred();
  await transport.open(
    routes,
    async (route, body) => {
      if (body === 'fail') throw new Error('reply publish failed');
      await work.promise;
    },
    e => errors.push(e),
  );
  assert.deepEqual(bindings, [
    ['private', 'cqrs.signals', 'reply.123'],
    ['private', 'cqrs.signals', 'event.saved'],
  ]);
  const msg = { content: Buffer.from('{}'), fields: {} };
  consumers['cqrs.request.save'](msg);
  await tick();
  assert.equal(acks.length, 0);
  work.resolve();
  await tick();
  assert.deepEqual(acks, [msg]);
  const bad = { content: Buffer.from('fail'), fields: { redelivered: true } };
  consumers['cqrs.request.save'](bad);
  await tick();
  assert.deepEqual(nacks, [[bad, false, false]]);
  assert.equal(errors.length, 1);
  let settled = false;
  const sent = transport.send('request.save', '{}').then(() => {
    settled = true;
  });
  await tick();
  assert.equal(settled, false);
  confirm(null);
  await sent;
  assert.equal(settled, true);
  await transport.close();
});
test('MQTT uses shared request filters, unique replies, and ordinary event subscriptions', async t => {
  let filters, opts;
  const client = Object.assign(new EventEmitter(), {
    connected: true,
    subscribeAsync: async s => {
      filters = s;
      return s.map(() => ({ qos: 1 }));
    },
    publishAsync: async (topic, body, o) => {
      opts = { topic, body, o };
    },
    endAsync: async () => {},
  });
  const { MqttTransport } = load(t, 'mqtt', 'mqtt', { connectAsync: async () => client });
  const transport = new MqttTransport({ url: 'mqtt://localhost' });
  const incoming = [];
  await transport.open(routes, async (...args) => incoming.push(args), assert.fail);
  assert.deepEqual(filters, [
    'cqrs/reply.123',
    '$share/workers/cqrs/request.save',
    'cqrs/event.saved',
  ]);
  client.emit('message', 'cqrs/request.save', Buffer.from('{}'));
  assert.deepEqual(incoming, [['request.save', '{}']]);
  await transport.send('reply.123', '{}');
  assert.deepEqual(opts, { topic: 'cqrs/reply.123', body: '{}', o: { qos: 1, retain: false } });
  await transport.close();
});
test('Kafka uses stable work groups, private reply consumers, awaited processing and cleanup', async t => {
  const groups = [],
    created = [],
    deleted = [],
    sent = [];
  const base = { connect() {}, disconnect() {} };
  class Kafka {
    producer() {
      return { ...base, send: args => sent.push(args) };
    }
    admin() {
      return {
        ...base,
        listTopics: () => ['cqrs.event.saved'],
        createTopics: ({ topics }) => created.push(topics[0].topic),
        deleteTopics: ({ topics }) => deleted.push(...topics),
      };
    }
    consumer({ groupId }) {
      const group = { groupId };
      groups.push(group);
      return {
        ...base,
        events: {},
        on() {},
        subscribe: opts => Object.assign(group, opts),
        run: opts => Object.assign(group, opts),
      };
    }
  }
  const { KafkaTransport } = load(t, 'kafka', 'kafkajs', { Kafka, Partitioners: {} });
  const transport = new KafkaTransport({ client: { brokers: ['localhost'] } });
  const incoming = [];
  await transport.open(routes, async (...args) => incoming.push(args), assert.fail);
  assert.equal(groups.length, 3);
  assert.equal(groups[2].groupId, 'cqrs.workers.request.save');
  assert.equal(groups[1].fromBeginning, false);
  assert.deepEqual(groups[0].topics, ['cqrs.reply.123']);
  await groups[2].eachMessage({
    topic: 'cqrs.request.save',
    message: { value: Buffer.from('{}') },
  });
  assert.deepEqual(incoming, [['request.save', '{}']]);
  await transport.send('reply.123', '{}');
  assert.equal(sent[0].topic, 'cqrs.reply.123');
  await Promise.all(Array.from({ length: 8 }, () => transport.send('request.new', '{}')));
  assert.deepEqual(created, ['cqrs.reply.123', 'cqrs.request.save', 'cqrs.request.new']);
  await transport.close();
  assert.deepEqual(deleted, ['cqrs.reply.123']);
});
