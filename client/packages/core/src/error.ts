import type { CoreError as CoreErrorDto } from './generated/core';

export type { CoreErrorCode } from './generated/core';

export class CoreError extends Error {
  readonly code: CoreErrorDto['code'];

  readonly retryable: boolean;

  constructor(
    code: CoreErrorDto['code'],
    message: string,
    retryable?: boolean,
    readonly httpStatus?: CoreErrorDto['httpStatus'],
    readonly errcode?: CoreErrorDto['errcode'],
    readonly data?: unknown,
    readonly retryAfterMs?: CoreErrorDto['retryAfterMs']
  ) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
    this.retryable = retryable ?? false;
  }
}

export function toCoreError(value: unknown): CoreError {
  if (value instanceof CoreError) return value;
  if (value instanceof Error) return new CoreError('unknown', value.message);
  return new CoreError('unknown', String(value));
}
