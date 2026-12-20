import { NodeConnectionOptions } from '@nats-io/transport-node';
import { Transport, Receiver, Reporter, Route } from './protocol';
export interface NatsTransportOptions {
    namespace?: string;
    client?: NodeConnectionOptions;
    headers?: Readonly<Record<string, string>>;
}
export declare class NatsTransport implements Transport {
    private readonly options;
    private connection?;
    private readonly prefix;
    constructor(options?: NatsTransportOptions);
    open(routes: readonly Route[], receive: Receiver, report: Reporter): Promise<void>;
    send(route: Route, body: string): Promise<void>;
    close(): Promise<void>;
}
