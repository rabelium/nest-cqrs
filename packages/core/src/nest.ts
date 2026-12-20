import {
  DynamicModule,
  Injectable,
  Module,
  OnApplicationBootstrap,
  OnModuleDestroy,
  SetMetadata,
} from '@nestjs/common';
import { DiscoveryModule, DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { EventBus, CqrsModuleOptions } from './event-bus';

const META = Symbol('rabelium:handler');
type Binding = { kind: 'on' | 'handle'; name: string };
export const EventHandler = (name: string): MethodDecorator =>
  SetMetadata(META, { kind: 'on', name });
export const RequestHandler = (name: string): MethodDecorator =>
  SetMetadata(META, { kind: 'handle', name });
export const QueryHandler = RequestHandler;
export const CommandHandler = RequestHandler;

@Injectable()
export class EventBusExplorer implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
    private readonly bus: EventBus,
  ) {}
  async onApplicationBootstrap() {
    const seen = new Set<object>();
    for (const wrapper of [...this.discovery.getProviders(), ...this.discovery.getControllers()]) {
      const instance = wrapper.instance;
      if (!instance || !wrapper.metatype || seen.has(instance) || typeof instance !== 'object')
        continue;
      seen.add(instance);
      const prototype = Object.getPrototypeOf(instance);
      if (!prototype) continue;
      for (const key of this.scanner.getAllMethodNames(prototype)) {
        // eslint-disable-next-line security/detect-object-injection -- Keys come from Nest’s prototype scanner, never from messages.
        const method = prototype[key];
        const binding = this.reflector.get<Binding>(META, method);
        if (!binding) continue;
        if (wrapper.isTransient || !wrapper.isDependencyTreeStatic())
          throw new Error(`CQRS requires singleton handlers: ${key}`);
        this.bus[binding.kind](binding.name, method.bind(instance));
      }
    }
    await this.bus.start();
  }
  async onModuleDestroy() {
    await this.bus.close();
  }
}

@Module({})
export class CqrsModule {
  static forRoot(options: CqrsModuleOptions = {}): DynamicModule {
    return {
      module: CqrsModule,
      global: true,
      imports: [DiscoveryModule],
      providers: [{ provide: EventBus, useFactory: () => new EventBus(options) }, EventBusExplorer],
      exports: [EventBus],
    };
  }
}
