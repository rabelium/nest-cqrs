"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RedisTransport = void 0;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:timers/promises");
const ioredis_1 = __importDefault(require("ioredis"));
const protocol_1 = require("./protocol");
const GROUP = 'workers';
class RedisTransport {
    options;
    prefix;
    reclaimMs;
    consumer = (0, node_crypto_1.randomUUID)();
    pub;
    connections = [];
    loops = [];
    stopped = false;
    constructor(options = {}) {
        this.options = options;
        this.prefix = (0, protocol_1.namespace)(options.namespace) + ':';
        this.reclaimMs = options.reclaimMs ?? 60000;
        if (!Number.isSafeInteger(this.reclaimMs) || this.reclaimMs < 100)
            throw new RangeError('Invalid reclaimMs');
    }
    async open(routes, receive, report) {
        const connect = async () => {
            const config = {
                maxRetriesPerRequest: 2,
                ...this.options.client,
                lazyConnect: true,
            };
            const client = this.options.url ? new ioredis_1.default(this.options.url, config) : new ioredis_1.default(config);
            client.on('error', report);
            this.connections.push(client);
            await client.connect();
            return client;
        };
        this.pub = await connect();
        const sub = await connect();
        sub.on('message', (key, body) => {
            void receive(key.slice(this.prefix.length), body).catch(report);
        });
        const channels = routes.filter(r => !r.startsWith('request.')).map(r => this.prefix + r);
        if (channels.length)
            await sub.subscribe(...channels);
        const workers = [];
        for (const route of routes) {
            if (!route.startsWith('request.'))
                continue;
            const key = this.prefix + route;
            try {
                await this.pub.xgroup('CREATE', key, GROUP, '0', 'MKSTREAM');
            }
            catch (e) {
                if (!(e instanceof Error && e.message.startsWith('BUSYGROUP')))
                    throw e;
            }
            workers.push({ route, client: await connect() });
        }
        for (const { route, client } of workers)
            this.loops.push(this.consume(client, route, receive, report));
    }
    async consume(reader, route, receive, report) {
        const key = this.prefix + route;
        let cursor = '0-0', nextScan = 0;
        while (!this.stopped) {
            try {
                let entries = [];
                if (Date.now() >= nextScan) {
                    const claimed = await reader.xautoclaim(key, GROUP, this.consumer, this.reclaimMs, cursor, 'COUNT', 1);
                    cursor = String(claimed[0]);
                    entries = claimed[1];
                    if (cursor === '0-0')
                        nextScan = Date.now() + Math.min(5000, this.reclaimMs);
                }
                if (!entries.length) {
                    const batch = (await reader.xreadgroup('GROUP', GROUP, this.consumer, 'COUNT', 1, 'BLOCK', 500, 'STREAMS', key, '>'));
                    entries = batch?.[0]?.[1] ?? [];
                }
                for (const [id, fields] of entries) {
                    if (this.stopped)
                        return;
                    await receive(route, fields[1]);
                    // One group owns each request stream. Remove only after successful delivery.
                    const results = await reader.multi().xack(key, GROUP, id).xdel(key, id).exec();
                    for (const [err] of results ?? [])
                        if (err)
                            throw err;
                }
            }
            catch (error) {
                if (this.stopped)
                    return;
                report(error);
                await (0, promises_1.setTimeout)(250);
            }
        }
    }
    async send(route, body) {
        if (!this.pub || this.stopped)
            throw new Error('Redis is closed');
        if (route.startsWith('request.'))
            await this.pub.xadd(this.prefix + route, '*', 'json', body);
        else
            await this.pub.publish(this.prefix + route, body);
    }
    async close() {
        this.stopped = true;
        for (const client of this.connections)
            client.disconnect();
        await Promise.allSettled(this.loops);
    }
}
exports.RedisTransport = RedisTransport;
