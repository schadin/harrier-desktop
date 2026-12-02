import {
  createSnapshotStore,
  type AuthMetadataView,
  type BackupProgressView,
  type BackupStatusView,
  type CallView,
  type CapabilitiesView,
  type CoreCapabilities,
  type DeviceTrust,
  type DeviceView,
  type HarrierCore,
  type IncomingCallView,
  type IPowerLevels,
  type JsonObject,
  type MediaConfigView,
  type MemberView,
  type NotificationPreferencesView,
  type PresenceView,
  type RoomAccountDataEntry,
  type RoomId,
  type RoomStateEntry,
  type RoomSummaryView,
  type RoomView,
  type SendStatusView,
  type SessionView,
  type SyncView,
  type TimelineItem,
  type TimelineView,
  type UnreadMapEntry,
  type UploadView,
  type UserProfileView,
  type VerificationRequestView,
} from '@harrier/core';
import { invokeCore, noop, unsupportedResult, unsupportedTask } from './result';
import { createRemoteSnapshotStore } from './snapshot';
import type { CoreTransport } from './transport';

/**
 * Rust capabilities extend the JS contract with `readOnly`.
 *
 * The JS engine reports `readOnly: false`, the Rust engine reports `true`.
 */
export type TauriCoreCapabilities = CoreCapabilities & {
  readonly readOnly: boolean;
};

export type TauriCore = Omit<HarrierCore, 'capabilities'> & {
  readonly capabilities: TauriCoreCapabilities;
};

const capabilities: TauriCoreCapabilities = {
  readOnly: true,
  calls: false,
  threads: false,
  crypto: false,
};

const keyOf = (...parts: ReadonlyArray<string | undefined>): string =>
  parts.map((part) => part ?? '').join('\u0000');

function memoize<K, V>(create: (key: K) => V): (key: K) => V {
  const cache = new Map<K, V>();
  return (key: K) => {
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const created = create(key);
    cache.set(key, created);
    return created;
  };
}

/**
 * Builds the full read-only `HarrierCore` over IPC.
 *
 * Sync, room list, room details and timelines come from Channels; they stay
 * lazy and open no IPC traffic until the UI mounts a store. Every operation
 * outside the read-only profile answers `unsupported` without a command.
 */
