import {
  createSnapshotStore,
  type CallWidgetFeedItem,
  type CallWidgetFeedView,
  type CallWidgetRoomEventView,
  type CallWidgetSession,
  type CallWidgetToDeviceEventView,
  type CallWidgetView,
  type RoomId,
} from '@harrier/core';
import {
  ClientEvent,
  MatrixEventEvent,
  RoomStateEvent,
  type MatrixClient,
  type MatrixEvent,
  type Room,
} from 'matrix-js-sdk';
import { toPlainJsonObject } from '../plain';

type FeedHooks = {
  isLifecycleActive: () => boolean;
  getLifecycleEpoch: () => number;
};

type InternalChannel = 'timeline' | 'state' | 'to-device';

const toRoomEventView = (event: MatrixEvent): CallWidgetRoomEventView | null => {
  const effective = event.getEffectiveEvent() as unknown as Record<string, unknown>;
  const roomId =
    (typeof effective.room_id === 'string' ? effective.room_id : event.getRoomId()) ?? '';
  const eventId =
    event.getId() ?? (typeof effective.event_id === 'string' ? effective.event_id : '');
  if (!roomId || !eventId) return null;
  const content = toPlainJsonObject(effective.content);
  const unsignedRaw = effective.unsigned;
  const stateKey = effective.state_key;
  const ts = effective.origin_server_ts;
  const type = typeof effective.type === 'string' ? effective.type : event.getType();
  return {
    eventId,
    roomId,
    sender: event.getSender() ?? (typeof effective.sender === 'string' ? effective.sender : ''),
    type,
    content,
    timestamp: typeof ts === 'number' && Number.isFinite(ts) ? ts : event.getTs(),
    ...(typeof stateKey === 'string' ? { stateKey } : {}),
    ...(unsignedRaw !== undefined ? { unsigned: toPlainJsonObject(unsignedRaw) } : {}),
  };
};

const toToDeviceEventView = (event: MatrixEvent): CallWidgetToDeviceEventView => {
  const effective = event.getEffectiveEvent() as unknown as Record<string, unknown>;
  const type = typeof effective.type === 'string' ? effective.type : event.getType();
  return {
    sender: event.getSender() ?? '',
    type,
    content: toPlainJsonObject(effective.content),
  };
};

const isRedacted = (event: MatrixEvent): boolean => event.isRedacted();

const seedReadMarkers = (client: MatrixClient): Record<string, string> => {
  const markers: Record<string, string> = {};
  client.getRooms().forEach((room) => {
    const events = room.getLiveTimeline()?.getEvents() ?? [];
    const last = [...events].reverse().find((e) => (e.getId() ?? '').length > 0);
    const id = last?.getId();
    if (id) markers[room.roomId] = id;
  });
  return markers;
};

const relationIsUnknown = (client: MatrixClient, event: MatrixEvent): boolean => {
  const relation = event.getRelation?.() as { event_id?: unknown; rel_type?: unknown } | undefined;
  const relationId = relation?.event_id;
  if (typeof relationId !== 'string' || relationId.length === 0) return false;
  // reply (m.in_reply_to) is not unknown-relation bypass per analysis
  if (event.replyEventId) return false;
  const roomId = event.getRoomId();
  const room = roomId ? client.getRoom(roomId) : null;
  if (!room) return true;
  return !room.findEventById(relationId);
};

