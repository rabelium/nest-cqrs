import { connect, headers, NodeConnectionOptions, NatsConnection } from '@nats-io/transport-node';
import { Transport, Receiver, Reporter, Route, namespace } from '@rabelium/cqrs';

export interface NatsTransportOptions {
  namespace?: string;
  client?: NodeConnectionOptions;
  headers?: Readonly<Record<string, string>>;
}
export class NatsTransport implements Transport {
  private connection?: NatsConnection;
  private readonly prefix: string;
  constructor(private readonly options: NatsTransportOptions = {}) {
    this.prefix = namespace(options.namespace) + '.';
  }
  async open(routes: readonly Route[], receive: Receiver, report: Reporter) {
    const nc = (this.connection = await connect(this.options.client ?? {}));
    void nc.closed().then(error => {
      if (error) report(error);
    });
    for (const route of routes) {
      nc.subscribe(this.prefix + route, {
        queue: route.startsWith('request.') ? 'workers' : undefined,
        callback: (err, msg) => {
          if (err) report(err);
          else void receive(route, msg.string()).catch(report);
        },
      });
    }
    await nc.flush();
  }
  async send(route: Route, body: string) {
    if (!this.connection || this.connection.isClosed()) throw new Error('NATS is closed');
    const metadata = this.options.headers;
    const outgoing = metadata && headers();
    if (metadata && outgoing) {
      for (const [key, value] of Object.entries(metadata)) outgoing.set(key, value);
    }
    this.connection.publish(this.prefix + route, body, { headers: outgoing });
    await this.connection.flush();
  }
  async close() {
    await this.connection?.close();
  }
}