export function createTauriCore(transport: CoreTransport): TauriCore {
  const sync = createRemoteSnapshotStore<SyncView>(transport, 'core:sync', {}, { phase: 'idle' });
  // Phase 1 has one rooms channel. `all` and `list` share it, so the UI never
  // opens two identical IPC subscriptions.
  const allRooms = createRemoteSnapshotStore<readonly RoomSummaryView[]>(
    transport,
    'core:rooms',
    {},
    []
  );
  const roomStores = memoize((roomId: RoomId) =>
    createRemoteSnapshotStore<RoomView | null>(transport, 'core:room', { roomId }, null)
  );
  const timelineStores = memoize((roomId: RoomId) =>
    createRemoteSnapshotStore<TimelineView>(
      transport,
      'core:timeline',
      { roomId },
      { roomId, items: [], hasBackwardHistory: false }
    )
  );

  const accountDataStores = memoize(() => createSnapshotStore<JsonObject | null>(null));
  const memberStores = memoize(() => createSnapshotStore<readonly MemberView[]>([]));
  const powerLevelStores = memoize(() => createSnapshotStore<IPowerLevels>({}));
  const creatorStores = memoize(() => createSnapshotStore<readonly string[]>([]));
  const roomAccountDataStores = memoize(() =>
    createSnapshotStore<readonly RoomAccountDataEntry[]>([])
  );
  const parentStores = memoize(() => createSnapshotStore<readonly RoomId[]>([]));
  const stateStores = memoize(() => createSnapshotStore<JsonObject | null>(null));
  const stateEntryStores = memoize(() => createSnapshotStore<RoomStateEntry | null>(null));
  const stateListStores = memoize(() => createSnapshotStore<readonly RoomStateEntry[]>([]));

  const profileStores = memoize((userId: string) =>
    createSnapshotStore<UserProfileView>({ userId })
  );
  const presenceStores = memoize(() => createSnapshotStore<PresenceView | null>(null));
  const typingStores = memoize(() => createSnapshotStore<readonly string[]>([]));

  const verificationStores = memoize(() =>
    createSnapshotStore<VerificationRequestView | null>(null)
  );
  const trustStores = memoize(() => createSnapshotStore<DeviceTrust>('unknown'));
  const unverifiedCountStores = memoize(() => createSnapshotStore<number | undefined>(undefined));
  const sendStatusStores = memoize(() => createSnapshotStore<SendStatusView | null>(null));
  const uploadStatusStores = memoize(() => createSnapshotStore<UploadView | null>(null));
  const callSessionStores = memoize(() => createSnapshotStore<CallView | null>(null));
  const eventStores = memoize(() =>
    createSnapshotStore<TimelineItem | null | undefined>(undefined)
  );

  const auth: HarrierCore['auth'] = {
    session: createSnapshotStore<SessionView | null>(null),
    accessToken: () => null,
    fallbackAuthUrl: () => null,
    sync,
    capabilities: createSnapshotStore<CapabilitiesView>({}),
    authMetadata: createSnapshotStore<AuthMetadataView | null>(null),
    accountDataTypes: createSnapshotStore<readonly string[]>([]),
    accountData(type) {
      return accountDataStores(type);
    },
    onAccountData: () => noop,
    setAccountData() {
      return unsupportedTask('auth.setAccountData');
    },
    refreshCapabilities() {
      return unsupportedTask('auth.refreshCapabilities');
    },
    refreshAuthMetadata() {
      return unsupportedTask('auth.refreshAuthMetadata');
    },
    threePids() {
      return unsupportedTask('auth.threePids');
    },
    start() {
      return invokeCore(transport, 'core_start');
    },
    retrySync() {
      return invokeCore(transport, 'core_retry_sync');
    },
    onLoggedOut: () => noop,
    async stop() {
      await transport.invoke<void>('core_stop').catch(noop);
    },
    logout() {
      return invokeCore(transport, 'core_logout');
    },
    clearCache() {
      return unsupportedTask('auth.clearCache');
    },
  };

  const rooms: HarrierCore['rooms'] = {
    all: allRooms,
    list: allRooms,
    unreads: createSnapshotStore<readonly UnreadMapEntry[]>([]),
    room(roomId) {
      return roomStores(roomId);
    },
    members(roomId) {
      return memberStores(roomId);
    },
    powerLevels(roomId) {
      return powerLevelStores(roomId);
    },
    creators(roomId) {
      return creatorStores(roomId);
    },
    viaServers: () => [],
    mutualRooms() {
      return unsupportedTask('rooms.mutualRooms');
    },
    resolveAlias() {
      return unsupportedTask('rooms.resolveAlias');
    },
    aliases() {
      return unsupportedTask('rooms.aliases');
    },
    createAlias() {
      return unsupportedTask('rooms.createAlias');
    },
    deleteAlias() {
      return unsupportedTask('rooms.deleteAlias');
    },
    directoryVisibility() {
      return unsupportedTask('rooms.directoryVisibility');
    },
    setDirectoryVisibility() {
      return unsupportedTask('rooms.setDirectoryVisibility');
    },
    searchMessages() {
      return unsupportedTask('rooms.searchMessages');
    },
    accountData(roomId) {
      return roomAccountDataStores(roomId);
    },
    setAccountData() {
      return unsupportedTask('rooms.setAccountData');
    },
    parents(roomId) {
      return parentStores(roomId);
    },
    join() {
      return unsupportedTask('rooms.join');
    },
    leave() {
      return unsupportedTask('rooms.leave');
    },
    invite() {
      return unsupportedTask('rooms.invite');
    },
    kick() {
      return unsupportedTask('rooms.kick');
    },
    ban() {
      return unsupportedTask('rooms.ban');
    },
    unban() {
      return unsupportedTask('rooms.unban');
    },
    setPowerLevel() {
      return unsupportedTask('rooms.setPowerLevel');
    },
    reportEvent() {
      return unsupportedTask('rooms.reportEvent');
    },
    reportRoom() {
      return unsupportedTask('rooms.reportRoom');
    },
    createRoom() {
      return unsupportedTask('rooms.createRoom');
    },
    createDm() {
      return unsupportedTask('rooms.createDm');
    },
    upgrade() {
      return unsupportedTask('rooms.upgrade');
    },
    searchDirectory() {
      return unsupportedTask('rooms.searchDirectory');
    },
    hierarchy() {
      return unsupportedTask('rooms.hierarchy');
    },
    summary() {
      return unsupportedTask('rooms.summary');
    },
    thirdPartyProtocols() {
      return unsupportedTask('rooms.thirdPartyProtocols');
    },
    state(roomId, eventType, stateKey) {
      return stateStores(keyOf(roomId, eventType, stateKey));
    },
    stateEntry(roomId, eventType, stateKey) {
      return stateEntryStores(keyOf(roomId, eventType, stateKey));
    },
    stateList(roomId, eventType) {
      return stateListStores(keyOf(roomId, eventType));
    },
    stateEntries(roomId) {
      return stateListStores(keyOf(roomId));
    },
    onState: () => noop,
    sendState() {
      return unsupportedTask('rooms.sendState');
    },
    getState() {
      return unsupportedTask('rooms.getState');
    },
    children() {
      return unsupportedTask('rooms.children');
    },
  };

  const timeline: HarrierCore['timeline'] = {
    timeline(roomId) {
      return timelineStores(roomId);
    },
    liveTimeline(roomId) {
      return timelineStores(roomId);
    },
    markRead() {
      return unsupportedTask('timeline.markRead');
    },
    async paginateBackward(roomId, limit) {
      await timelineStores(roomId).whenReady();
      return invokeCore(transport, 'core_paginate_backward', { roomId, limit });
    },
    paginateForward() {
      return unsupportedTask('timeline.paginateForward');
    },
    focusEvent() {
      return unsupportedTask('timeline.focusEvent');
    },
    clearFocus: noop,
    event() {
      return unsupportedTask('timeline.event');
    },
    source() {
      return unsupportedTask('timeline.source');
    },
    observeEvent(roomId, eventId) {
      return eventStores(keyOf(roomId, eventId));
    },
    eventsRange() {
      return unsupportedTask('timeline.eventsRange');
    },
  };

  const presence: HarrierCore['presence'] = {
    knownUsers: createSnapshotStore<readonly UserProfileView[]>([]),
    presence(userId) {
      return presenceStores(userId);
    },
    profile(userId) {
      return profileStores(userId);
    },
    refreshProfile() {
      return unsupportedTask('presence.refreshProfile');
    },
    setOwnProfile() {
      return unsupportedTask('presence.setOwnProfile');
    },
    typing(roomId) {
      return typingStores(roomId);
    },
    setTyping() {
      return unsupportedTask('presence.setTyping');
    },
    getOwnPresence() {
      return unsupportedTask('presence.getOwnPresence');
    },
    setLocalOwnStatus: noop,
    setOwnPresence() {
      return unsupportedTask('presence.setOwnPresence');
    },
  };

  const crypto: HarrierCore['crypto'] = {
    devices: createSnapshotStore<readonly DeviceView[] | null>(null),
    verification: {
      incoming: createSnapshotStore<VerificationRequestView | null>(null),
      request() {
        return unsupportedTask('crypto.verification.request');
      },
      view(id) {
        return verificationStores(id);
      },
      accept() {
        return unsupportedTask('crypto.verification.accept');
      },
      cancel() {
        return unsupportedTask('crypto.verification.cancel');
      },
      startSas() {
        return unsupportedTask('crypto.verification.startSas');
      },
      confirmSas() {
        return unsupportedTask('crypto.verification.confirmSas');
      },
      mismatchSas() {
        return unsupportedTask('crypto.verification.mismatchSas');
      },
    },
    backup: {
      status: createSnapshotStore<BackupStatusView>({
        enabled: false,
        infoAbsent: true,
        sessionsRemaining: 0,
      }),
      progress: createSnapshotStore<BackupProgressView>({ status: 'idle' }),
      refreshStatus() {
        return unsupportedTask('crypto.backup.refreshStatus');
      },
      reset() {
        return unsupportedTask('crypto.backup.reset');
      },
      restore() {
        return unsupportedTask('crypto.backup.restore');
      },
      prepareAndRestore() {
        return unsupportedTask('crypto.backup.prepareAndRestore');
      },
      onDecryptionKeyCached: () => noop,
      decodeRecoveryKey() {
        return unsupportedTask('crypto.backup.decodeRecoveryKey');
      },
      unlockSecretStorage() {
        return unsupportedTask('crypto.backup.unlockSecretStorage');
      },
      requestKey() {
        return unsupportedTask('crypto.backup.requestKey');
      },
      retryDecryption() {
        return unsupportedTask('crypto.backup.retryDecryption');
      },
    },
    setupVerification() {
      return unsupportedTask('crypto.setupVerification');
    },
    submitSetupAuth() {
      return unsupportedTask('crypto.submitSetupAuth');
    },
    cancelSetup() {
      return unsupportedTask('crypto.cancelSetup');
    },
    exportRoomKeys() {
      return unsupportedTask('crypto.exportRoomKeys');
    },
    importRoomKeys() {
      return unsupportedTask('crypto.importRoomKeys');
    },
    refreshDevices() {
      return unsupportedTask('crypto.refreshDevices');
    },
    trust(userId, deviceId) {
      return trustStores(keyOf(userId, deviceId));
    },
    unverifiedCount(userId, deviceIds) {
      return unverifiedCountStores(keyOf(userId, ...deviceIds));
    },
    renameDevice() {
      return unsupportedTask('crypto.renameDevice');
    },
    deleteDevices() {
      return unsupportedTask('crypto.deleteDevices');
    },
  };

  const notifications: HarrierCore['notifications'] = {
    preferences: createSnapshotStore<NotificationPreferencesView>({
      mute: [],
      specialMessages: [],
      allMessages: [],
    }),
    pushRules: createSnapshotStore<JsonObject>({}),
    setPushRuleActions() {
      return unsupportedTask('notifications.setPushRuleActions');
    },
    addPushRule() {
      return unsupportedTask('notifications.addPushRule');
    },
    deletePushRule() {
      return unsupportedTask('notifications.deletePushRule');
    },
    setPusher() {
      return unsupportedTask('notifications.setPusher');
    },
    emailNotifications() {
      return unsupportedTask('notifications.emailNotifications');
    },
    setRoomMode() {
      return unsupportedTask('notifications.setRoomMode');
    },
    refreshPreferences() {
      return unsupportedTask('notifications.refreshPreferences');
    },
    list() {
      return unsupportedTask('notifications.list');
    },
  };

  const media: HarrierCore['media'] = {
    config: createSnapshotStore<MediaConfigView>({}),
    authenticated: createSnapshotStore(false),
    url: () => null,
    resolve() {
      return unsupportedTask('media.resolve');
    },
    thumbnail() {
      return unsupportedTask('media.thumbnail');
    },
    download() {
      return unsupportedTask('media.download');
    },
    getUrlPreview() {
      return unsupportedTask('media.getUrlPreview');
    },
    refreshConfig() {
      return unsupportedTask('media.refreshConfig');
    },
  };

  const calls: NonNullable<HarrierCore['calls']> = {
    active: createSnapshotStore<readonly CallView[]>([]),
    incoming: createSnapshotStore<IncomingCallView | null>(null),
    session(roomId) {
      return callSessionStores(roomId);
    },
    openWidget() {
      return unsupportedResult('calls.openWidget');
    },
    decline() {
      return unsupportedTask('calls.decline');
    },
    dismissIncoming() {
      return unsupportedTask('calls.dismissIncoming');
    },
  };

  const send: HarrierCore['send'] = {
    sendMessage() {
      return unsupportedTask('send.sendMessage');
    },
    sendEvent() {
      return unsupportedTask('send.sendEvent');
    },
    edit() {
      return unsupportedTask('send.edit');
    },
    reaction() {
      return unsupportedTask('send.reaction');
    },
    redact() {
      return unsupportedTask('send.redact');
    },
    redactConfirmed() {
      return unsupportedTask('send.redactConfirmed');
    },
    cancel() {
      return unsupportedTask('send.cancel');
    },
    resend() {
      return unsupportedTask('send.resend');
    },
    status(localId) {
      return sendStatusStores(localId);
    },
  };

  const uploads: HarrierCore['uploads'] = {
    start() {
      return unsupportedResult('uploads.start');
    },
    cancel() {
      return unsupportedTask('uploads.cancel');
    },
    status(localId) {
      return uploadStatusStores(localId);
    },
  };

  return {
    capabilities,
    auth,
    rooms,
    timeline,
    presence,
    crypto,
    notifications,
    media,
    calls,
    send,
    uploads,
  };
}
