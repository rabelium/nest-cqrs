# @rabelium/cqrs-redis

Use pnpm 12 with [GitHub read access](https://github.com/rabelium/nest-cqrs/blob/main/README.MD#install-from-private-github).

```sh
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/core' 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/redis'
```

If core is already installed, pass just the adapter URL. Register once per Nest application context.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { RedisTransport } from '@rabelium/cqrs-redis';

CqrsModule.forRoot({ transport: new RedisTransport({ url: 'redis://localhost:6379' }) });
```

Uses ioredis 6 and requires Redis 6.2 or newer. Set `reclaimMs` above your longest handler time. Streams retain unacknowledged requests for recovery. Events and replies use ephemeral Pub/Sub.

See the [workspace guide](https://github.com/rabelium/nest-cqrs) for broker requirements and delivery behavior.
