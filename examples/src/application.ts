import { Injectable } from '@nestjs/common';
import { CommandHandler, EventBus } from '../../packages/core';
import type { Messages, User } from './contracts';

@Injectable()
export class Application {
  constructor(private readonly bus: EventBus<Messages>) {}
  @CommandHandler('users.create.v1')
  async execute(input: User) {
    const user = await this.bus.execute('users.normalize.v1', input);
    return this.bus.execute('users.save.v1', user);
  }
}
