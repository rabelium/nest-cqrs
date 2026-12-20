"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MqttTransport = void 0;
const mqtt_1 = require("mqtt");
const protocol_1 = require("./protocol");
/** Requires MQTT 5 shared subscriptions. Use a unique clientId per instance. */
class MqttTransport {
    options;
    client;
    prefix;
    constructor(options) {
        this.options = options;
        this.prefix = (0, protocol_1.namespace)(options.namespace) + '/';
    }
    async open(routes, receive, report) {
        const client = (this.client = await (0, mqtt_1.connectAsync)(this.options.url, {
            reconnectPeriod: 0,
            ...this.options.client,
            protocolVersion: 5,
        }));
        client.on('error', report);
        client.on('message', (topic, buffer) => {
            const route = topic.slice(this.prefix.length);
            if (routes.includes(route))
                void receive(route, buffer.toString()).catch(report);
        });
        const filters = routes.map(route => (route.startsWith('request.') ? '$share/workers/' : '') + this.prefix + route);
        const grants = await client.subscribeAsync(filters, { qos: 1 });
        if (grants.some(g => Number(g.qos) > 2))
            throw new Error('MQTT broker rejected subscriptions');
    }
    async send(route, body) {
        if (!this.client?.connected)
            throw new Error('MQTT is disconnected');
        await this.client.publishAsync(this.prefix + route, body, { qos: 1, retain: false });
    }
    async close() {
        await this.client?.endAsync(true);
    }
}
exports.MqttTransport = MqttTransport;
