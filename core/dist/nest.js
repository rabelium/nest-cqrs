"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var CqrsModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CqrsModule = exports.EventBusExplorer = exports.CommandHandler = exports.QueryHandler = exports.RequestHandler = exports.EventHandler = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const event_bus_1 = require("./event-bus");
const META = Symbol('rabelium:handler');
const EventHandler = (name) => (0, common_1.SetMetadata)(META, { kind: 'on', name });
exports.EventHandler = EventHandler;
const RequestHandler = (name) => (0, common_1.SetMetadata)(META, { kind: 'handle', name });
exports.RequestHandler = RequestHandler;
exports.QueryHandler = exports.RequestHandler;
exports.CommandHandler = exports.RequestHandler;
let EventBusExplorer = class EventBusExplorer {
    discovery;
    scanner;
    reflector;
    bus;
    constructor(discovery, scanner, reflector, bus) {
        this.discovery = discovery;
        this.scanner = scanner;
        this.reflector = reflector;
        this.bus = bus;
    }
    async onApplicationBootstrap() {
        const seen = new Set();
        for (const wrapper of [...this.discovery.getProviders(), ...this.discovery.getControllers()]) {
            const instance = wrapper.instance;
            if (!instance || !wrapper.metatype || seen.has(instance) || typeof instance !== 'object')
                continue;
            seen.add(instance);
            const prototype = Object.getPrototypeOf(instance);
            if (!prototype)
                continue;
            for (const key of this.scanner.getAllMethodNames(prototype)) {
                // eslint-disable-next-line security/detect-object-injection -- Keys come from Nest’s prototype scanner, never from messages.
                const method = prototype[key];
                const binding = this.reflector.get(META, method);
                if (!binding)
                    continue;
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
};
exports.EventBusExplorer = EventBusExplorer;
exports.EventBusExplorer = EventBusExplorer = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.DiscoveryService, core_1.MetadataScanner, core_1.Reflector, event_bus_1.EventBus])
], EventBusExplorer);
let CqrsModule = CqrsModule_1 = class CqrsModule {
    static forRoot(options = {}) {
        return {
            module: CqrsModule_1,
            global: true,
            imports: [core_1.DiscoveryModule],
            providers: [{ provide: event_bus_1.EventBus, useFactory: () => new event_bus_1.EventBus(options) }, EventBusExplorer],
            exports: [event_bus_1.EventBus],
        };
    }
};
exports.CqrsModule = CqrsModule;
exports.CqrsModule = CqrsModule = CqrsModule_1 = __decorate([
    (0, common_1.Module)({})
], CqrsModule);
