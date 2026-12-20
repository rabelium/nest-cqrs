# @rabelium/cqrs

One NestJS module, two message operations. Use `execute()` for a command or query that needs one reply. Use `emit()` for an event that can have multiple listeners.

This is a breaking prerelease. Read [MIGRATION.md](MIGRATION.md) before upgrading an existing deployment. The package names below refer to the workspace sources. Publishing is a separate step.

## Install from private GitHub

Use pnpm 12 with Git authenticated for read access to `https://github.com/rabelium/nest-cqrs.git`. Give your CI runner the same access. pnpm 12 can normalize GitHub URLs to HTTPS, including SSH URLs. If your machine uses only an SSH key, run this once to route just this repository through SSH.

```sh
git config --global url."git@github.com:rabelium/nest-cqrs.git".insteadOf "https://github.com/rabelium/nest-cqrs.git"
```

Run the install commands in your application. Quote each URL so your shell passes the `&` to pnpm. For Nest 12, use `"module": "NodeNext"` and `"moduleResolution": "NodeNext"` in TypeScript. See [migration notes](MIGRATION.md) for runtime requirements.

For in-memory delivery, install core alone. Add any adapters you need. Each command below works independently.

```sh
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/core'
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/redis'
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/nats'
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/rabbitmq'
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/mqtt'
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/kafka'
```

You can also install core and a transport together.

```sh
repo='git+https://github.com/rabelium/nest-cqrs.git#packages&path:/'
pnpm add "${repo}core" "${repo}redis"
```

The `packages` branch contains compiled JavaScript, declarations and package metadata. There are no install scripts, manual builds or npm credentials required for these packages. Import them by their usual names, such as `@rabelium/cqrs` and `@rabelium/cqrs-redis`. Install core explicitly when you need the Nest module or event bus.

Commit your application's `pnpm-lock.yaml` to keep installs reproducible. To pin an exact build in the URL itself, replace `#packages` with `#` followed by the full commit ID from the [packages branch](https://github.com/rabelium/nest-cqrs/commits/packages). Use the same revision for core and adapters. The `main` branch contains workspace sources for development.

## Develop the library locally

Use Node 24 (see `.nvmrc`) and pnpm 12.30.1. The private root builds six packages. The four-process example needs a disposable Redis 6.2+ instance.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm test
pnpm verify:packages
pnpm verify:git
```

The test command builds the packages and example, checks TypeScript contracts and runs the Node test suite. Live tests are conditional on broker environment variables. The package check uses the system tar command, packs each package and creates clean consumer installs outside the workspace. It checks driver isolation, compiles a strict TypeScript consumer for each package, then boots Nest and executes a query. It runs both CommonJS and ESM consumers on Nest 12 and checks the core package separately on Nest 10 and 11. Registry access or a populated cache is required.

`pnpm verify:git` stages the compiled packages in the ignored `git-packages/` directory and tests individual and combined installs against a temporary Git repository. CI pushes the tested files to the `packages` branch after a successful main build. This branch is generated automatically. Make changes on `main` through pull requests. After CI finishes, run `pnpm verify:github` on the corresponding source revision to test the private GitHub URLs against your local build.

### One entry point, four processes

Run the following commands in separate terminals from the workspace root after building. Set the same REDIS_URL in each shell if Redis is elsewhere. Wait for the first three processes to print their ready messages.

```sh
APP_ROLE=infrastructure node examples/dist/main.js
APP_ROLE=domain node examples/dist/main.js
APP_ROLE=application node examples/dist/main.js
APP_ROLE=presentation node examples/dist/main.js
```

The presentation CLI requests a user with a padded name. The application asks the domain worker to normalize it and the infrastructure worker to store it. The CLI prints `{"id":"demo-1","name":"Ada"}` and exits. Use Ctrl+C to stop the other workers. Storage is an in-memory Map for this demo. The [single entry point](examples/src/main.ts) loads only the selected provider. The example uses a shared checkout. For physical isolation, deploy each role with its own dependencies and copy only its compiled provider and the launcher.

## NestJS application

Install the core alongside Nest 10, 11 or 12, RxJS 7.1+ and reflect-metadata 0.2.2. Use Node 20.19.x or Node 22.12+ for Nest 12 interoperability. NATS requires Node 22.12+. Add only the desired adapter to each consuming package. Workspace development installs all drivers so they can be built and tested. A deployed consumer should depend on individual packages.

```ts
import { Injectable, Module } from '@nestjs/common';
import { CqrsModule, EventBus, EventHandler, QueryHandler, Message } from '@rabelium/cqrs';

interface Messages {
  'users.get.v1': Message<{ id: string }, { name: string }>;
  'users.viewed.v1': Message<{ id: string }>;
}

