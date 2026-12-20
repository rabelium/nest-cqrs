import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import Redis, { RedisOptions } from 'ioredis';
import { Transport, Receiver, Reporter, Route, namespace } from '@rabelium/cqrs';

export interface RedisTransportOptions {
  url?: string;
  client?: RedisOptions;
  namespace?: string;
  /** Must exceed the longest handler duration. Redis 6.2+ is required. */
  reclaimMs?: number;
}
type Entry = [string, string[]];
const GROUP = 'workers';

export class RedisTransport implements Transport {
  private readonly prefix: string;
  private readonly reclaimMs: number;
  private readonly consumer = randomUUID();
  private pub?: Redis;
  private readonly connections: Redis[] = [];
  private readonly loops: Promise<void>[] = [];
  private stopped = false;
  constructor(private readonly options: RedisTransportOptions = {}) {
    this.prefix = namespace(options.namespace) + ':';
    this.reclaimMs = options.reclaimMs ?? 60000;
    if (!Number.isSafeInteger(this.reclaimMs) || this.reclaimMs < 100)
      throw new RangeError('Invalid reclaimMs');
  }
  async open(routes: readonly Route[], receive: Receiver, report: Reporter) {
    const connect = async () => {
      const config: RedisOptions = {
        maxRetriesPerRequest: 2,
        ...this.options.client,
        lazyConnect: true,
      };
      const client = this.options.url ? new Redis(this.options.url, config) : new Redis(config);
      client.on('error', report);
      this.connections.push(client);
      await client.connect();
      return client;
    };
    this.pub = await connect();
    const sub = await connect();
    sub.on('message', (key: string, body: string) => {
      void receive(key.slice(this.prefix.length) as Route, body).catch(report);
    });
    const channels = routes.filter(r => !r.startsWith('request.')).map(r => this.prefix + r);
    if (channels.length) await sub.subscribe(...channels);
    const workers = [];
    for (const route of routes) {
      if (!route.startsWith('request.')) continue;
      const key = this.prefix + route;
      try {
        await this.pub.xgroup('CREATE', key, GROUP, '0', 'MKSTREAM');
      } catch (e) {
        if (!(e instanceof Error && e.message.startsWith('BUSYGROUP'))) throw e;
      }
      workers.push({ route, client: await connect() });
    }
    for (const { route, client } of workers)
      this.loops.push(this.consume(client, route, receive, report));
  }

  private async consume(reader: Redis, route: Route, receive: Receiver, report: Reporter) {
    const key = this.prefix + route;
    let cursor = '0-0',
      nextScan = 0;
    while (!this.stopped) {
      try {
        let entries: Entry[] = [];
        if (Date.now() >= nextScan) {
          const claimed = await reader.xautoclaim(
            key,
            GROUP,
            this.consumer,
            this.reclaimMs,
            cursor,
            'COUNT',
            1,
          );
          cursor = String(claimed[0]);
          entries = claimed[1] as Entry[];
          if (cursor === '0-0') nextScan = Date.now() + Math.min(5000, this.reclaimMs);
        }
        if (!entries.length) {
          const batch = (await reader.xreadgroup(
            'GROUP',
            GROUP,
            this.consumer,
            'COUNT',
            1,
            'BLOCK',
            500,
            'STREAMS',
            key,
            '>',
          )) as [string, Entry[]][] | null;
          entries = batch?.[0]?.[1] ?? [];
        }
        for (const [id, fields] of entries) {
          if (this.stopped) return;
          await receive(route, fields[1]);
          // One group owns each request stream. Remove only after successful delivery.
          const results = await reader.multi().xack(key, GROUP, id).xdel(key, id).exec();
          for (const [err] of results ?? []) if (err) throw err;
        }
      } catch (error) {
        if (this.stopped) return;
        report(error);
        await delay(250);
      }
    }
  }

  async send(route: Route, body: string) {
    if (!this.pub || this.stopped) throw new Error('Redis is closed');
    if (route.startsWith('request.')) await this.pub.xadd(this.prefix + route, '*', 'json', body);
    else await this.pub.publish(this.prefix + route, body);
  }
  async close() {
    this.stopped = true;
    for (const client of this.connections) client.disconnect();
    await Promise.allSettled(this.loops);
  }
}
