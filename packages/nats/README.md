# @rabelium/cqrs-nats

Use pnpm 12 with [GitHub read access](https://github.com/rabelium/nest-cqrs/blob/main/README.MD#install-from-private-github).

```sh
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/core' 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/nats'
```

If core is already installed, pass just the adapter URL. Register once per Nest application context.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { NatsTransport } from '@rabelium/cqrs-nats';

CqrsModule.forRoot({
  transport: new NatsTransport({ client: { servers: 'nats://localhost:4222' } }),
});
```

Requires Node 22.12 or newer. Request handlers join a queue group. Events and replies are ephemeral. Set `headers: { "X-Source": "orders" }` next to `client` to include static metadata on all outgoing messages.

See the [workspace guide](https://github.com/rabelium/nest-cqrs) for broker requirements and delivery behavior.
