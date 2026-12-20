import { Options } from 'amqplib';
import { Transport, Receiver, Reporter, Route } from './protocol';
export interface RabbitMqTransportOptions {
    url?: string | Options.Connect;
    namespace?: string;
    prefetch?: number;
}
export declare class RabbitMqTransport implements Transport {
    private readonly options;
    private connection?;
    private channel?;
    private readonly prefix;
    private readonly exchange;
    constructor(options?: RabbitMqTransportOptions);
    open(routes: readonly Route[], receive: Receiver, report: Reporter): Promise<void>;
    send(route: Route, body: string): Promise<void>;
    close(): Promise<void>;
}
