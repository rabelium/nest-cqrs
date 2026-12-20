"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RequestTimeoutError = exports.CqrsError = void 0;
/** Explicitly public error fields. Never put secrets in message or details. */
class CqrsError extends Error {
    code;
    details;
    retryable;
    constructor(code, message, details, retryable = false) {
        super(message);
        this.code = code;
        this.details = details;
        this.retryable = retryable;
        this.name = 'CqrsError';
    }
    toJSON() {
        return {
            code: this.code,
            message: this.message,
            details: this.details,
            retryable: this.retryable,
        };
    }
}
exports.CqrsError = CqrsError;
class RequestTimeoutError extends CqrsError {
    constructor(pattern, timeoutMs) {
        super('TIMEOUT', `No response for ${pattern} within ${timeoutMs} ms`);
        this.name = 'RequestTimeoutError';
    }
}
exports.RequestTimeoutError = RequestTimeoutError;
