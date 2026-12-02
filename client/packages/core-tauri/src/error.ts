import { CoreError, type CoreErrorCode } from '@harrier/core';
import type { CoreErrorDto } from './transport';

const CORE_ERROR_CODES: readonly CoreErrorCode[] = [
  'unknown',
  'network',
  'unauthorized',
  'forbidden',
  'not-found',
  'invalid-request',
  'conflict',
  'rate-limited',
  'unsupported',
  'cancelled',
];

const isCoreErrorCode = (value: unknown): value is CoreErrorCode =>
  typeof value === 'string' && CORE_ERROR_CODES.includes(value as CoreErrorCode);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const readMessage = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message;
  if (isRecord(value) && typeof value.message === 'string') return value.message;
  return String(value);
};

/**
 * Converts a serialized `CoreError` DTO from IPC into the contract class.
 *
 * Unknown codes and non-DTO rejections become `unknown` errors, so a broken
 * bridge never loses the failure itself.
 */
export function coreErrorFromDto(value: unknown): CoreError {
  if (value instanceof CoreError) return value;

  if (!isRecord(value)) {
    return new CoreError('unknown', readMessage(value));
  }

  const dto = value as Partial<CoreErrorDto>;
  const code = isCoreErrorCode(dto.code) ? dto.code : 'unknown';

  return new CoreError(
    code,
    readMessage(value),
    typeof dto.retryable === 'boolean' ? dto.retryable : undefined,
    typeof dto.httpStatus === 'number' ? dto.httpStatus : undefined,
    typeof dto.errcode === 'string' ? dto.errcode : undefined,
    dto.data,
    typeof dto.retryAfterMs === 'number' ? dto.retryAfterMs : undefined
  );
}
