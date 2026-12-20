import { randomUUID } from 'node:crypto';
import { Kafka, KafkaConfig, Admin, Consumer, Producer, Partitioners } from 'kafkajs';
import { Transport, Receiver, Reporter, Route, namespace } from '@rabelium/cqrs';

export interface KafkaTransportOptions {
  client: KafkaConfig;
  namespace?: string;
  partitions?: number;
  replicationFactor?: number;
}

/** One group per command pattern. Events and replies use a separate consumer
 * to avoid blocking nested RPCs behind the handler awaiting a response. */
export class KafkaTransport implements Transport {
  private readonly prefix: string;
  private readonly kafka: Kafka;
  private readonly producer: Producer;
  private readonly admin: Admin;
  private readonly consumers: Consumer[] = [];
  private readonly topics = new Map<string, Promise<void>>();
  private replyTopic?: string;
  constructor(private readonly options: KafkaTransportOptions) {
    this.prefix = namespace(options.namespace) + '.';
    this.kafka = new Kafka(options.client);
    this.admin = this.kafka.admin();
    this.producer = this.kafka.producer({
      allowAutoTopicCreation: false,
      createPartitioner: Partitioners.DefaultPartitioner,
    });
  }
  private ensure(topic: string): Promise<void> {
    const existing = this.topics.get(topic);
    if (existing) return existing;
    const ready = this.prepare(topic).catch(error => {
      this.topics.delete(topic);
      throw error;
    });
    this.topics.set(topic, ready);
    return ready;
  }
  private async prepare(topic: string) {
    // Reply topics are unique. Shared routes may already exist on other nodes.
    if (
      !topic.startsWith(this.prefix + 'reply.') &&
      (await this.admin.listTopics()).includes(topic)
    )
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
  async open(routes: readonly Route[], receive: Receiver, report: Reporter) {
    await this.admin.connect();
    await this.producer.connect();
    for (const route of routes) {
      await this.ensure(this.prefix + route);
      if (route.startsWith('reply.')) this.replyTopic = this.prefix + route;
    }
    const subscribe = async (list: Route[], groupId: string, fromBeginning: boolean) => {
      if (!list.length) return;
      const consumer = this.kafka.consumer({ groupId, allowAutoTopicCreation: false });
      this.consumers.push(consumer);
      consumer.on(consumer.events.CRASH, e => report(e.payload.error));
      await consumer.connect();
      await consumer.subscribe({ topics: list.map(r => this.prefix + r), fromBeginning });
      await consumer.run({
        eachMessage: async ({ topic, message }) => {
          if (message.value)
            await receive(topic.slice(this.prefix.length) as Route, message.value.toString());
        },
      });
    };
    const id = randomUUID();
    await subscribe(
      routes.filter(r => r.startsWith('reply.')),
      this.prefix + 'inbox.' + id,
      true,
    );
    await subscribe(
      routes.filter(r => r.startsWith('event.')),
      this.prefix + 'events.' + id,
      false,
    );
    for (const route of routes.filter(r => r.startsWith('request.')))
      await subscribe([route], this.prefix + 'workers.' + route, true);
  }
  async send(route: Route, body: string) {
    const topic = this.prefix + route;
    if (!route.startsWith('reply.')) await this.ensure(topic);
    await this.producer.send({ topic, messages: [{ value: body }] });
  }
  async close() {
    try {
      await Promise.all(this.consumers.map(c => c.disconnect()));
      if (this.replyTopic) await this.admin.deleteTopics({ topics: [this.replyTopic] });
    } finally {
      await Promise.all([this.producer.disconnect(), this.admin.disconnect()]);
    }
  }
}
