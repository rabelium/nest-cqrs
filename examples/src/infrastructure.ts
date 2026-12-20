import { Injectable } from '@nestjs/common';
import { CommandHandler } from '../../packages/core';
import type { User } from './contracts';

@Injectable()
export class Infrastructure {
  // Single-process fixture. Use a unique database constraint in production.
  private readonly users = new Map<string, User>();
  @CommandHandler('users.save.v1')
  save(user: User): User {
    if (!this.users.has(user.id)) this.users.set(user.id, user);
    return this.users.get(user.id)!;
  }
}