@Injectable()
class Users {
  @QueryHandler('users.get.v1')
  get(input: { id: string }) {
    return { name: 'User ' + input.id };
  }

  @EventHandler('users.viewed.v1')
  log(input: { id: string }) {
    console.log('Viewed', input.id);
  }
}

@Injectable()
class Client {
  constructor(private readonly bus: EventBus<Messages>) {}

  async view(id: string) {
    const user = await this.bus.execute('users.get.v1', { id }, { timeoutMs: 2000 });
    await this.bus.emit('users.viewed.v1', { id });
    return user;
  }
}

@Module({
  imports: [CqrsModule.forRoot()],
  providers: [Users, Client],
})
export class AppModule {}
```

For Redis, replace the module registration with the following expression in each process. Register only the handlers that process owns.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { RedisTransport } from '@rabelium/cqrs-redis';

CqrsModule.forRoot({
  transport: new RedisTransport({ url: process.env.REDIS_URL, namespace: 'orders_v2' }),
  timeoutMs: 5000,
});
```

Register once per Nest context. Use singleton providers or controllers. Enable TypeScript decorators and decorator metadata. Use `NestFactory.createApplicationContext()` for a worker and `app.enableShutdownHooks()` for signal handling. Start sending after Nest initialization resolves. Await `app.close()` on manual shutdown.

## Small API

| Operation | Handler | Behavior |
| --- | --- | --- |
| `await bus.execute(key, input, { timeoutMs })` | `@CommandHandler(key)`, `@QueryHandler(key)` or `@RequestHandler(key)` | One competing request route and one correlated reply |
| `await bus.emit(key, input)` | `@EventHandler(key)` | Fan-out to listening instances |
| `bus.handle(key, callback)` and `bus.on(key, callback)` | Manual registration | Requests and events respectively, before startup |

Outside Nest, construct `new EventBus({ transport })`, register handlers, await `start()` and finally await `close()`. For a multi-node local test, pass separate `new MemoryTransport(hub)` instances sharing a single `new MemoryHub()`. One transport belongs to one bus. A closed bus cannot be restarted.

Use an optional `EventBus<Messages>` registry for checked caller inputs, inferred outputs and typed manual handlers. Decorator strings do not type-check method signatures. All transports use JSON. Send plain data and serialize dates explicitly. Use the optional `validate(pattern, payload, kind)` hook on receipt to check application schemas and throw a `CqrsError` on invalid requests. Pattern segments use letters, digits, underscores or hyphens separated by dots, up to 140 characters. Namespaces allow letters, digits, underscores and hyphens up to 48 characters.

### Errors and delivery

- Throw `new CqrsError('EXISTS', 'User exists', { id }, false)` to return a public code, message, optional JSON details and retryable flag. Unexpected handler failures go to `onError` or the Nest logger and return a generic INTERNAL error. Map errors to HTTP at the edge.
- Deadlines default to 5 seconds. A timeout rejects with RequestTimeoutError and discards late replies. It cannot cancel an operation already in progress. Synchronize clocks. Expired queued requests are discarded. No automatic application retries are performed.
- Await emit to detect publication failures. Event handlers report failures locally. Remote publication does not wait for all subscribers. The memory transport waits for local listeners.
- Retries and connection failures can repeat a side effect. Use business idempotency keys and transactional constraints. Use an outbox if event publication must survive a process crash after a database write.
- All active instances receive events. For work that should run once across replicas, model it as a request. Validate untrusted data and restrict broker permissions per role. Namespaces separate routes and confer no authorization.

## Adapter choices

Each adapter declares core as an optional peer and includes its own copy of the transport contract and namespace validator. Configuration below shows the constructor argument. Use the same namespace and broker for communicating nodes.

| Package suffix | Export and options | Routing and requirements |
| --- | --- | --- |
| Core only | `MemoryTransport()` | One process, optional shared hub, round-robin requests |
| `-redis` | `RedisTransport({ url, client, namespace, reclaimMs })` | Redis 6.2+, Streams group per request pattern, Pub/Sub for replies and events |
| `-nats` | `NatsTransport({ client: { servers }, namespace, headers })` | Node 22.12+, Core NATS queue groups for requests, ephemeral delivery |
| `-rabbitmq` | `RabbitMqTransport({ url, prefetch, namespace })` | Durable request queues, confirmed publication, exclusive event and reply queues |
| `-mqtt` | `MqttTransport({ url, client, namespace })` | MQTT 5 broker supporting shared subscriptions, QoS 1, unique client IDs |
| `-kafka` | `KafkaTransport({ client: { brokers }, namespace, partitions, replicationFactor })` | Topic per pattern, group per request pattern, unique event groups and instance reply topics |

