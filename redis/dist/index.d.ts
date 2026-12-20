import { RedisOptions } from 'ioredis';
import { Transport, Receiver, Reporter, Route } from './protocol';
export interface RedisTransportOptions {
    url?: string;
    client?: RedisOptions;
    namespace?: string;
    /** Must exceed the longest handler duration. Redis 6.2+ is required. */
    reclaimMs?: number;
}
export declare class RedisTransport implements Transport {
    private readonly options;
    private readonly prefix;
    private readonly reclaimMs;
    private readonly consumer;
    private pub?;
    private readonly connections;
    private readonly loops;
    private stopped;
    constructor(options?: RedisTransportOptions);
    open(routes: readonly Route[], receive: Receiver, report: Reporter): Promise<void>;
    private consume;
    send(route: Route, body: string): Promise<void>;
    close(): Promise<void>;
}