export function createCallWidgetSession(
  client: MatrixClient,
  roomId: RoomId,
  widget: CallWidgetView,
  driver: CallWidgetSession['driver'],
  hooks: FeedHooks
): CallWidgetSession {
  let disposed = false;
  let toDeviceCounter = 0;
  const readMarkers = seedReadMarkers(client);
  const feedStore = createSnapshotStore<CallWidgetFeedView>({
    items: [],
    readMarkers: { ...readMarkers },
  });
  const pending = new Map<string, CallWidgetFeedItem>();
  const delivered = new Set<string>();
  const accepted = new Set<string>(); // internal identity strings
  const inFlight = new Set<string>();
  const eventKeyByObject = new WeakMap<MatrixEvent, Map<InternalChannel, string>>();

  const publish = () => {
    feedStore.publish({ items: [...pending.values()], readMarkers: { ...readMarkers } });
  };

  const keyFor = (event: MatrixEvent, channel: InternalChannel): string => {
    let byChannel = eventKeyByObject.get(event);
    if (!byChannel) {
      byChannel = new Map();
      eventKeyByObject.set(event, byChannel);
    }
    const existing = byChannel.get(channel);
    if (existing) return existing;
    const eventId = event.getId();
    let key: string;
    if (channel === 'to-device') {
      if (eventId) key = `to-device\0${event.getSender() ?? ''}\0${eventId}`;
      else {
        toDeviceCounter += 1;
        key = `to-device\0${event.getSender() ?? ''}\0local:${toDeviceCounter}`;
      }
    } else {
      const evRoomId = event.getRoomId() ?? roomId;
      if (!eventId) toDeviceCounter += 1;
      key = `${channel}\0${evRoomId}\0${eventId ?? `local:${toDeviceCounter}`}`;
    }
    byChannel.set(channel, key);
    return key;
  };

  const internalIdentity = (event: MatrixEvent, channel: InternalChannel): string => {
    const eventId = event.getId();
    if (channel === 'to-device' && !eventId) {
      // object identity via WeakMap key already handled; use key as identity
      return keyFor(event, channel);
    }
    if (eventId) return `${channel}\0${event.getRoomId() ?? roomId}\0${eventId}`;
    return keyFor(event, channel);
  };

  const advanceReadUpToMarker = (event: MatrixEvent): boolean => {
    const evId = event.getId();
    const evRoomId = event.getRoomId();
    if (!evId || !evRoomId) return false;
    const room = client.getRoom(evRoomId);
    if (!room) return false;
    const marker = readMarkers[evRoomId];
    if (!marker) {
      readMarkers[evRoomId] = evId;
      return true;
    }
    if (marker === evId) return false;

    const timeline = room.getLiveTimeline().getEvents();
    const events = [...timeline].reverse().slice(0, 100);
    const firstRelevant = events.find(
      (candidate) => candidate.getId() === marker || candidate.getId() === evId
    );
    if (firstRelevant?.getId() === marker) return false;
    if (firstRelevant?.getId() === evId) {
      readMarkers[evRoomId] = evId;
      return true;
    }
    return false;
  };

  const isInvite = (event: MatrixEvent): boolean => {
    const evRoomId = event.getRoomId();
    if (!evRoomId) return false;
    const room = client.getRoom(evRoomId);
    return room?.getMyMembership?.() === 'invite';
  };

  const roomMembership = (event: MatrixEvent): 'invite' | undefined =>
    isInvite(event) ? 'invite' : undefined;

  const canPublish = (epoch: number) =>
    !disposed && hooks.isLifecycleActive() && epoch === hooks.getLifecycleEpoch();

  const resolveTerminal = async (
    event: MatrixEvent,
    epoch: number
  ): Promise<'clear' | 'decrypted' | null> => {
    if (isRedacted(event)) return event.isEncrypted() ? 'decrypted' : 'clear';
    if (!event.isEncrypted()) return 'clear';

    const terminalNow = (): 'clear' | 'decrypted' | null => {
      if (event.isDecryptionFailure()) return null;
      if (event.getClearContent() !== null) return 'decrypted';
      return null;
    };

    const now = terminalNow();
    if (now) return now;

    const crypto = client.getCrypto?.();
    if (!crypto) return null;
    try {
      if (event.isBeingDecrypted?.()) {
        await event.getDecryptionPromise?.();
      } else {
        await client.decryptEventIfNeeded(event);
      }
    } catch {
      return null;
    }
    if (!canPublish(epoch)) return null;
    return terminalNow();
  };

  const enqueueTimelineLike = async (
    event: MatrixEvent,
    channel: 'timeline' | 'state',
    epoch: number,
    opts: { applyMarker: boolean }
  ) => {
    if (!canPublish(epoch)) return;
    const id = internalIdentity(event, channel);
    if (delivered.has(id) || pending.has(id)) return;
    if (inFlight.has(id)) return;

    const eventView = toRoomEventView(event);
    if (!eventView) return;

    if (!accepted.has(id)) {
      if (opts.applyMarker) {
        const unknownRel = relationIsUnknown(client, event);
        const invite = isInvite(event);
        if (!unknownRel && !invite) {
          const advanced = advanceReadUpToMarker(event);
          if (!advanced) return;
        }
      }
      accepted.add(id);
    }

    inFlight.add(id);
    try {
      const status = await resolveTerminal(event, epoch);
      if (!canPublish(epoch)) return;
      if (status === null) return;
      const key = keyFor(event, channel);
      if (delivered.has(key) || pending.has(key)) return;
      const finalView = toRoomEventView(event);
      if (!finalView) return;
      const membership = roomMembership(event);
      const item: CallWidgetFeedItem =
        channel === 'state'
          ? {
              key,
              kind: 'state',
              event: finalView,
              ...(membership ? { membership } : {}),
            }
          : {
              key,
              kind: 'timeline',
              event: finalView,
              encrypted: event.getWireType() === 'm.room.encrypted' || event.isEncrypted(),
              decryption: status,
              ...(membership ? { membership } : {}),
            };
      pending.set(key, item);
      delivered.add(key);
      publish();
    } finally {
      inFlight.delete(id);
    }
  };

  const onTimeline = (
    event: MatrixEvent,
    _room: Room | undefined,
    _toStart: boolean | undefined,
    _removed: boolean,
    data: unknown
  ) => {
    if (disposed) return;
    const live = (data as { liveEvent?: boolean } | undefined)?.liveEvent === true;
    if (!live) return;
    const epoch = hooks.getLifecycleEpoch();
    const channel: 'timeline' | 'state' =
      typeof event.getStateKey() === 'string' ? 'state' : 'timeline';
    enqueueTimelineLike(event, channel, epoch, { applyMarker: channel === 'timeline' }).catch(
      () => undefined
    );
  };

  const enqueueToDevice = async (event: MatrixEvent, epoch: number) => {
    if (!canPublish(epoch)) return;
    const id = internalIdentity(event, 'to-device');
    keyFor(event, 'to-device');
    if (delivered.has(keyFor(event, 'to-device')) || pending.has(keyFor(event, 'to-device')))
      return;
    if (inFlight.has(id)) return;
    accepted.add(id);
    inFlight.add(id);
    try {
      const status = await resolveTerminal(event, epoch);
      if (!canPublish(epoch)) return;
      if (status === null) return;
      const key = keyFor(event, 'to-device');
      if (delivered.has(key) || pending.has(key)) return;
      const item: CallWidgetFeedItem = {
        key,
        kind: 'to-device',
        event: toToDeviceEventView(event),
        encrypted: event.getWireType() === 'm.room.encrypted' || event.isEncrypted(),
        decryption: status,
      };
      pending.set(key, item);
      delivered.add(key);
      publish();
    } finally {
      inFlight.delete(id);
    }
  };

  const onDecrypted = (event: MatrixEvent) => {
    if (disposed) return;
    const epoch = hooks.getLifecycleEpoch();
    // try timeline channel if accepted or potentially relevant; and to-device
    const tlId = internalIdentity(event, 'timeline');
    const stId = internalIdentity(event, 'state');
    if (accepted.has(tlId) || inFlight.has(tlId)) {
      enqueueTimelineLike(event, 'timeline', epoch, { applyMarker: true }).catch(() => undefined);
    }
    if (accepted.has(stId) || inFlight.has(stId)) {
      enqueueTimelineLike(event, 'state', epoch, { applyMarker: false }).catch(() => undefined);
    }
    if (eventKeyByObject.get(event)?.has('to-device')) {
      enqueueToDevice(event, epoch).catch(() => undefined);
    }
  };

  const onState = (event: MatrixEvent) => {
    if (disposed) return;
    const epoch = hooks.getLifecycleEpoch();
    enqueueTimelineLike(event, 'state', epoch, { applyMarker: false }).catch(() => undefined);
  };

  const onToDevice = (event: MatrixEvent) => {
    if (disposed) return;
    const epoch = hooks.getLifecycleEpoch();
    enqueueToDevice(event, epoch).catch(() => undefined);
  };

  client.on(ClientEvent.Event, onTimeline as never);
  client.on(MatrixEventEvent.Decrypted, onDecrypted as never);
  client.on(RoomStateEvent.Events, onState as never);
  client.on(ClientEvent.ToDeviceEvent, onToDevice as never);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try {
      client.off(ClientEvent.Event, onTimeline as never);
      client.off(MatrixEventEvent.Decrypted, onDecrypted as never);
      client.off(RoomStateEvent.Events, onState as never);
      client.off(ClientEvent.ToDeviceEvent, onToDevice as never);
    } catch {
      // ignore
    }
    pending.clear();
    delivered.clear();
    accepted.clear();
    inFlight.clear();
  };

  return {
    roomId,
    widget,
    driver,
    feed: feedStore,
    acknowledgeFeed(keys: readonly string[]) {
      if (disposed) return;
      let changed = false;
      keys.forEach((key) => {
        if (pending.has(key)) {
          pending.delete(key);
          changed = true;
        }
      });
      if (changed) publish();
    },
    dispose,
  };
}
