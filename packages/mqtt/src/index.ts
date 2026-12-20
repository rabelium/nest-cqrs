import { connectAsync, MqttClient, IClientOptions } from 'mqtt';
import { Transport, Receiver, Reporter, Route, namespace } from '@rabelium/cqrs';

export interface MqttTransportOptions {
  url: string;
  namespace?: string;
  client?: IClientOptions;
}
/** Requires MQTT 5 shared subscriptions. Use a unique clientId per instance. */
export class MqttTransport implements Transport {
  private client?: MqttClient;
  private readonly prefix: string;
  constructor(private readonly options: MqttTransportOptions) {
    this.prefix = namespace(options.namespace) + '/';
  }
  async open(routes: readonly Route[], receive: Receiver, report: Reporter) {
    const client = (this.client = await connectAsync(this.options.url, {
      reconnectPeriod: 0,
      ...this.options.client,
      protocolVersion: 5,
    }));
    client.on('error', report);
    client.on('message', (topic, buffer) => {
      const route = topic.slice(this.prefix.length) as Route;
      if (routes.includes(route)) void receive(route, buffer.toString()).catch(report);
    });
    const filters = routes.map(
      route => (route.startsWith('request.') ? '$share/workers/' : '') + this.prefix + route,
    );
    const grants = await client.subscribeAsync(filters, { qos: 1 });
    if (grants.some(g => Number(g.qos) > 2)) throw new Error('MQTT broker rejected subscriptions');
  }
  async send(route: Route, body: string) {
    if (!this.client?.connected) throw new Error('MQTT is disconnected');
    await this.client.publishAsync(this.prefix + route, body, { qos: 1, retain: false });
  }
  async close() {
    await this.client?.endAsync(true);
  }
}
