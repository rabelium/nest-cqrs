"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MemoryTransport = exports.MemoryHub = void 0;
__exportStar(require("./protocol"), exports);
/** One shared hub simulates multiple nodes. Each bus owns its own transport. */
class MemoryHub {
    subscribers = new Map();
    subscribe(route, receive) {
        const set = this.subscribers.get(route) ?? new Set();
        set.add(receive);
        this.subscribers.set(route, set);
        return () => {
            set.delete(receive);
            if (!set.size)
                this.subscribers.delete(route);
        };
    }
    async send(route, json) {
        const set = this.subscribers.get(route);
        if (!set?.size)
            return;
        if (route.startsWith('request.')) {
            const first = set.values().next().value;
            set.delete(first);
            set.add(first);
            await first(route, json);
        }
        else {
            await Promise.all([...set].map(receive => receive(route, json)));
        }
    }
}
exports.MemoryHub = MemoryHub;
class MemoryTransport {
    hub;
    unsubscribe = [];
    constructor(hub = new MemoryHub()) {
        this.hub = hub;
    }
    async open(routes, receive) {
        for (const route of routes)
            this.unsubscribe.push(this.hub.subscribe(route, receive));
    }
    send(route, json) {
        return this.hub.send(route, json);
    }
    async close() {
        for (const off of this.unsubscribe.splice(0))
            off();
    }
}
exports.MemoryTransport = MemoryTransport;
