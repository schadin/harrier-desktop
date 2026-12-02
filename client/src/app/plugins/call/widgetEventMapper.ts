import type { IRoomEvent } from 'matrix-widget-api';
import type { IToDeviceMessage } from 'matrix-widget-api/lib/interfaces/IToDeviceMessage';
import type { CallWidgetRoomEventView, CallWidgetToDeviceEventView } from '@harrier/core';

export const toWidgetRoomEvent = (event: CallWidgetRoomEventView): IRoomEvent => ({
  type: event.type,
  sender: event.sender,
  event_id: event.eventId,
  room_id: event.roomId,
  ...(event.stateKey !== undefined ? { state_key: event.stateKey } : {}),
  origin_server_ts: event.timestamp,
  content: event.content as IRoomEvent['content'],
  unsigned: (event.unsigned ?? {}) as IRoomEvent['unsigned'],
});

export const toWidgetToDeviceEvent = (event: CallWidgetToDeviceEventView): IToDeviceMessage => ({
  sender: event.sender,
  type: event.type,
  content: event.content as IToDeviceMessage['content'],
});
