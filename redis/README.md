# @rabelium/cqrs-redis

Install with read access to the private GitHub repository:

```sh
pnpm add 'git+ssh://git@github.com/rabelium/nest-cqrs.git#packages&path:/core' 'git+ssh://git@github.com/rabelium/nest-cqrs.git#packages&path:/redis'
```

If core is already installed, pass just the adapter URL. Register once per Nest application context.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { RedisTransport } from '@rabelium/cqrs-redis';

CqrsModule.forRoot({ transport: new RedisTransport({ url: 'redis://localhost:6379' }) });
```

Uses ioredis 6 and requires Redis 6.2 or newer. Set `reclaimMs` above your longest handler time. Streams retain unacknowledged requests for recovery. Events and replies use ephemeral Pub/Sub.

See the [workspace guide](https://github.com/rabelium/nest-cqrs) for broker requirements and delivery behavior.
