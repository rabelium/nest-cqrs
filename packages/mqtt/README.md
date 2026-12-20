# @rabelium/cqrs-mqtt

Use pnpm 12 with [GitHub read access](https://github.com/rabelium/nest-cqrs/blob/main/README.MD#install-from-private-github).

```sh
pnpm add 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/core' 'git+https://github.com/rabelium/nest-cqrs.git#packages&path:/mqtt'
```

If core is already installed, pass just the adapter URL. Register once per Nest application context.

```ts
import { CqrsModule } from '@rabelium/cqrs';
import { MqttTransport } from '@rabelium/cqrs-mqtt';

CqrsModule.forRoot({ transport: new MqttTransport({ url: 'mqtt://localhost' }) });
```

Use an MQTT 5 broker that supports shared subscriptions. Each instance needs its own client ID. Requests use a shared filter at QoS 1, so design writes for redelivery. MQTT driver types can require `DOM` in your TypeScript `lib` list.

See the [workspace guide](https://github.com/rabelium/nest-cqrs) for broker requirements and delivery behavior.