**Redis.** Budget two connections plus one blocking reader per request pattern per worker. Handlers on a single reader run sequentially. Avoid recursive calls to the same route. Set reclaimMs above the longest possible handler duration. The default is 60 seconds. A worker claims abandoned entries and removes acknowledged records. Keep one consumer group per request stream. Monitor unserved streams, old consumer metadata and retention. Events and replies can be lost during disconnects.

**RabbitMQ.** Handler outcomes, including structured errors, are acknowledged after the reply publish confirms. A failed delivery can requeue once, then dead-letter or drop according to broker policy. Configure dead lettering and monitor queues. Use supervision to restart failed connections. MQTT shared subscriptions and NATS queue groups also require healthy consumers. MQTT acknowledgements are handled by the driver.

**Kafka.** Allow topic metadata reads, creation and deletion for the test namespace. Each request pattern adds a consumer. The defaults are three request/event partitions and replication factor one for local development. Set production replication explicitly. The adapter deletes its reply topic during normal shutdown. Clean up orphan reply topics after crashes and set retention on persistent topics. Keep handlers within consumer session limits. Kafka is a heavier choice for frequent short-lived request clients. KafkaJS 2.2.4 may emit a Node 24 `TimeoutNegativeWarning` from its internal request queue. The library enforces its own request deadlines. Adding a replica triggers a group rebalance, so budget for consumer startup and monitor persistent rejoin failures.

## Testing with brokers

For a reproducible local run, start Docker and use the dedicated Compose project below. The five brokers bind only to loopback. `test:brokers` overrides shell broker variables inside the test process and uses the ports in [tests/compose.cjs](tests/compose.cjs). Run the last command even if a test fails. It removes this project's containers and disposable volumes.

```sh
docker compose -p cqrs-integration up -d --wait --wait-timeout 120
pnpm test:brokers
docker compose -p cqrs-integration down -v
```

To test a subset, use `pnpm test` with your own disposable services. These tests create streams, queues, consumer groups and topics under random namespaces. Some persistent resources remain after tests. Set only the endpoints you have available, then run `pnpm test`.

```sh
export REDIS_URL=redis://127.0.0.1:6379
export NATS_URL=nats://127.0.0.1:4222
export AMQP_URL=amqp://127.0.0.1:5672
export MQTT_URL=mqtt://127.0.0.1:1883
export KAFKA_BROKERS=127.0.0.1:9092
pnpm test
```

The Redis suite also exercises recovery of abandoned work and launches four independent Nest processes. MQTT driver declarations refer to browser worker types. TypeScript consumers checking those dependencies may need DOM in compilerOptions.lib, as in tests/tsconfig.json.

## Custom transports

Implement the exported Transport interface with open, send and close. Open receives exact routes, an asynchronous receiver and an error reporter. Establish subscriptions before resolving. Start delivery asynchronously so open can finish before the first handler returns. Distribute request routes across workers, broadcast event routes and address replies only to their owner. Await the receiver before acknowledging work where supported. Close must release subscriptions and connections even after partial startup failure.

## Maintenance

Builds use TypeScript 7 via the `@typescript/native` alias and NodeNext module resolution. The `typescript` alias provides the TypeScript 6 API for typescript-eslint 8. Use `pnpm exec tsc --version` to check the build compiler. The two versions follow [Microsoft’s side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0).

`pnpm clean` removes compiled packages and examples. `pnpm test:coverage` writes `coverage/lcov.info` for the loaded JavaScript files. Set the broker environment variables to include all drivers. Run `pnpm check:security` for the same source, license and dependency checks used in CI.

The Security workflow runs ESLint security rules on the library and examples. It audits the dependency graph at moderate severity and checks installed package licenses against the review policy in `scripts/check-licenses.cjs`. Exceptions from the original lockfile are scoped to exact versions. Review any new exceptions explicitly.

GitHub CodeQL and Dependency Review run on public repositories. For a private organization repository, enable GitHub Code Security first and set the Actions repository variable `CODE_SECURITY_ENABLED` to `true`. On personal private repositories these two jobs are skipped. The portable checks above still run, but have different coverage from CodeQL.

For protected branches, require pull requests and the checks `Test & Build`, `Source and license checks` and `Security Audit`. Keep force pushes and deletion disabled.

CI runs the workspace checks, isolated installs and live broker tests. The manual **Prepare release candidate** workflow builds six review tarballs from the checked-in versions. It does not publish. The separate **Publish alpha packages** workflow requires a manual run on main and the exact reviewed alpha version. See the [migration and release checklist](MIGRATION.md).

[MIT](LICENSE) · Racem Zouaghi
