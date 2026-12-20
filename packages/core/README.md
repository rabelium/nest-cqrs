# @rabelium/cqrs

NestJS request and event handlers with typed calls, deadlines, structured errors and an in-memory default. Import `CqrsModule.forRoot()` once. Inject `EventBus` and pair `execute()` with `@CommandHandler()` or `@QueryHandler()`. Pair `emit()` with `@EventHandler()`.

Install alongside matching Nest 10 or 11 packages, RxJS 7 and reflect-metadata. Enable TypeScript decorators and decorator metadata in Nest applications.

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
