export interface MessageError {
    code: string;
    message: string;
    details?: unknown;
    retryable?: boolean;
}
/** Explicitly public error fields. Never put secrets in message or details. */
export declare class CqrsError extends Error implements MessageError {
    readonly code: string;
    readonly details?: unknown;
    readonly retryable: boolean;
    constructor(code: string, message: string, details?: unknown, retryable?: boolean);
    toJSON(): MessageError;
}
export declare class RequestTimeoutError extends CqrsError {
    constructor(pattern: string, timeoutMs: number);
}
