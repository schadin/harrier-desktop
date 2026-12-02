import type { CoreCapabilities, CoreError } from '@harrier/core';

export type CoreWriteSurface =
  | 'message'
  | 'edit'
  | 'reaction'
  | 'redaction'
  | 'upload'
  | 'typing'
  | 'receipt'
  | 'presence'
  | 'room-create'
  | 'room-join'
  | 'room-leave'
  | 'moderation'
  | 'room-settings';

export function canWrite(capabilities: CoreCapabilities, surface: CoreWriteSurface): boolean {
  throw new Error(`unimplemented: ${surface} readOnly=${capabilities.readOnly}`);
}

export function readOnlyError(
  capabilities: CoreCapabilities,
  surface: CoreWriteSurface
): CoreError | null {
  throw new Error(`unimplemented: ${surface} readOnly=${capabilities.readOnly}`);
}
