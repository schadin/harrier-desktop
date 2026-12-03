import { CoreError, type CoreCapabilities } from '@harrier/core';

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

const SURFACE_LABELS: Record<CoreWriteSurface, string> = {
  message: 'Sending messages',
  edit: 'Editing messages',
  reaction: 'Adding reactions',
  redaction: 'Deleting messages',
  upload: 'Uploading files',
  typing: 'Sending typing notifications',
  receipt: 'Sending read receipts',
  presence: 'Changing presence',
  'room-create': 'Creating rooms',
  'room-join': 'Joining rooms',
  'room-leave': 'Leaving rooms',
  moderation: 'Moderating members',
  'room-settings': 'Changing room settings',
};

export function canWrite(capabilities: CoreCapabilities, surface: CoreWriteSurface): boolean {
  return readOnlyError(capabilities, surface) === null;
}

export function readOnlyError(
  capabilities: CoreCapabilities,
  surface: CoreWriteSurface
): CoreError | null {
  if (!capabilities.readOnly) return null;
  return new CoreError(
    'unsupported',
    `${SURFACE_LABELS[surface]} is not available in read-only mode`
  );
}
