import type { CoreError } from '@harrier/core';

/**
 * Converts a serialized `CoreError` DTO from IPC into the contract class.
 *
 * TODO(8.3): map code, retryable, httpStatus, errcode and retryAfterMs.
 */
export function coreErrorFromDto(value: unknown): CoreError {
  throw new Error(`@harrier/core-tauri: coreErrorFromDto is not implemented (${String(value)})`);
}
