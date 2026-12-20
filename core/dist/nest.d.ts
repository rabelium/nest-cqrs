import { DynamicModule, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { EventBus, CqrsModuleOptions } from './event-bus';
export declare const EventHandler: (name: string) => MethodDecorator;
export declare const RequestHandler: (name: string) => MethodDecorator;
export declare const QueryHandler: typeof RequestHandler;
export declare const CommandHandler: typeof RequestHandler;
export declare class EventBusExplorer implements OnApplicationBootstrap, OnModuleDestroy {
    private readonly discovery;
    private readonly scanner;
    private readonly reflector;
    private readonly bus;
    constructor(discovery: DiscoveryService, scanner: MetadataScanner, reflector: Reflector, bus: EventBus);
    onApplicationBootstrap(): Promise<void>;
    onModuleDestroy(): Promise<void>;
}
export declare class CqrsModule {
    static forRoot(options?: CqrsModuleOptions): DynamicModule;
}
