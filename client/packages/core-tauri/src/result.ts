import { CoreError, type CoreResult } from '@harrier/core';
import { coreErrorFromDto } from './error';
import type { CoreCommand, CoreTransport, CoreTransportArgs } from './transport';

/** Shared no-op used by read-only listeners and sync operations. */
export const noop = () => undefined;

/** Builds the `unsupported` answer of the read-only profile. */
export const unsupportedResult = <T>(feature: string): CoreResult<T> => ({
  ok: false,
  error: new CoreError('unsupported', `${feature} is unavailable in the read-only profile`),
});

/** Async variant for contract operations that return a promise. */
export const unsupportedTask = <T>(feature: string): Promise<CoreResult<T>> =>
  Promise.resolve(unsupportedResult<T>(feature));

/** Runs one core command and maps every rejection into the `CoreResult` shape. */
export async function invokeCore<T>(
  transport: CoreTransport,
  command: CoreCommand,
  args?: CoreTransportArgs
): Promise<CoreResult<T>> {
  try {
    return { ok: true, value: await transport.invoke<T>(command, args) };
  } catch (error) {
    return { ok: false, error: coreErrorFromDto(error) };
  }
}
