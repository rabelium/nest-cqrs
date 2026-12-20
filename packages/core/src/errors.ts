export interface MessageError {
  code: string;
  message: string;
  details?: unknown;
  retryable?: boolean;
}

/** Explicitly public error fields. Never put secrets in message or details. */
export class CqrsError extends Error implements MessageError {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'CqrsError';
  }
  toJSON(): MessageError {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
      retryable: this.retryable,
    };
  }
}

export class RequestTimeoutError extends CqrsError {
  constructor(pattern: string, timeoutMs: number) {
    super('TIMEOUT', `No response for ${pattern} within ${timeoutMs} ms`);
    this.name = 'RequestTimeoutError';
  }
}
