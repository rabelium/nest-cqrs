import { Reporter, Transport } from './transport';
export type Message<Input, Output = void> = {
    input: Input;
    output: Output;
};
export type Registry = Record<string, Message<unknown, unknown>>;
type Key<R> = Extract<keyof R, string>;
export interface CqrsModuleOptions {
    transport?: Transport;
    timeoutMs?: number;
    onError?: Reporter;
    /** Optional inbound schema check. Throw to reject a payload. */
    validate?: (pattern: string, payload: unknown, kind: 'request' | 'event') => void | Promise<void>;
}
export interface RequestOptions {
    timeoutMs?: number;
}
/** Bind all handlers before start(). Nest does both via EventBusExplorer. */
export declare class EventBus<R extends Record<keyof R, Message<unknown, unknown>> = Registry> {
    private readonly transport;
    private readonly timeoutMs;
    private readonly report;
    private readonly validate;
    private opening?;
    private closing?;
    private readonly pending;
    private readonly requests;
    private readonly events;
    private readonly id;
    private state;
    constructor(options?: CqrsModuleOptions);
    handle<K extends Key<R>>(name: K, handler: (payload: R[K]['input']) => R[K]['output'] | Promise<R[K]['output']>): void;
    on<K extends Key<R>>(name: K, handler: (payload: R[K]['input']) => unknown): void;
    private assertNew;
    start(): Promise<void>;
    private isClosed;
    close(): Promise<void>;
    private shutdown;
    private take;
    private assertReady;
    execute<K extends Key<R>>(name: K, ...args: undefined extends R[K]['input'] ? [payload?: R[K]['input'], options?: RequestOptions] : [payload: R[K]['input'], options?: RequestOptions]): Promise<R[K]['output']>;
    emit<K extends Key<R>>(name: K, payload: R[K]['input']): Promise<void>;
    private readonly receive;
}
export {};
