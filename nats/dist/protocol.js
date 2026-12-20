"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.namespace = namespace;
function namespace(value = 'cqrs') {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(value))
        throw new Error('Invalid CQRS namespace');
    return value;
}
