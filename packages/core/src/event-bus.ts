import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { CqrsError, RequestTimeoutError, MessageError } from './errors';
import { MemoryTransport, Reporter, Route, Transport } from './transport';

export type Message<Input, Output = void> = { input: Input; output: Output };
export type Registry = Record<string, Message<unknown, unknown>>;
type Key<R> = Extract<keyof R, string>;
type Handler = (payload: unknown) => unknown;
type Pending = {
  expiresAt: number;
  timeout: () => void;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timer: NodeJS.Timeout;
};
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
function duration(ms: number) {
  if (!Number.isSafeInteger(ms) || ms < 1 || ms > 2147483647)
    throw new RangeError('Invalid timeoutMs');
  return ms;
}
function pattern(name: string) {
  if (
    typeof name !== 'string' ||
    name.length > 140 ||
    !name.split('.').every(segment => /^[A-Za-z0-9_-]+$/.test(segment))
  )
    throw new Error(`Invalid CQRS pattern: ${name}`);
  return name;
}
const owned = new WeakSet<Transport>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Bind all handlers before start(). Nest does both via EventBusExplorer. */
export class EventBus<R extends Record<keyof R, Message<unknown, unknown>> = Registry> {
  private readonly transport: Transport;
  private readonly timeoutMs: number;
  private readonly report: Reporter;
  private readonly validate: CqrsModuleOptions['validate'];
  private opening?: Promise<void>;
  private closing?: Promise<void>;
  private readonly pending = new Map<string, Pending>();
  private readonly requests = new Map<string, Handler>();
  private readonly events = new Map<string, Handler[]>();
  private readonly id = randomUUID();
  private state: 'new' | 'starting' | 'ready' | 'closed' = 'new';

  constructor(options: CqrsModuleOptions = {}) {
    this.validate = options.validate;
    this.transport = options.transport ?? new MemoryTransport();
    this.timeoutMs = duration(options.timeoutMs ?? 5000);
    if (owned.has(this.transport)) throw new Error('Use a fresh transport for each EventBus');
    owned.add(this.transport);
    const logger = new Logger('CQRS');
    this.report = error => {
      try {
        if (options.onError) options.onError(error);
        else logger.error(error);
      } catch (reportError) {
        logger.error(reportError);
      }
    };
  }

  handle<K extends Key<R>>(
    name: K,
    handler: (payload: R[K]['input']) => R[K]['output'] | Promise<R[K]['output']>,
  ) {
    this.assertNew();
    if (this.requests.has(pattern(name))) throw new Error(`Duplicate request handler: ${name}`);
    this.requests.set(name, handler as Handler);
  }
  on<K extends Key<R>>(name: K, handler: (payload: R[K]['input']) => unknown) {
    this.assertNew();
    const handlers = this.events.get(pattern(name)) ?? [];
    handlers.push(handler as Handler);
    this.events.set(name, handlers);
  }
  private assertNew() {
    if (this.state !== 'new') throw new Error('Register handlers before starting the bus');
  }
  async start() {
    this.assertNew();
    this.state = 'starting';
    const routes: Route[] = [`reply.${this.id}`];
    for (const name of this.requests.keys()) routes.push(`request.${name}`);
    for (const name of this.events.keys()) routes.push(`event.${name}`);
    // Some brokers deliver queued work during registration. Defer user handlers
    // until the reply inbox and all other subscriptions are established.
    let release!: (ok: boolean) => void;
    const ready = new Promise<boolean>(resolve => {
      release = resolve;
    });
    try {
      this.opening = this.transport.open(
        routes,
        async (route, body) => {
          if (!(await ready) || this.state !== 'ready') throw new Error('CQRS bus closed');
          await this.receive(route, body);
        },
        this.report,
      );
      await this.opening;
      if (this.isClosed()) throw new Error('CQRS bus closed during startup');
      this.state = 'ready';
      release(true);
    } catch (error) {
      release(false);
      await this.close().catch(this.report);
      throw error;
    }
  }

