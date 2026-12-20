# @rabelium/cqrs-kafka

Use pnpm 12 with [GitHub read access](https://github.com/rabelium/nest-cqrs/blob/main/README.MD#install-from-private-github).

```sh
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/core' 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/kafka'
```

If core is already installed, pass just the adapter URL. Register once per Nest application context.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { KafkaTransport } from '@rabelium/cqrs-kafka';

CqrsModule.forRoot({ transport: new KafkaTransport({ client: { brokers: ['localhost:9092'] } }) });
```

Configure topic permissions and production replication before deployment. The local defaults are three request/event partitions and one replica. Close the bus to remove its private reply topic. A crash may leave an orphan topic.

See the [workspace guide](https://github.com/rabelium/nest-cqrs) for broker requirements and delivery behavior.
