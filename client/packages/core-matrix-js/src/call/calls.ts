import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk';
import { ClientEvent, RoomEvent, SyncState } from 'matrix-js-sdk';
import { EventType, RelationType } from 'matrix-js-sdk/lib/@types/event';
import {
  MatrixRTCSessionEvent,
  type MatrixRTCSession,
} from 'matrix-js-sdk/lib/matrixrtc/MatrixRTCSession';
import { MatrixRTCSessionManagerEvents } from 'matrix-js-sdk/lib/matrixrtc/MatrixRTCSessionManager';
import {
  CoreError,
  createSnapshotStore,
  getRoomPermissionsAPI,
  type CallView,
  type CallWidgetLaunch,
  type CallWidgetSession,
  type CoreResult,
  type EventId,
  type IncomingCallView,
  type IPowerLevels,
  type RoomId,
  type SnapshotStore,
} from '@harrier/core';
import { normalizeMatrixError } from '../error';
import { MatrixCallWidgetDriverPort } from './CallWidgetDriver';
import { createCallWidgetSession } from './widgetFeed';
import { buildCallWidget } from './widgetUrl';

export type CallsControllerHooks = {
  isLifecycleActive: () => boolean;
  getLifecycleEpoch: () => number;
  buildPowerLevels: (roomId: string) => IPowerLevels;
  buildCreators: (roomId: string) => readonly string[];
};

export type CallsController = {
  readonly calls: {
    readonly active: SnapshotStore<readonly CallView[]>;
    readonly incoming: SnapshotStore<IncomingCallView | null>;
    session(roomId: RoomId): SnapshotStore<CallView | null>;
    openWidget(input: CallWidgetLaunch): CoreResult<CallWidgetSession>;
    decline(roomId: RoomId, refEventId: EventId): Promise<CoreResult<void>>;
    dismissIncoming(refEventId: EventId): Promise<CoreResult<void>>;
  };
  activate(): void;
  deactivate(): void;
  reconcileAll(): void;
};

type TrackedSession = {
  session: MatrixRTCSession;
  onMembershipsChanged: () => void;
};

const RTC_NOTIFICATION_TYPE = 'org.matrix.msc4075.rtc.notification';
const CALL_MEMBER_STATE_TYPE = 'org.matrix.msc3401.call.member';

const isNotificationType = (value: unknown): value is 'ring' | 'notification' =>
  value === 'ring' || value === 'notification';

