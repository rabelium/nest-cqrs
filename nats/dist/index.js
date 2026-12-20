"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NatsTransport = void 0;
const transport_node_1 = require("@nats-io/transport-node");
const protocol_1 = require("./protocol");
class NatsTransport {
    options;
    connection;
    prefix;
    constructor(options = {}) {
        this.options = options;
        this.prefix = (0, protocol_1.namespace)(options.namespace) + '.';
    }
    async open(routes, receive, report) {
        const nc = (this.connection = await (0, transport_node_1.connect)(this.options.client ?? {}));
        void nc.closed().then(error => {
            if (error)
                report(error);
        });
        for (const route of routes) {
            nc.subscribe(this.prefix + route, {
                queue: route.startsWith('request.') ? 'workers' : undefined,
                callback: (err, msg) => {
                    if (err)
                        report(err);
                    else
                        void receive(route, msg.string()).catch(report);
                },
            });
        }
        await nc.flush();
    }
    async send(route, body) {
        if (!this.connection || this.connection.isClosed())
            throw new Error('NATS is closed');
        const metadata = this.options.headers;
        const outgoing = metadata && (0, transport_node_1.headers)();
        if (metadata && outgoing) {
            for (const [key, value] of Object.entries(metadata))
                outgoing.set(key, value);
        }
        this.connection.publish(this.prefix + route, body, { headers: outgoing });
        await this.connection.flush();
    }
    async close() {
        await this.connection?.close();
    }
}
exports.NatsTransport = NatsTransport;
