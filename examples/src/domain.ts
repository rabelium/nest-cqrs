import { Injectable } from '@nestjs/common';
import { QueryHandler, CqrsError } from '../../packages/core';
import type { User } from './contracts';

@Injectable()
export class Domain {
  @QueryHandler('users.normalize.v1')
  normalize(user: User): User {
    if (!user?.name?.trim()) throw new CqrsError('NAME_REQUIRED', 'Name is required');
    return { ...user, name: user.name.trim() };
  }
}
