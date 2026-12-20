import type { Route, Receiver, Transport } from './protocol';
export * from './protocol';
/** One shared hub simulates multiple nodes. Each bus owns its own transport. */
export declare class MemoryHub {
    private readonly subscribers;
    subscribe(route: Route, receive: Receiver): () => void;
    send(route: Route, json: string): Promise<void>;
}
export declare class MemoryTransport implements Transport {
    private readonly hub;
    private readonly unsubscribe;
    constructor(hub?: MemoryHub);
    open(routes: readonly Route[], receive: Receiver): Promise<void>;
    send(route: Route, json: string): Promise<void>;
    close(): Promise<void>;
}