export function createCallsController(
  client: MatrixClient,
  hooks: CallsControllerHooks
): CallsController {
  const activeStore = createSnapshotStore<readonly CallView[]>([]);
  const incomingStore = createSnapshotStore<IncomingCallView | null>(null);
  const sessionStores = new Map<string, ReturnType<typeof createSnapshotStore<CallView | null>>>();
  const trackedSessions = new Map<string, TrackedSession>();
  const widgetSessions = new Set<CallWidgetSession>();

  let active = false;
  let generation = 0;
  let incomingSequence = 0;
  let lastAcceptedIncomingSequence = 0;
  const processedNotificationIds = new Set<string>();
  const pendingNotificationSequences = new Map<string, number>();

  const buildCallView = (roomId: string, session?: MatrixRTCSession | null): CallView | null => {
    if (!session) return null;
    return {
      roomId,
      participants: session.memberships.map((membership) => ({
        userId: membership.userId,
        ...(membership.deviceId !== undefined ? { deviceId: membership.deviceId } : {}),
        ...(membership.memberId !== undefined ? { memberId: membership.memberId } : {}),
        ...(membership.callIntent ? { callIntent: membership.callIntent } : {}),
      })),
    };
  };

  const rebuildActive = () => {
    const views: CallView[] = [];
    client.getRooms().forEach((room) => {
      const tracked = trackedSessions.get(room.roomId);
      if (!tracked) return;
      const view = buildCallView(room.roomId, tracked.session);
      if (view && view.participants.length > 0) views.push(view);
    });
    activeStore.publish(views);
  };

  const refreshRoomView = (roomId: string) => {
    const store = sessionStores.get(roomId);
    const tracked = trackedSessions.get(roomId);
    if (store) store.publish(tracked ? buildCallView(roomId, tracked.session) : null);
    rebuildActive();
  };

  const untrackSession = (roomId: string) => {
    const tracked = trackedSessions.get(roomId);
    if (!tracked) return;
    try {
      tracked.session.off(MatrixRTCSessionEvent.MembershipsChanged, tracked.onMembershipsChanged);
    } catch {
      // ignore
    }
    trackedSessions.delete(roomId);
  };

  const trackSession = (roomId: string, session: MatrixRTCSession) => {
    const previous = trackedSessions.get(roomId);
    if (previous?.session === session) return;
    if (previous) untrackSession(roomId);
    const onMembershipsChanged = () => {
      if (!active) return;
      refreshRoomView(roomId);
    };
    trackedSessions.set(roomId, { session, onMembershipsChanged });
    session.on(MatrixRTCSessionEvent.MembershipsChanged, onMembershipsChanged);
    const g = generation;
    Promise.resolve(
      (session as unknown as { initialMembershipCalculated?: Promise<unknown> })
        .initialMembershipCalculated
    )
      .then(() => {
        if (!active || g !== generation) return;
        if (trackedSessions.get(roomId)?.session !== session) return;
        refreshRoomView(roomId);
      })
      .catch(() => undefined);
  };

  const reconcileRoom = (roomId: string) => {
    if (!active) return;
    const room = client.getRoom(roomId);
    if (!room) {
      untrackSession(roomId);
      sessionStores.get(roomId)?.publish(null);
      rebuildActive();
      return;
    }
    const manager = client.matrixRTC;
    const session = manager?.getActiveRoomSession?.(room) ?? manager?.getRoomSession?.(room);
    if (session) {
      trackSession(roomId, session);
      sessionStores.get(roomId)?.publish(buildCallView(roomId, session));
    } else {
      untrackSession(roomId);
      sessionStores.get(roomId)?.publish(null);
    }
    rebuildActive();
  };

  const reconcileAll = () => {
    if (!active) return;
    const roomIds = new Set<string>();
    client.getRooms().forEach((room) => {
      roomIds.add(room.roomId);
      reconcileRoom(room.roomId);
    });
    [...trackedSessions.keys()].forEach((roomId) => {
      if (!roomIds.has(roomId)) {
        untrackSession(roomId);
        sessionStores.get(roomId)?.publish(null);
      }
    });
    rebuildActive();
  };

  const clearIncomingIfRoom = (roomId: string) => {
    if (incomingStore.getSnapshot().value?.roomId === roomId) {
      incomingStore.publish(null);
    }
  };

  const isLiveRoomActive = (roomId: string, g: number): boolean => {
    if (!active || g !== generation) return false;
    const room = client.getRoom(roomId);
    if (!room) return false;
    const membership = room.getMyMembership?.();
    return membership !== 'leave' && membership !== 'ban';
  };

  const handleIncomingTimelineEvent = async (
    event: MatrixEvent,
    room: Room | undefined,
    data: { liveEvent?: boolean }
  ) => {
    if (!active) return;
    const g = generation;
    if (!room) return;
    if (room.isCallRoom?.()) return;
    if (data.liveEvent !== true) return;

    const relation = event.getRelation?.() as { rel_type?: string; event_id?: string } | undefined;
    if (relation?.rel_type !== RelationType.Reference) return;

    const sender = event.getSender?.();
    const selfUserId = client.getSafeUserId?.() ?? '';
    if (!sender || sender === selfUserId) return;

    const notificationEventId = event.getId?.();
    if (notificationEventId && processedNotificationIds.has(notificationEventId)) return;
    const seq = notificationEventId
      ? pendingNotificationSequences.get(notificationEventId)
      : undefined;

    // decryption
    let clearType = event.getType?.();
    let clearContent = event.getContent?.() as Record<string, unknown> | undefined;
    if (event.isEncrypted?.()) {
      const crypto = client.getCrypto?.();
      if (!crypto) return;
      try {
        if (event.getClearContent?.()) {
          clearType = event.getType?.();
          clearContent = event.getClearContent?.() as Record<string, unknown> | undefined;
        } else if (event.isBeingDecrypted?.()) {
          await event.getDecryptionPromise?.();
        } else {
          await event.attemptDecryption(crypto as never);
        }
      } catch {
        return;
      }
      if (!active || g !== generation) return;
      if (event.isDecryptionFailure?.()) return;
      clearType = event.getType?.();
      clearContent = event.getClearContent?.() as Record<string, unknown> | undefined;
    }

    if (!active || g !== generation) return;
    if (!isLiveRoomActive(room.roomId, g)) return;
    if (seq !== undefined && seq < lastAcceptedIncomingSequence) return;
    if (clearType !== RTC_NOTIFICATION_TYPE) return;
    if (!clearContent || typeof clearContent !== 'object') return;

    const refEventId = relation.event_id;
    if (typeof refEventId !== 'string' || refEventId.length === 0) return;
    if (!room.findEventById?.(refEventId)) return;

    const notificationType = clearContent.notification_type;
    if (!isNotificationType(notificationType)) return;
    const senderTsRaw = clearContent.sender_ts;
    const lifetimeRaw = clearContent.lifetime;
    if (typeof senderTsRaw !== 'number' || !Number.isFinite(senderTsRaw)) return;
    if (typeof lifetimeRaw !== 'number' || !Number.isFinite(lifetimeRaw)) return;

    // mention check
    const mentions = clearContent['m.mentions'] as
      | { room?: boolean; user_ids?: unknown }
      | undefined;
    const mentionsRoom = mentions?.room === true;
    const mentionsUsers = Array.isArray(mentions?.user_ids)
      ? (mentions!.user_ids as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];
    const mentionedSelf = mentionsRoom || mentionsUsers.includes(selfUserId);
    if (!mentionedSelf) return;

    const eventTs = event.getTs?.() ?? senderTsRaw;
    const senderTs = senderTsRaw - eventTs > 20_000 ? eventTs : senderTsRaw;
    const lifetime = Math.min(lifetimeRaw, 120_000);
    if (Date.now() >= senderTs + lifetime) return;

    // permission check - current user must be able to send org.matrix.msc3401.call.member
    const powerLevels = hooks.buildPowerLevels(room.roomId);
    const creators = hooks.buildCreators(room.roomId);
    const permissions = getRoomPermissionsAPI(creators, powerLevels);
    const allowed = permissions.stateEvent(CALL_MEMBER_STATE_TYPE, selfUserId);
    if (!allowed) return;

    if (!active || g !== generation) return;
    if (!isLiveRoomActive(room.roomId, g)) return;
    if (notificationEventId && processedNotificationIds.has(notificationEventId)) return;

    if (seq !== undefined && seq < lastAcceptedIncomingSequence) return;
    if (notificationEventId) pendingNotificationSequences.delete(notificationEventId);

    const intentRaw = clearContent['m.call.intent'];
    const view: IncomingCallView = {
      roomId: room.roomId as RoomId,
      sender: sender as string,
      senderTs,
      lifetime,
      ...(typeof intentRaw === 'string' ? { intent: intentRaw } : {}),
      notificationType,
      refEventId: refEventId as EventId,
    };

    if (notificationEventId) processedNotificationIds.add(notificationEventId);
    if (seq !== undefined)
      lastAcceptedIncomingSequence = Math.max(lastAcceptedIncomingSequence, seq);
    incomingStore.publish(view);
  };

  const onTimelineEvent = (
    event: MatrixEvent,
    room: Room | undefined,
    _toStartOfTimeline: boolean | undefined,
    _removed: boolean,
    data: unknown
  ) => {
    if (!active) return;
    const liveData = (data ?? {}) as { liveEvent?: boolean };
    const eventId = event.getId?.();
    if (eventId) {
      incomingSequence += 1;
      pendingNotificationSequences.set(eventId, incomingSequence);
    }
    handleIncomingTimelineEvent(event, room, liveData).catch(() => undefined);
  };

  const onSessionStarted = (roomId: string, session: MatrixRTCSession) => {
    if (!active) return;
    trackSession(roomId, session);
    refreshRoomView(roomId);
  };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars, no-unused-vars
  const onSessionEnded = (roomId: string, _session: MatrixRTCSession) => {
    if (!active) return;
    reconcileRoom(roomId);
  };

  const onRoom = (room: Room) => {
    if (!active) return;
    const membership = room.getMyMembership?.();
    if (membership === 'leave' || membership === 'ban') {
      clearIncomingIfRoom(room.roomId);
    }
    reconcileRoom(room.roomId);
  };

  const onDeleteRoom = (roomId: string) => {
    if (!active) return;
    untrackSession(roomId);
    sessionStores.get(roomId)?.publish(null);
    clearIncomingIfRoom(roomId);
    rebuildActive();
  };

  const onMyMembership = (room: Room) => {
    if (!active) return;
    const membership = room.getMyMembership?.();
    if (membership === 'leave' || membership === 'ban') {
      clearIncomingIfRoom(room.roomId);
    }
    reconcileRoom(room.roomId);
  };

  const onSync = (state: SyncState) => {
    if (!active) return;
    if (state === SyncState.Prepared || state === SyncState.Syncing) {
      queueMicrotask(() => {
        if (!active) return;
        reconcileAll();
      });
    }
  };

  const attachListeners = () => {
    if (client.matrixRTC) {
      client.matrixRTC.on(MatrixRTCSessionManagerEvents.SessionStarted, onSessionStarted);
      client.matrixRTC.on(MatrixRTCSessionManagerEvents.SessionEnded, onSessionEnded);
    }
    client.on(ClientEvent.Room, onRoom);
    client.on(ClientEvent.DeleteRoom, onDeleteRoom);
    client.on(RoomEvent.MyMembership, onMyMembership);
    client.on(ClientEvent.Sync, onSync);
    client.on(RoomEvent.Timeline, onTimelineEvent);
  };

  const detachListeners = () => {
    if (client.matrixRTC) {
      try {
        client.matrixRTC.off(MatrixRTCSessionManagerEvents.SessionStarted, onSessionStarted);
        client.matrixRTC.off(MatrixRTCSessionManagerEvents.SessionEnded, onSessionEnded);
      } catch {
        // ignore
      }
    }
    try {
      client.off(ClientEvent.Room, onRoom);
      client.off(ClientEvent.DeleteRoom, onDeleteRoom);
      client.off(RoomEvent.MyMembership, onMyMembership);
      client.off(ClientEvent.Sync, onSync);
      client.off(RoomEvent.Timeline, onTimelineEvent);
    } catch {
      // ignore
    }
  };

  const deactivate = () => {
    generation += 1;
    active = false;
    [...widgetSessions].forEach((session) => {
      try {
        session.dispose();
      } catch {
        // ignore
      }
    });
    widgetSessions.clear();
    detachListeners();
    [...trackedSessions.keys()].forEach((roomId) => untrackSession(roomId));
    trackedSessions.clear();
    activeStore.publish([]);
    incomingStore.publish(null);
    processedNotificationIds.clear();
    pendingNotificationSequences.clear();
    lastAcceptedIncomingSequence = 0;
    [...sessionStores.values()].forEach((store) => store.publish(null));
  };

  const activate = () => {
    if (active) return;
    active = true;
    attachListeners();
    queueMicrotask(() => {
      if (!active) return;
      reconcileAll();
    });
  };

  const callsModule: CallsController['calls'] = {
    active: activeStore,
    incoming: incomingStore,
    session(roomId: RoomId) {
      const existing = sessionStores.get(roomId);
      if (existing) return existing;
      const store = createSnapshotStore<CallView | null>(null);
      sessionStores.set(roomId, store);
      if (!active || !hooks.isLifecycleActive()) return store;
      const room = client.getRoom(roomId);
      if (!room) return store;
      const manager = client.matrixRTC;
      const session = manager?.getActiveRoomSession?.(room) ?? manager?.getRoomSession?.(room);
      if (session) {
        trackSession(roomId, session);
        store.publish(buildCallView(roomId, session));
      }
      return store;
    },
    openWidget(input: CallWidgetLaunch): CoreResult<CallWidgetSession> {
      if (!active || !hooks.isLifecycleActive()) {
        return {
          ok: false,
          error: new CoreError('invalid-request', 'Calls are not active'),
        };
      }
      const widgetResult = buildCallWidget(client, input);
      if (!widgetResult.ok) return widgetResult;

      let session: CallWidgetSession | undefined;
      try {
        const driver = new MatrixCallWidgetDriverPort(client, input.roomId);
        session = createCallWidgetSession(client, input.roomId, widgetResult.value, driver, {
          isLifecycleActive: hooks.isLifecycleActive,
          getLifecycleEpoch: hooks.getLifecycleEpoch,
        });
        const baseDispose = session.dispose.bind(session);
        session = {
          ...session,
          dispose: () => {
            widgetSessions.delete(session!);
            baseDispose();
          },
        };
        widgetSessions.add(session);
        return { ok: true, value: session };
      } catch (cause) {
        try {
          session?.dispose();
        } catch {
          // ignore
        }
        return { ok: false, error: normalizeMatrixError(cause) };
      }
    },
    async decline(roomId: RoomId, refEventId: EventId): Promise<CoreResult<void>> {
      try {
        await client.sendEvent(roomId, EventType.RTCDecline, {
          'm.relates_to': {
            rel_type: RelationType.Reference,
            event_id: refEventId,
          },
        });
        return { ok: true, value: undefined };
      } catch (error) {
        return { ok: false, error: normalizeMatrixError(error) };
      }
    },
    async dismissIncoming(refEventId: EventId): Promise<CoreResult<void>> {
      const current = incomingStore.getSnapshot().value;
      if (current?.refEventId === refEventId) {
        incomingStore.publish(null);
      }
      return { ok: true, value: undefined };
    },
  };

  return {
    calls: callsModule,
    activate,
    deactivate,
    reconcileAll,
  };
}
