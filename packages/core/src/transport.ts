import type { Route, Receiver, Transport } from './protocol';
export * from './protocol';

/** One shared hub simulates multiple nodes. Each bus owns its own transport. */
export class MemoryHub {
  private readonly subscribers = new Map<Route, Set<Receiver>>();

  subscribe(route: Route, receive: Receiver) {
    const set = this.subscribers.get(route) ?? new Set<Receiver>();
    set.add(receive);
    this.subscribers.set(route, set);
    return () => {
      set.delete(receive);
      if (!set.size) this.subscribers.delete(route);
    };
  }

  async send(route: Route, json: string) {
    const set = this.subscribers.get(route);
    if (!set?.size) return;
    if (route.startsWith('request.')) {
      const first = set.values().next().value!;
      set.delete(first);
      set.add(first);
      await first(route, json);
    } else {
      await Promise.all([...set].map(receive => receive(route, json)));
    }
  }
}

export class MemoryTransport implements Transport {
  private readonly unsubscribe: Array<() => void> = [];
  constructor(private readonly hub = new MemoryHub()) {}
  async open(routes: readonly Route[], receive: Receiver) {
    for (const route of routes) this.unsubscribe.push(this.hub.subscribe(route, receive));
  }
  send(route: Route, json: string) {
    return this.hub.send(route, json);
  }
  async close() {
    for (const off of this.unsubscribe.splice(0)) off();
  }
}
