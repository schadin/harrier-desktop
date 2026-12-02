import type {
  CallWidgetRoomEventView,
  CallWidgetToDeviceEventView,
  DecryptionFailureCode,
  DecryptionFailureReason,
  JsonObject,
  MatrixEventView,
} from '@harrier/core';
import { MatrixEvent } from 'matrix-js-sdk';
import { numberOrUndefined, toPlainJsonObject } from './plain';

export const DECRYPTION_FAILURE_CODES: readonly DecryptionFailureCode[] = [
  'MEGOLM_UNKNOWN_INBOUND_SESSION_ID',
  'MEGOLM_KEY_WITHHELD',
  'MEGOLM_KEY_WITHHELD_FOR_UNVERIFIED_DEVICE',
  'OLM_UNKNOWN_MESSAGE_INDEX',
  'HISTORICAL_MESSAGE_NO_KEY_BACKUP',
  'HISTORICAL_MESSAGE_BACKUP_UNCONFIGURED',
  'HISTORICAL_MESSAGE_WORKING_BACKUP',
  'HISTORICAL_MESSAGE_USER_NOT_JOINED',
  'SENDER_IDENTITY_PREVIOUSLY_VERIFIED',
  'UNSIGNED_SENDER_DEVICE',
  'UNKNOWN_SENDER_DEVICE',
  'UNKNOWN_ERROR',
];

export const decryptionFailureCode = (event: MatrixEvent): DecryptionFailureCode | undefined => {
  const code = event.decryptionFailureReason;
  return code && DECRYPTION_FAILURE_CODES.includes(code as DecryptionFailureCode)
    ? (code as DecryptionFailureCode)
    : undefined;
};

export const decryptionFailureReason = (
  event: MatrixEvent,
  content: JsonObject
): DecryptionFailureReason | undefined => {
  const code = decryptionFailureCode(event);
  if (code === 'MEGOLM_UNKNOWN_INBOUND_SESSION_ID') return 'missing-keys';
  if (code === 'UNSIGNED_SENDER_DEVICE' || code === 'UNKNOWN_SENDER_DEVICE')
    return 'unknown-device';
  if (code) return 'unknown';
  return content.msgtype === 'm.bad.encrypted' ? 'missing-keys' : undefined;
};

export const toMatrixEventView = (event: MatrixEvent): MatrixEventView => {
  const raw = event.event;
  const originServerTs = numberOrUndefined(raw.origin_server_ts);
  return {
    event_id: event.getId() ?? '',
    ...(typeof raw.room_id === 'string' ? { room_id: raw.room_id } : {}),
    sender: event.getSender() ?? '',
    type: event.getWireType(),
    content: toPlainJsonObject(raw.content),
    ...(originServerTs !== undefined ? { origin_server_ts: originServerTs } : {}),
    ...(typeof raw.state_key === 'string' ? { state_key: raw.state_key } : {}),
    ...(raw.unsigned !== undefined ? { unsigned: toPlainJsonObject(raw.unsigned) } : {}),
  };
};

export const originalContentOf = (event: MatrixEvent): JsonObject =>
  toPlainJsonObject(
    (event as MatrixEvent & { getOriginalContent?: () => unknown }).getOriginalContent?.() ??
      event.getContent()
  );

export const editContentOf = (edit: MatrixEvent): JsonObject =>
  toPlainJsonObject(
    ((edit as MatrixEvent & { getOriginalContent?: <T>() => T }).getOriginalContent?.() ??
      edit.getContent())['m.new_content' as keyof object]
  );

export const ENCRYPTED_CONTENT_FIELDS = new Set([
  'algorithm',
  'ciphertext',
  'device_id',
  'sender_key',
  'session_id',
]);

export const effectiveContentOf = (event: MatrixEvent, edit?: MatrixEvent): JsonObject => {
  const content = edit ? editContentOf(edit) : originalContentOf(event);
  if (event.getWireType() !== 'm.room.encrypted') return content;
  const wireContent = toPlainJsonObject(
    (event as MatrixEvent & { getWireContent?: () => unknown }).getWireContent?.() ??
      event.getContent()
  );
  Object.entries(wireContent).forEach(([key, value]) => {
    if (ENCRYPTED_CONTENT_FIELDS.has(key) || Object.prototype.hasOwnProperty.call(content, key)) {
      return;
    }
    Object.defineProperty(content, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  });
  return content;
};

export const toEventSource = (
  event: MatrixEvent,
  edit?: MatrixEvent
): { original: MatrixEventView; effective: MatrixEventView } => ({
  original: toMatrixEventView(event),
  effective: toMatrixEventView(
    new MatrixEvent({
      ...event.getEffectiveEvent(),
      type: event.getType(),
      content: effectiveContentOf(event, edit),
    })
  ),
});

export const toCallWidgetRoomEventView = (event: MatrixEvent): CallWidgetRoomEventView => {
  const effective = event.getEffectiveEvent();
  const content = effectiveContentOf(event);
  const unsignedRaw = (effective as { unsigned?: unknown }).unsigned;
  const stateKey = (effective as { state_key?: unknown }).state_key;
  const roomId = (effective as { room_id?: unknown }).room_id ?? event.getRoomId() ?? '';
  const timestamp = (effective as { origin_server_ts?: unknown }).origin_server_ts;
  const sender = event.getSender() ?? '';
  return {
    eventId: event.getId() ?? '',
    roomId: typeof roomId === 'string' ? roomId : '',
    sender,
    type: event.getType(),
    content,
    timestamp:
      typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : event.getTs(),
    ...(typeof stateKey === 'string' ? { stateKey } : {}),
    ...(unsignedRaw !== undefined ? { unsigned: toPlainJsonObject(unsignedRaw) } : {}),
  };
};

export const toCallWidgetToDeviceEventView = (event: MatrixEvent): CallWidgetToDeviceEventView => ({
  sender: event.getSender() ?? '',
  type: event.getType(),
  content: effectiveContentOf(event),
});

export type WidgetTerminalDecryption = 'clear' | 'decrypted';

export const resolveWidgetTerminalDecryption = (
  event: MatrixEvent
): WidgetTerminalDecryption | null => {
  if (event.isRedacted()) return event.isEncrypted() ? 'decrypted' : 'clear';
  if (!event.isEncrypted()) return 'clear';
  if (event.isDecryptionFailure()) return null;
  if (event.getClearContent() !== null) return 'decrypted';
  return null;
};
