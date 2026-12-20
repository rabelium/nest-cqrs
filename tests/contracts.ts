import { EventBus, Message, QueryHandler, CqrsModule } from '../packages/core';
import { RedisTransport } from '../packages/redis';
import { NatsTransport } from '../packages/nats';
import { MqttTransport } from '../packages/mqtt';
import { KafkaTransport } from '../packages/kafka';
import { RabbitMqTransport } from '../packages/rabbitmq';
interface Messages {
  'users.get': Message<{ id: string }, { name: string }>;
  'users.created': Message<{ name: string }>;
  health: Message<void, boolean>;
}
export class Consumer {
  constructor(private readonly bus: EventBus<Messages>) {}
  @QueryHandler('users.get')
  async get({ id }: { id: string }) {
    return { name: id };
  }
  async test() {
    const result = await this.bus.execute('users.get', { id: '1' });
    await this.bus.emit('users.created', result);
    await this.bus.execute('health');
    this.bus.handle('health', () => true);
    // @ts-expect-error unknown pattern
    await this.bus.execute('missing', 1);
    // @ts-expect-error wrong payload type
    await this.bus.execute('users.get', { id: 1 });
    // @ts-expect-error required payload
    await this.bus.execute('users.get');
    // @ts-expect-error return type
    this.bus.handle('health', () => 3);
    // @ts-expect-error unknown field
    return result.secret;
  }
}
for (const transport of [
  new RedisTransport(),
  new NatsTransport(),
  new MqttTransport({ url: 'mqtt://localhost' }),
  new KafkaTransport({ client: { brokers: ['localhost:9092'] } }),
  new RabbitMqTransport(),
])
  CqrsModule.forRoot({ transport });
