import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CqrsModule, EventBus } from '../../packages/core';
import { RedisTransport } from '../../packages/redis';
import type { Messages } from './contracts';

async function providers(role: string) {
  switch (role) {
    case 'presentation':
      return [];
    case 'application':
      return [(await import('./application.js')).Application];
    case 'domain':
      return [(await import('./domain.js')).Domain];
    case 'infrastructure':
      return [(await import('./infrastructure.js')).Infrastructure];
    default:
      throw new Error('Unknown APP_ROLE');
  }
}
async function main() {
  const role = process.env.APP_ROLE ?? 'presentation';
  const selected = await providers(role);
  @Module({
    imports: [
      CqrsModule.forRoot({
        transport: new RedisTransport({
          url: process.env.REDIS_URL,
          namespace: process.env.CQRS_NAMESPACE ?? 'demo',
        }),
      }),
    ],
    providers: selected,
  })
  class Root {}
  const app = await NestFactory.createApplicationContext(Root, {
    logger: false,
    abortOnError: false,
  });
  app.enableShutdownHooks();
  if (role === 'presentation') {
    try {
      const bus = app.get<EventBus<Messages>>(EventBus);
      const result = await bus.execute('users.create.v1', { id: 'demo-1', name: '  Ada  ' });
      console.log(JSON.stringify(result));
    } finally {
      await app.close();
    }
  } else console.log('ready', role);
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
