import { IClientOptions } from 'mqtt';
import { Transport, Receiver, Reporter, Route } from './protocol';
export interface MqttTransportOptions {
    url: string;
    namespace?: string;
    client?: IClientOptions;
}
/** Requires MQTT 5 shared subscriptions. Use a unique clientId per instance. */
export declare class MqttTransport implements Transport {
    private readonly options;
    private client?;
    private readonly prefix;
    constructor(options: MqttTransportOptions);
    open(routes: readonly Route[], receive: Receiver, report: Reporter): Promise<void>;
    send(route: Route, body: string): Promise<void>;
    close(): Promise<void>;
}
