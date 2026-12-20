import { connect, ChannelModel, ConfirmChannel, ConsumeMessage, Options } from 'amqplib';
import { Transport, Receiver, Reporter, Route, namespace } from '@rabelium/cqrs';

export interface RabbitMqTransportOptions {
  url?: string | Options.Connect;
  namespace?: string;
  prefetch?: number;
}
export class RabbitMqTransport implements Transport {
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private readonly prefix: string;
  private readonly exchange: string;
  constructor(private readonly options: RabbitMqTransportOptions = {}) {
    this.prefix = namespace(options.namespace) + '.';
    this.exchange = this.prefix + 'signals';
  }
  async open(routes: readonly Route[], receive: Receiver, report: Reporter) {
    const conn = (this.connection = await connect(this.options.url ?? 'amqp://localhost'));
    conn.on('error', report);
    const ch = (this.channel = await conn.createConfirmChannel());
    ch.on('error', report);
    await ch.prefetch(this.options.prefetch ?? 8);
    await ch.assertExchange(this.exchange, 'direct', { durable: true });
    const consume = async (queue: string, route?: Route) => {
      await ch.consume(
        queue,
        (msg: ConsumeMessage | null) => {
          if (!msg) {
            report(new Error('RabbitMQ consumer cancelled'));
            return;
          }
          const target = route ?? (msg.fields.routingKey as Route);
          void receive(target, msg.content.toString())
            .then(
              () => ch.ack(msg),
              error => {
                report(error);
                // Bound retries. Configure a dead-letter policy on the broker.
                ch.nack(msg, false, !msg.fields.redelivered);
              },
            )
            .catch(report);
        },
        { noAck: false },
      );
    };
    const ephemeral = await ch.assertQueue('', {
      exclusive: true,
      autoDelete: true,
      durable: false,
    });
    for (const route of routes.filter(r => !r.startsWith('request.')))
      await ch.bindQueue(ephemeral.queue, this.exchange, route);
    await consume(ephemeral.queue);
    for (const route of routes.filter(r => r.startsWith('request.'))) {
      await ch.assertQueue(this.prefix + route, { durable: true });
      await consume(this.prefix + route, route);
    }
  }
  async send(route: Route, body: string) {
    const ch = this.channel;
    if (!ch) throw new Error('RabbitMQ is closed');
    const request = route.startsWith('request.');
    if (request) await ch.assertQueue(this.prefix + route, { durable: true });
    await new Promise<void>((resolve, reject) => {
      ch.publish(
        request ? '' : this.exchange,
        request ? this.prefix + route : route,
        Buffer.from(body),
        { persistent: request, contentType: 'application/json' },
        err => (err ? reject(err) : resolve()),
      );
    });
  }
  async close() {
    this.channel = undefined;
    await this.connection?.close();
  }
}
