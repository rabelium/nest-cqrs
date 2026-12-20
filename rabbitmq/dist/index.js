"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RabbitMqTransport = void 0;
const amqplib_1 = require("amqplib");
const protocol_1 = require("./protocol");
class RabbitMqTransport {
    options;
    connection;
    channel;
    prefix;
    exchange;
    constructor(options = {}) {
        this.options = options;
        this.prefix = (0, protocol_1.namespace)(options.namespace) + '.';
        this.exchange = this.prefix + 'signals';
    }
    async open(routes, receive, report) {
        const conn = (this.connection = await (0, amqplib_1.connect)(this.options.url ?? 'amqp://localhost'));
        conn.on('error', report);
        const ch = (this.channel = await conn.createConfirmChannel());
        ch.on('error', report);
        await ch.prefetch(this.options.prefetch ?? 8);
        await ch.assertExchange(this.exchange, 'direct', { durable: true });
        const consume = async (queue, route) => {
            await ch.consume(queue, (msg) => {
                if (!msg) {
                    report(new Error('RabbitMQ consumer cancelled'));
                    return;
                }
                const target = route ?? msg.fields.routingKey;
                void receive(target, msg.content.toString())
                    .then(() => ch.ack(msg), error => {
                    report(error);
                    // Bound retries. Configure a dead-letter policy on the broker.
                    ch.nack(msg, false, !msg.fields.redelivered);
                })
                    .catch(report);
            }, { noAck: false });
        };
        const ephemeral = await ch.assertQueue('', {
            exclusive: true,
            autoDelete: true,
            durable: false,
        });
        for (const route of routes.filter(r => !r.startsWith('request.')))
            await ch.bindQueue(ephemeral.queue, this.exchange, route);
        await consume(ephemeral.queue);
        for (const route of routes.filter(r => r.startsWith('request.'))) {
            await ch.assertQueue(this.prefix + route, { durable: true });
            await consume(this.prefix + route, route);
        }
    }
    async send(route, body) {
        const ch = this.channel;
        if (!ch)
            throw new Error('RabbitMQ is closed');
        const request = route.startsWith('request.');
        if (request)
            await ch.assertQueue(this.prefix + route, { durable: true });
        await new Promise((resolve, reject) => {
            ch.publish(request ? '' : this.exchange, request ? this.prefix + route : route, Buffer.from(body), { persistent: request, contentType: 'application/json' }, err => (err ? reject(err) : resolve()));
        });
    }
    async close() {
        this.channel = undefined;
        await this.connection?.close();
    }
}
exports.RabbitMqTransport = RabbitMqTransport;
