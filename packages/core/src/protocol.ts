/** Routes are exact, broker-safe ASCII strings. Only request routes compete. */
export type Route = `request.${string}` | `event.${string}` | `reply.${string}`;
export type Receiver = (route: Route, json: string) => Promise<void>;
export type Reporter = (error: unknown) => void;

export interface Transport {
  open(routes: readonly Route[], receive: Receiver, report: Reporter): Promise<void>;
  send(route: Route, json: string): Promise<void>;
  close(): Promise<void>;
}

export function namespace(value = 'cqrs'): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(value))
    throw new Error('Invalid CQRS namespace');
  return value;
}
