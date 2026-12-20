"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KafkaTransport = void 0;
const node_crypto_1 = require("node:crypto");
const kafkajs_1 = require("kafkajs");
const protocol_1 = require("./protocol");
/** One group per command pattern. Events and replies use a separate consumer
 * to avoid blocking nested RPCs behind the handler awaiting a response. */
class KafkaTransport {
    options;
    prefix;
    kafka;
    producer;
    admin;
    consumers = [];
    topics = new Map();
    replyTopic;
    constructor(options) {
        this.options = options;
        this.prefix = (0, protocol_1.namespace)(options.namespace) + '.';
        this.kafka = new kafkajs_1.Kafka(options.client);
        this.admin = this.kafka.admin();
        this.producer = this.kafka.producer({
            allowAutoTopicCreation: false,
            createPartitioner: kafkajs_1.Partitioners.DefaultPartitioner,
        });
    }
    ensure(topic) {
        const existing = this.topics.get(topic);
        if (existing)
            return existing;
        const ready = this.prepare(topic).catch(error => {
            this.topics.delete(topic);
            throw error;
        });
        this.topics.set(topic, ready);
        return ready;
    }
    async prepare(topic) {
        // Reply topics are unique. Shared routes may already exist on other nodes.
        if (!topic.startsWith(this.prefix + 'reply.') &&
            (await this.admin.listTopics()).includes(topic))
            return;
        await this.admin.createTopics({
            waitForLeaders: true,
            topics: [
                {
                    topic,
                    numPartitions: topic.startsWith(this.prefix + 'reply.')
                        ? 1
                        : (this.options.partitions ?? 3),
                    replicationFactor: this.options.replicationFactor ?? 1,
                },
            ],
        });
    }
    async open(routes, receive, report) {
        await this.admin.connect();
        await this.producer.connect();
        for (const route of routes) {
            await this.ensure(this.prefix + route);
            if (route.startsWith('reply.'))
                this.replyTopic = this.prefix + route;
        }
        const subscribe = async (list, groupId, fromBeginning) => {
            if (!list.length)
                return;
            const consumer = this.kafka.consumer({ groupId, allowAutoTopicCreation: false });
            this.consumers.push(consumer);
            consumer.on(consumer.events.CRASH, e => report(e.payload.error));
            await consumer.connect();
            await consumer.subscribe({ topics: list.map(r => this.prefix + r), fromBeginning });
            await consumer.run({
                eachMessage: async ({ topic, message }) => {
                    if (message.value)
                        await receive(topic.slice(this.prefix.length), message.value.toString());
                },
            });
        };
        const id = (0, node_crypto_1.randomUUID)();
        await subscribe(routes.filter(r => r.startsWith('reply.')), this.prefix + 'inbox.' + id, true);
        await subscribe(routes.filter(r => r.startsWith('event.')), this.prefix + 'events.' + id, false);
        for (const route of routes.filter(r => r.startsWith('request.')))
            await subscribe([route], this.prefix + 'workers.' + route, true);
    }
    async send(route, body) {
        const topic = this.prefix + route;
        if (!route.startsWith('reply.'))
            await this.ensure(topic);
        await this.producer.send({ topic, messages: [{ value: body }] });
    }
    async close() {
        try {
            await Promise.all(this.consumers.map(c => c.disconnect()));
            if (this.replyTopic)
                await this.admin.deleteTopics({ topics: [this.replyTopic] });
        }
        finally {
            await Promise.all([this.producer.disconnect(), this.admin.disconnect()]);
        }
    }
}
exports.KafkaTransport = KafkaTransport;
