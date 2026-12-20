"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EventBus = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const errors_1 = require("./errors");
const transport_1 = require("./transport");
function duration(ms) {
    if (!Number.isSafeInteger(ms) || ms < 1 || ms > 2147483647)
        throw new RangeError('Invalid timeoutMs');
    return ms;
}
function pattern(name) {
    if (typeof name !== 'string' ||
        name.length > 140 ||
        !name.split('.').every(segment => /^[A-Za-z0-9_-]+$/.test(segment)))
        throw new Error(`Invalid CQRS pattern: ${name}`);
    return name;
}
const owned = new WeakSet();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Bind all handlers before start(). Nest does both via EventBusExplorer. */
class EventBus {
    transport;
    timeoutMs;
    report;
    validate;
    opening;
    closing;
    pending = new Map();
    requests = new Map();
    events = new Map();
    id = (0, node_crypto_1.randomUUID)();
    state = 'new';
    constructor(options = {}) {
        this.validate = options.validate;
        this.transport = options.transport ?? new transport_1.MemoryTransport();
        this.timeoutMs = duration(options.timeoutMs ?? 5000);
        if (owned.has(this.transport))
            throw new Error('Use a fresh transport for each EventBus');
        owned.add(this.transport);
        const logger = new common_1.Logger('CQRS');
        this.report = error => {
            try {
                if (options.onError)
                    options.onError(error);
                else
                    logger.error(error);
            }
            catch (reportError) {
                logger.error(reportError);
            }
        };
    }
    handle(name, handler) {
        this.assertNew();
        if (this.requests.has(pattern(name)))
            throw new Error(`Duplicate request handler: ${name}`);
        this.requests.set(name, handler);
    }
    on(name, handler) {
        this.assertNew();
        const handlers = this.events.get(pattern(name)) ?? [];
        handlers.push(handler);
        this.events.set(name, handlers);
    }
    assertNew() {
        if (this.state !== 'new')
            throw new Error('Register handlers before starting the bus');
    }
    async start() {
        this.assertNew();
        this.state = 'starting';
        const routes = [`reply.${this.id}`];
        for (const name of this.requests.keys())
            routes.push(`request.${name}`);
        for (const name of this.events.keys())
            routes.push(`event.${name}`);
        // Some brokers deliver queued work during registration. Defer user handlers
        // until the reply inbox and all other subscriptions are established.
        let release;
        const ready = new Promise(resolve => {
            release = resolve;
        });
        try {
            this.opening = this.transport.open(routes, async (route, body) => {
                if (!(await ready) || this.state !== 'ready')
                    throw new Error('CQRS bus closed');
                await this.receive(route, body);
            }, this.report);
            await this.opening;
            if (this.isClosed())
                throw new Error('CQRS bus closed during startup');
            this.state = 'ready';
            release(true);
        }
        catch (error) {
            release(false);
            await this.close().catch(this.report);
            throw error;
        }
    }
    isClosed() {
        return this.state === 'closed';
    }
    close() {
        return (this.closing ??= this.shutdown());
    }
    async shutdown() {
        this.state = 'closed';
        for (const id of this.pending.keys())
            this.take(id)?.reject(new errors_1.CqrsError('CLOSED', 'Bus closed'));
        // Opening can still allocate connections. Let start() release queued deliveries
        // before waiting for a transport that drains its readers on close.
        await this.opening?.catch(() => undefined);
        await this.transport.close();
    }
    take(id) {
        const pending = this.pending.get(id);
        if (pending) {
            this.pending.delete(id);
            clearTimeout(pending.timer);
        }
        return pending;
    }
    assertReady() {
        if (this.state !== 'ready')
            throw new errors_1.CqrsError('NOT_READY', 'Bus is not ready');
    }
    async execute(name, ...args) {
        this.assertReady();
        pattern(name);
        const [payload, options] = args;
        const timeoutMs = duration(options?.timeoutMs ?? this.timeoutMs);
        const id = (0, node_crypto_1.randomUUID)();
        const expiresAt = Date.now() + timeoutMs;
        const body = JSON.stringify({ id, from: this.id, payload, expiresAt });
        return new Promise((resolve, reject) => {
            const timeout = () => reject(new errors_1.RequestTimeoutError(name, timeoutMs));
            const remaining = expiresAt - Date.now();
            if (remaining <= 0)
                return timeout();
            const timer = setTimeout(() => this.take(id)?.timeout(), remaining);
            this.pending.set(id, {
                resolve: value => resolve(value),
                reject,
                timer,
                expiresAt,
                timeout,
            });
            // Register first, including for synchronous loopback transports.
            try {
                this.transport.send(`request.${name}`, body).catch(error => this.take(id)?.reject(error));
            }
            catch (error) {
                this.take(id)?.reject(error);
            }
        });
    }
    async emit(name, payload) {
        this.assertReady();
        await this.transport.send(`event.${pattern(name)}`, JSON.stringify({ payload }));
    }
    receive = async (route, json) => {
        let frame;
        try {
            frame = JSON.parse(json);
            if (!frame || typeof frame !== 'object' || Array.isArray(frame))
                throw new Error('Malformed CQRS frame');
            if (route.startsWith('reply.')) {
                if (route !== `reply.${this.id}` || typeof frame.id !== 'string')
                    return;
                const err = frame.error;
                if (err !== undefined &&
                    (!err || typeof err.code !== 'string' || typeof err.message !== 'string'))
                    throw new Error('Malformed CQRS error');
                const pending = this.take(frame.id);
                if (!pending)
                    return;
                // A busy event loop can deliver a late response before the timer callback.
                if (Date.now() >= pending.expiresAt)
                    return pending.timeout();
                if (err)
                    pending.reject(new errors_1.CqrsError(err.code, err.message, err.details, err.retryable === true));
                else
                    pending.resolve(frame.payload);
                return;
            }
            if (route.startsWith('event.')) {
                const name = route.slice(6);
                await this.validate?.(name, frame.payload, 'event');
                const handlers = this.events.get(name) ?? [];
                await Promise.all(handlers.map(async (handle) => {
                    try {
                        await handle(frame.payload);
                    }
                    catch (error) {
                        this.report(error);
                    }
                }));
                return;
            }
            if (typeof frame.id !== 'string' ||
                !uuid.test(frame.id) ||
                typeof frame.from !== 'string' ||
                !uuid.test(frame.from) ||
                typeof frame.expiresAt !== 'number' ||
                !Number.isSafeInteger(frame.expiresAt))
                throw new Error('Malformed CQRS request');
        }
        catch (error) {
            this.report(error);
            return;
        }
        if (frame.expiresAt <= Date.now())
            return;
        const { id, from, payload } = frame;
        const name = route.slice(8);
        const handler = this.requests.get(name);
        if (!handler)
            throw new Error(`Missing handler for ${route}`);
        let reply;
        try {
            await this.validate?.(name, payload, 'request');
            if (frame.expiresAt <= Date.now())
                return;
            if (this.isClosed())
                throw new errors_1.CqrsError('CLOSED', 'Bus closed');
            const result = await handler(payload);
            reply = JSON.stringify({ id, payload: result });
        }
        catch (error) {
            if (!(error instanceof errors_1.CqrsError))
                this.report(error);
            const fallback = { code: 'INTERNAL', message: 'Request failed' };
            try {
                reply = JSON.stringify({
                    id,
                    error: error instanceof errors_1.CqrsError ? error.toJSON() : fallback,
                });
            }
            catch {
                reply = JSON.stringify({ id, error: fallback });
            }
        }
        if (frame.expiresAt <= Date.now())
            return;
        await this.transport.send(`reply.${from}`, reply);
    };
}
exports.EventBus = EventBus;
