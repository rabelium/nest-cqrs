# @rabelium/cqrs

Use pnpm 12 with [GitHub read access](https://github.com/rabelium/nest-cqrs/blob/main/README.MD#install-from-private-github).

```sh
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/core'
```

NestJS request and event handlers with typed calls, deadlines, structured errors and an in-memory default. Import `CqrsModule.forRoot()` once. Inject `EventBus` and pair `execute()` with `@CommandHandler()` or `@QueryHandler()`. Pair `emit()` with `@EventHandler()`.

Install alongside matching Nest 10, 11 or 12 packages, RxJS 7.1+ and reflect-metadata 0.2.2. Use Node 20.19.x or Node 22.12+ to support the ESM packages in Nest 12. Enable TypeScript decorators and decorator metadata in Nest applications.

For a standalone bus, register handlers before startup and always close the bus:

```ts
import { EventBus, type Message } from '@rabelium/cqrs';

async function main() {
  const bus = new EventBus<{ sum: Message<number[], number> }>();
  bus.handle('sum', values => values.reduce((total, value) => total + value, 0));
  await bus.start();
  try {
    console.log(await bus.execute('sum', [2, 3]));
  } finally {
    await bus.close();
  }
}
```

Messages use JSON. Requests time out after five seconds by default. A timeout cannot undo a write. Use idempotency keys and return only public information in `CqrsError` messages and details.

For a broker, install a matching adapter package and pass a fresh instance as `transport`. See the [workspace guide](https://github.com/rabelium/nest-cqrs) for setup, wire compatibility and broker requirements.
