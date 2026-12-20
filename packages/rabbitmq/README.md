# @rabelium/cqrs-rabbitmq

Install alongside the matching version of `@rabelium/cqrs`. Register once per Nest application context.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { RabbitMqTransport } from '@rabelium/cqrs-rabbitmq';

CqrsModule.forRoot({ transport: new RabbitMqTransport({ url: 'amqp://localhost' }) });
```

This adapter uses amqplib 2, which includes TypeScript declarations. Request queues are durable. A worker acknowledges successful delivery after its reply is confirmed. Configure dead lettering and restart workers after connection failure. Set `prefetch` to limit outstanding deliveries.

See the [workspace guide](https://github.com/rabelium/nest-cqrs) for broker requirements and delivery behavior.
