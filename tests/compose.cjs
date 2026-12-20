// Force the dedicated test command to use only the loopback ports in compose.yaml.
Object.assign(process.env, {
  REDIS_URL: 'redis://127.0.0.1:16379',
  NATS_URL: 'nats://127.0.0.1:14222',
  AMQP_URL: 'amqp://127.0.0.1:15672',
  MQTT_URL: 'mqtt://127.0.0.1:11883',
  KAFKA_BROKERS: '127.0.0.1:19092',
});
