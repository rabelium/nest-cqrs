const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { EventBus, MemoryTransport, MemoryHub, CqrsError } = require('../packages/core');

const { REDIS_URL, NATS_URL, MQTT_URL, AMQP_URL, KAFKA_BROKERS } = process.env;
const hub = new MemoryHub();
const factories = {
  memory: () => new MemoryTransport(hub),
  redis:
    REDIS_URL &&
    (namespace => new (require('../packages/redis').RedisTransport)({ url: REDIS_URL, namespace })),
  nats:
    NATS_URL &&
    (namespace =>
      new (require('../packages/nats').NatsTransport)({
        client: { servers: NATS_URL },
        namespace,
      })),
  mqtt:
    MQTT_URL &&
    (namespace => new (require('../packages/mqtt').MqttTransport)({ url: MQTT_URL, namespace })),
  rabbitmq:
    AMQP_URL &&
    (namespace =>
      new (require('../packages/rabbitmq').RabbitMqTransport)({ url: AMQP_URL, namespace })),
  kafka:
    KAFKA_BROKERS &&
    (namespace =>
      new (require('../packages/kafka').KafkaTransport)({
        client: { brokers: KAFKA_BROKERS.split(',') },
        namespace,
      })),
};
for (const [name, create] of Object.entries(factories)) {
  test(
    name + ' | two replicas, concurrent replies, deadlines, errors and fan-out',
    { skip: !create, timeout: 120000 },
    async t => {
      const ns = 'test_' + randomUUID();
      const writes = [],
        events = [],
        errors = [];
      const make = () =>
        new EventBus({ transport: create(ns), timeoutMs: 15000, onError: e => errors.push(e) });
      const nodes = [make(), make(), make(), make()];
      t.after(async () => {
        await Promise.all(nodes.map(bus => bus.close()));
      });
      const [a, b, ...workers] = nodes;
      for (const [i, bus] of workers.entries()) {
        bus.handle('save', async value => {
          if (value === null) {
            await wait(100);
            return null;
          }
          if (value < 0) throw new CqrsError('BAD_INPUT', 'Invalid', { value });
          await wait(value % 3);
          writes.push(value);
          return { value };
        });
        bus.on('created', v => events.push([i, v]));
      }
      for (const bus of nodes) await bus.start();
      const values = Array.from({ length: 12 }, (_, i) => i);
      const results = await Promise.all(values.map(v => (v % 2 ? a : b).execute('save', v)));
      assert.deepEqual(
        results.map(r => r.value),
        values,
      );
      await assert.rejects(a.execute('save', null, { timeoutMs: 25 }), { code: 'TIMEOUT' });
      await assert.rejects(a.execute('save', -1), { code: 'BAD_INPUT', details: { value: -1 } });
      await a.emit('created', 42);
      for (let i = 0; i < 100 && events.length < 2; i++) await wait(30);
      await wait(50);
      assert.deepEqual(events.sort(), [
        [0, 42],
        [1, 42],
      ]);
      assert.deepEqual(
        writes.sort((x, y) => x - y),
        values,
      );
      assert.deepEqual(errors, []);
    },
  );
}
test(
  'redis | reclaims abandoned work, skips expired writes and removes acknowledged records',
  { skip: !REDIS_URL, timeout: 10000 },
  async t => {
    const Redis = require('node:module').createRequire(require.resolve('../packages/redis'))(
      'ioredis',
    );
    const { RedisTransport } = require('../packages/redis');
    const namespace = 'test_' + randomUUID();
    const client = new Redis(REDIS_URL);
    const key = namespace + ':request.save';
    const values = [];
    const worker = new EventBus({
      transport: new RedisTransport({ url: REDIS_URL, namespace, reclaimMs: 100 }),
    });
    t.after(async () => {
      await worker.close();
      await client.del(key);
      client.disconnect();
    });
    await client.xgroup('CREATE', key, 'workers', '0', 'MKSTREAM');
    for (const payload of [1, 2]) {
      await client.xadd(
        key,
        '*',
        'json',
        JSON.stringify({
          id: randomUUID(),
          from: randomUUID(),
          payload,
          expiresAt: Date.now() + (payload === 1 ? -100 : 9000),
        }),
      );
    }
    await client.xreadgroup('GROUP', 'workers', 'abandoned', 'COUNT', 2, 'STREAMS', key, '>');
    await wait(150);
    worker.handle('save', v => values.push(v));
    await worker.start();
    for (let i = 0; i < 100 && (await client.xlen(key)); i++) await wait(35);
    assert.deepEqual(values, [2]);
    assert.equal(await client.xlen(key), 0);
  },
);

test('nats | sends configured headers on the wire', { skip: !NATS_URL, timeout: 5000 }, async t => {
  const { connect } = require('node:module').createRequire(require.resolve('../packages/nats'))(
    '@nats-io/transport-node',
  );
  const { NatsTransport } = require('../packages/nats');
  const namespace = 'test_' + randomUUID();
  const client = { servers: NATS_URL };
  const nc = await connect(client);
  t.after(() => nc.close());
  const inbox = nc.subscribe(namespace + '.event.created', { max: 1 });
  await nc.flush();
  const bus = new EventBus({
    transport: new NatsTransport({ namespace, client, headers: { 'X-Source': 'test' } }),
  });
  t.after(() => bus.close());
  await bus.start();
  await bus.emit('created', 42);
  const { value } = await inbox[Symbol.asyncIterator]().next();
  assert.equal(value.headers.get('X-Source'), 'test');
  assert.deepEqual(value.json(), { payload: 42 });
});
