import { KafkaConfig } from 'kafkajs';
import { Transport, Receiver, Reporter, Route } from './protocol';
export interface KafkaTransportOptions {
    client: KafkaConfig;
    namespace?: string;
    partitions?: number;
    replicationFactor?: number;
}
/** One group per command pattern. Events and replies use a separate consumer
 * to avoid blocking nested RPCs behind the handler awaiting a response. */
export declare class KafkaTransport implements Transport {
    private readonly options;
    private readonly prefix;
    private readonly kafka;
    private readonly producer;
    private readonly admin;
    private readonly consumers;
    private readonly topics;
    private replyTopic?;
    constructor(options: KafkaTransportOptions);
    private ensure;
    private prepare;
    open(routes: readonly Route[], receive: Receiver, report: Reporter): Promise<void>;
    send(route: Route, body: string): Promise<void>;
    close(): Promise<void>;
}