  private isClosed() {
    return this.state === 'closed';
  }
  close(): Promise<void> {
    return (this.closing ??= this.shutdown());
  }
  private async shutdown() {
    this.state = 'closed';
    for (const id of this.pending.keys())
      this.take(id)?.reject(new CqrsError('CLOSED', 'Bus closed'));
    // Opening can still allocate connections. Let start() release queued deliveries
    // before waiting for a transport that drains its readers on close.
    await this.opening?.catch(() => undefined);
    await this.transport.close();
  }
  private take(id: string) {
    const pending = this.pending.get(id);
    if (pending) {
      this.pending.delete(id);
      clearTimeout(pending.timer);
    }
    return pending;
  }
  private assertReady() {
    if (this.state !== 'ready') throw new CqrsError('NOT_READY', 'Bus is not ready');
  }
  async execute<K extends Key<R>>(
    name: K,
    ...args: undefined extends R[K]['input']
      ? [payload?: R[K]['input'], options?: RequestOptions]
      : [payload: R[K]['input'], options?: RequestOptions]
  ): Promise<R[K]['output']> {
    this.assertReady();
    pattern(name);
    const [payload, options] = args;
    const timeoutMs = duration(options?.timeoutMs ?? this.timeoutMs);
    const id = randomUUID();
    const expiresAt = Date.now() + timeoutMs;
    const body = JSON.stringify({ id, from: this.id, payload, expiresAt });
    return new Promise<R[K]['output']>((resolve, reject) => {
      const timeout = () => reject(new RequestTimeoutError(name, timeoutMs));
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) return timeout();
      const timer = setTimeout(() => this.take(id)?.timeout(), remaining);
      this.pending.set(id, {
        resolve: value => resolve(value as R[K]['output']),
        reject,
        timer,
        expiresAt,
        timeout,
      });
      // Register first, including for synchronous loopback transports.
      try {
        this.transport.send(`request.${name}`, body).catch(error => this.take(id)?.reject(error));
      } catch (error) {
        this.take(id)?.reject(error);
      }
    });
  }
  async emit<K extends Key<R>>(name: K, payload: R[K]['input']): Promise<void> {
    this.assertReady();
    await this.transport.send(`event.${pattern(name)}`, JSON.stringify({ payload }));
  }

  private readonly receive = async (route: Route, json: string) => {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(json);
      if (!frame || typeof frame !== 'object' || Array.isArray(frame))
        throw new Error('Malformed CQRS frame');
      if (route.startsWith('reply.')) {
        if (route !== `reply.${this.id}` || typeof frame.id !== 'string') return;
        const err = frame.error as Partial<MessageError> | undefined;
        if (
          err !== undefined &&
          (!err || typeof err.code !== 'string' || typeof err.message !== 'string')
        )
          throw new Error('Malformed CQRS error');
        const pending = this.take(frame.id);
        if (!pending) return;
        // A busy event loop can deliver a late response before the timer callback.
        if (Date.now() >= pending.expiresAt) return pending.timeout();
        if (err)
          pending.reject(
            new CqrsError(err.code!, err.message!, err.details, err.retryable === true),
          );
        else pending.resolve(frame.payload);
        return;
      }
      if (route.startsWith('event.')) {
        const name = route.slice(6);
        await this.validate?.(name, frame.payload, 'event');
        const handlers = this.events.get(name) ?? [];
        await Promise.all(
          handlers.map(async handle => {
            try {
              await handle(frame.payload);
            } catch (error) {
              this.report(error);
            }
          }),
        );
        return;
      }
      if (
        typeof frame.id !== 'string' ||
        !uuid.test(frame.id) ||
        typeof frame.from !== 'string' ||
        !uuid.test(frame.from) ||
        typeof frame.expiresAt !== 'number' ||
        !Number.isSafeInteger(frame.expiresAt)
      )
        throw new Error('Malformed CQRS request');
    } catch (error) {
      this.report(error);
      return;
    }
    if (frame.expiresAt <= Date.now()) return;
    const { id, from, payload } = frame;
    const name = route.slice(8);
    const handler = this.requests.get(name);
    if (!handler) throw new Error(`Missing handler for ${route}`);
    let reply: string;
    try {
      await this.validate?.(name, payload, 'request');
      if (frame.expiresAt <= Date.now()) return;
      if (this.isClosed()) throw new CqrsError('CLOSED', 'Bus closed');
      const result = await handler(payload);
      reply = JSON.stringify({ id, payload: result });
    } catch (error) {
      if (!(error instanceof CqrsError)) this.report(error);
      const fallback = { code: 'INTERNAL', message: 'Request failed' };
      try {
        reply = JSON.stringify({
          id,
          error: error instanceof CqrsError ? error.toJSON() : fallback,
        });
      } catch {
        reply = JSON.stringify({ id, error: fallback });
      }
    }
    if (frame.expiresAt <= Date.now()) return;
    await this.transport.send(`reply.${from}`, reply);
  };
}
