import type { Message } from '../../packages/core';

export interface User {
  id: string;
  name: string;
}
export interface Messages {
  'users.create.v1': Message<User, User>;
  'users.normalize.v1': Message<User, User>;
  'users.save.v1': Message<User, User>;
}
