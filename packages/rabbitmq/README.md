# @rabelium/cqrs-rabbitmq

Install with read access to the private GitHub repository:

```sh
pnpm add 'git+ssh://git@github.com/rabelium/nest-cqrs.git#packages&path:/core' 'git+ssh://git@github.com/rabelium/nest-cqrs.git#packages&path:/rabbitmq'
```

If core is already installed, pass just the adapter URL. Register once per Nest application context.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { RabbitMqTransport } from '@rabelium/cqrs-rabbitmq';

CqrsModule.forRoot({ transport: new RabbitMqTransport({ url: 'amqp://localhost' }) });
```

This adapter uses amqplib 2, which includes TypeScript declarations. Request queues are durable. A worker acknowledges successful delivery after its reply is confirmed. Configure dead lettering and restart workers after connection failure. Set `prefetch` to limit outstanding deliveries.

See the [workspace guide](https://github.com/rabelium/nest-cqrs) for broker requirements and delivery behavior.
