/** Routes are exact, broker-safe ASCII strings. Only request routes compete. */
export type Route = `request.${string}` | `event.${string}` | `reply.${string}`;
export type Receiver = (route: Route, json: string) => Promise<void>;
export type Reporter = (error: unknown) => void;
export interface Transport {
    open(routes: readonly Route[], receive: Receiver, report: Reporter): Promise<void>;
    send(route: Route, json: string): Promise<void>;
    close(): Promise<void>;
}
export declare function namespace(value?: string): string;
