# Migrating from 0.0.1-alpha.1

The proposed version is 0.1.0-alpha.0. This release changes both registration and the wire protocol. Use a separate namespace and migrate all communicating services together. Keep the old deployment available for rollback and drain its outstanding requests before shutdown. Avoid routing a single write to both deployments.

## Consumer changes

| Earlier API | Replacement |
| --- | --- |
| `CqrsModule.forRoot()` | Same call for local delivery |
| `transport: { type: TransportType.REDIS, host, port }` | `transport: new RedisTransport({ client: { host, port } })` from @rabelium/cqrs-redis |
| TransportType, direct Subject subclasses and SUBJECT injection | Adapter instances implementing Transport |
| `@EventHandler('get')` returning data to execute | Use `@QueryHandler('get')` |
| `@EventHandler('save')` returning a write result | Use `@CommandHandler('save')` |
| `@EventHandler('saved')` receiving an emitted event | Keep this decorator |
| `bus.on()` for a request | `bus.handle()` before startup |
| `bus.emit()` returning void | Await the returned promise or attach a rejection handler |
| `bus.execute<Input, Output>()` | `EventBus<MyMessages>` and `bus.execute(key, input)` |
| HTTP exception reconstruction | Throw public CqrsError values, map to HTTP in presentation |
| Direct `new EventBus(subject)` | `new EventBus({ transport })`, register handlers, await start and close |
| Unbounded wait for a reply | Five-second default, configurable with timeoutMs globally or per call |

Only one request handler may own a pattern in a process. Event listeners may share patterns. To use one function for both, expose two separately decorated methods that delegate to the same function. The three request decorators share a route. Do not reuse the same pattern for a query and a command.

## Package changes

The private root manages the pnpm workspace. The published core name stays @rabelium/cqrs. Choose one adapter and install it alongside core. In the workspace, depend on the selected packages via workspace:*. In an external project, consume matching releases or local tarballs from pnpm pack. Build core before packing adapters. No publication is required for local development.

Nest 10 and 11 are declared as peers. The main suite runs on Nest 11. Package verification boots a separate Nest 10 consumer for core. Use Node 22.14 or newer for development. The package runtime floor is Node 20 except for the NATS adapter, which requires Node 22. Check each driver against the target runtime.

Move broker connection settings into the adapter constructor. Use client for ioredis, NATS, MQTT and KafkaJS client options. RabbitMQ accepts url and prefetch. Move static NATS headers to the top-level `headers` field of `NatsTransport`. Each bus requires a new transport instance. Custom queue names, raw Subject lifecycle methods, vendor-specific convenience methods and driver re-exports from the original release are removed. Check for these usages before migrating. Test each broker configuration on a disposable instance.

## Release checklist

1. Confirm the prerelease version and peer ranges against the destination registry. Keep all six versions aligned and update each adapter’s core peer range. Regenerate the pnpm lockfile after changing versions. Keep the workspace root private and unversioned.
2. Run pnpm test with the relevant broker environment variables. Run pnpm verify:packages. Run `pnpm test:brokers` against the disposable Compose stack for all five adapters. Verify existing application-specific Nest 10 integrations separately.
3. Check permissions and readiness, timeouts, idempotency, privacy of public errors and broker retention policies. Ensure all consumers can handle plain JSON.
4. Switch traffic by deployment. A request timing out leaves its outcome uncertain. Reconcile writes before retrying.
