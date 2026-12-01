/* eslint-disable max-classes-per-file */
import {
  ClientEvent,
  createClient,
  EventStatus,
  EventTimeline,
  type IEvent,
  MatrixClient,
  MatrixError,
  MatrixScheduler,
  type RoomState,
  MatrixEvent,
  ReceiptType,
  Room,
  NotificationCountType,
  RoomEvent,
  RoomMemberEvent,
  RoomStateEvent,
  User,
  MatrixEventEvent,
} from 'matrix-js-sdk';
import {
  ImportRoomKeyStage,
  VerificationPhase,
  VerificationRequestEvent,
  VerifierEvent,
  type BootstrapCrossSigningOpts,
  type CreateSecretStorageOpts,
  type CryptoApi,
  type CryptoCallbacks,
  type GeneratedSecretStorageKey,
  type VerificationRequest,
  DecryptionFailureCode,
} from 'matrix-js-sdk/lib/crypto-api';
import {
  MatrixRTCSessionEvent,
  type MatrixRTCSession,
} from 'matrix-js-sdk/lib/matrixrtc/MatrixRTCSession';
import { MatrixRTCSessionManagerEvents } from 'matrix-js-sdk/lib/matrixrtc/MatrixRTCSessionManager';
import {
  DecryptionError,
  type EventDecryptionResult,
} from 'matrix-js-sdk/lib/common-crypto/CryptoBackend';
import type {
  DecryptionFailureCode as CoreDecryptionFailureCode,
  UIAChallengeView,
} from '@harrier/core';
import type { AuthDict } from 'matrix-js-sdk/lib/interactive-auth';
import {
  associateMatrixJsClientSecretStorage,
  createMemorySecretStorageKeyStore,
  createSecretStorageCryptoCallbackBinding,
  type SecretStorageKeyStore,
} from '../secretStorageKeys';

export const TEST_USER_ID = '@tester:example.org';
export const TEST_RECOVERY_KEY = 'recovery-key-secret-sentinel';
export const TEST_PRIVATE_KEY_TEXT = 'raw-private-key-secret-sentinel';
const DIRECT_PARTNER_ID = '@alice:example.org';
const DEFAULT_ROOM_SUMMARY_RESPONSE = {
  room_id: '!federated:remote.example',
  name: 'Federated Room',
  avatar_url: 'mxc://remote.example/avatar',
  topic: 'Federated topic',
  num_joined_members: 17,
  room_type: 'm.space',
  membership: 'leave',
  'im.nheko.summary.room_version': '12',
  'im.nheko.summary.encryption': 'm.megolm.v1.aes-sha2',
};

export type SyncFixtureReaction = {
  readonly eventId: string;
  readonly target: string;
  readonly sender: string;
  readonly key: string;
  readonly shortcode?: string;
  readonly redacted?: boolean;
  readonly redactionReason?: string;
  readonly redactionEventId?: string;
};

export type SyncFixtureRedaction = {
  readonly eventId: string;
  readonly reason?: string;
  readonly redactionEventId?: string;
};

export type SyncFixtureMessage = {
  readonly eventId: string;
  readonly sender: string;
  readonly body: string;
  readonly msgtype?: string;
  readonly formattedBody?: string;
  readonly url?: string;
  readonly filename?: string;
  readonly info?: Record<string, unknown>;
  readonly replaces?: string;
  readonly replyTo?: string;
  readonly redacted?: boolean;
  readonly status?: 'sending' | 'sent' | 'failed';
  readonly encrypted?: boolean;
  readonly failure?: 'missing-keys' | 'unknown-device' | 'unknown';
  readonly failureCode?: CoreDecryptionFailureCode;
  readonly decryptedContent?: Record<string, unknown>;
  readonly decryptedType?: string;
  readonly eventType?: string;
  readonly content?: Record<string, unknown>;
  readonly unsigned?: Record<string, unknown>;
  readonly redactionReason?: string;
  readonly redactionEventId?: string;
  readonly threadRoot?: string;
  readonly timestamp?: number;
  readonly stateKey?: string;
};

export type SyncFixtureRoom = {
  readonly roomId: string;
  readonly membership: 'join' | 'invite' | 'leave';
  readonly name?: string;
  readonly direct?: boolean;
  readonly space?: boolean;
  readonly roomType?: string;
  readonly children?: readonly string[];
  readonly messages?: readonly SyncFixtureMessage[];
  readonly eventOrder?: readonly string[];
  readonly reactions?: readonly SyncFixtureReaction[];
  readonly redactions?: readonly SyncFixtureRedaction[];
  readonly receipts?: readonly { readonly eventId: string; readonly userId: string }[];
  readonly backwardToken?: string;
  readonly history?: {
    readonly messages: readonly SyncFixtureMessage[];
    readonly nextToken?: string;
  };
  readonly range?: {
    readonly timestamp: number;
    readonly eventId: string;
    readonly startToken?: string;
    readonly pages: readonly {
      readonly from?: string;
      readonly messages: readonly SyncFixtureMessage[];
      readonly nextToken?: string;
    }[];
  };
  readonly typing?: readonly string[];
  readonly unread?: { readonly total: number; readonly highlight: number };
  readonly notificationMode?: 'all' | 'mentions' | 'mute';
  readonly topic?: string;
  readonly encrypted?: boolean;
  readonly powerLevels?: Record<string, unknown>;
  readonly roomVersion?: string;
  readonly additionalCreators?: readonly string[];
  readonly accountData?: Record<string, Record<string, unknown>>;
  readonly stateEvents?: readonly {
    readonly type: string;
    readonly stateKey: string;
    readonly content: Record<string, unknown>;
  }[];
  readonly sendFails?: boolean;
  readonly timelineStateEvents?: readonly {
    readonly eventId: string;
    readonly sender: string;
    readonly type: string;
    readonly stateKey: string;
    readonly content: Record<string, unknown>;
    readonly prevContent?: Record<string, unknown>;
    readonly timestamp?: number;
  }[];
  readonly members?: readonly {
    readonly userId: string;
    readonly displayName: string;
    readonly membership?: 'join' | 'invite' | 'leave';
    readonly avatarUrl?: string;
  }[];
  readonly callMemberships?: readonly {
    readonly userId: string;
    readonly deviceId?: string;
    readonly memberId?: string;
    readonly callIntent?: string;
  }[];
};

export type SyncFixturePresence = {
  readonly userId: string;
  readonly status: 'online' | 'offline' | 'unavailable';
  readonly displayName?: string;
  readonly avatarUrl?: string;
  readonly statusMessage?: string;
  readonly active?: boolean;
  readonly lastActiveTs?: number;
};

export type SyncFixtureNotification = {
  readonly roomId: string;
  readonly event?: {
    readonly eventId?: string;
    readonly sender?: string;
    readonly type?: string;
    readonly content?: Record<string, unknown>;
    readonly unsigned?: Record<string, unknown>;
    readonly timestamp?: number;
  };
  readonly timestamp?: number;
  readonly read?: boolean;
};

export type SyncFixture = {
  readonly rooms: readonly SyncFixtureRoom[];
  readonly notifications?: readonly SyncFixtureNotification[];
  readonly presence?: readonly SyncFixturePresence[];
  readonly devices?: readonly {
    readonly deviceId: string;
    readonly displayName?: string;
    readonly lastSeenIp?: string;
    readonly lastSeenTs?: number;
  }[];
  readonly threepids?: unknown;
};

export type SyncOperationFailure = {
  readonly httpStatus: number;
  readonly errcode?: string;
  readonly error?: string;
  readonly retryAfterMs?: number;
  readonly data?: Record<string, unknown>;
};

export type FakeTransportCall = {
  readonly method: string;
  readonly path: string;
  readonly query?: Readonly<Record<string, unknown>>;
  readonly body?: unknown;
};

export type FakeUIARequest = {
  readonly request: (auth: AuthDict | null) => Promise<void>;
  readonly auth: AuthDict | null;
};

export type SyncDriverOptions = {
  readonly crypto?: boolean;
  readonly secretStorageKeys?: SecretStorageKeyStore;
};

export type SyncDriver = {
  readonly client: MatrixClient;
  readonly cryptoCalls: readonly string[];
  readonly operationLog: readonly string[];
  readonly importedKeysJson: string | undefined;
  readonly secretStorageKeys: SecretStorageKeyStore;
  readonly recoveryKeyInputs: readonly (string | undefined)[];
  readonly uiaRequests: readonly FakeUIARequest[];
  readonly uiaRequestCount: number;
  readonly pendingUIARequests: number;
  applyFixture(fixture: SyncFixture): Promise<void>;
  failNextOperation(operation: string, failure: SyncOperationFailure): void;
  clearOperationFailures(): void;
  recordOperation(operation: string): void;
  queueUIAChallenges(challenges: readonly UIAChallengeView[]): void;
  omitNextRecoveryKeyEncoding(): void;
  deferNextUIARequest(): void;
  releaseDeferredUIARequest(): void;
  setRoomSummaryResponse(roomIdOrAlias: string, response: unknown): void;
  setThirdPartyProtocolsResponse(response: unknown): void;
  setExportedRoomKeysJson(keysJson: string): void;
  setKeyBackupInfo(info: Record<string, unknown> | null): void;
  setActiveSessionBackupVersion(version: string | undefined): void;
  setKeyBackupTrust(trust: { trusted: boolean; matchesDecryptionKey: boolean }): void;
  queueDecryption(
    eventId: string,
    clear?: { readonly type: string; readonly content: Record<string, unknown> },
    failureCode?: CoreDecryptionFailureCode
  ): void;
  decryptEvent(eventId: string): Promise<boolean>;
  getCalls(): readonly FakeTransportCall[];
  emitRTCNotification(input: {
    readonly roomId: string;
    readonly eventId: string;
    readonly sender: string;
    readonly refEventId: string;
    readonly notificationType: 'ring' | 'notification';
    readonly senderTs: number;
    readonly lifetime: number;
    readonly intent?: string;
    readonly mentions?: { readonly room?: boolean; readonly userIds?: readonly string[] };
    readonly timestamp?: number;
    readonly live?: boolean;
    readonly encrypted?: boolean;
    readonly eventType?: string;
    readonly relationType?: string;
  }): Promise<string>;
  resolveRTCNotificationDecryption(eventId: string, outcome: 'success' | 'failure'): Promise<void>;
  sentEvents(): readonly {
    readonly roomId: string;
    readonly type: string;
    readonly content: Record<string, unknown>;
  }[];
};

let eventCounter = 0;

function stateEvent(
  roomId: string,
  type: string,
  stateKey: string,
  content: Record<string, unknown>
): MatrixEvent {
  eventCounter += 1;
  return new MatrixEvent({
    type,
    state_key: stateKey,
    sender: TEST_USER_ID,
    room_id: roomId,
    event_id: `$fixture${eventCounter}`,
    origin_server_ts: 1_700_000_000_000 + eventCounter,
    content,
  });
}

function redactionEvent(
  roomId: string,
  sender: string,
  reason?: string,
  eventId = '$redaction'
): IEvent {
  return {
    type: 'm.room.redaction',
    event_id: eventId,
    room_id: roomId,
    sender,
    origin_server_ts: 1_700_000_000_000,
    content: { ...(reason !== undefined ? { reason } : {}) },
  } as IEvent;
}

function messageEvent(roomId: string, message: SyncFixtureMessage): MatrixEvent {
  const relation: Record<string, unknown> = {};
  if (message.replaces !== undefined) {
    relation.rel_type = 'm.replace';
    relation.event_id = message.replaces;
  }
  if (message.replyTo !== undefined) {
    relation['m.in_reply_to'] = { event_id: message.replyTo };
  }
  if (message.threadRoot !== undefined) {
    relation.rel_type = 'm.thread';
    relation.event_id = message.threadRoot;
    relation['m.in_reply_to'] = { event_id: message.threadRoot };
  }

  let content: Record<string, unknown>;
  if (message.content !== undefined) {
    content = { ...message.content };
  } else if (message.encrypted) {
    content = {
      algorithm: 'm.megolm.v1.aes-sha2',
      ciphertext: message.body,
      ...(Object.keys(relation).length > 0 ? { 'm.relates_to': relation } : {}),
    };
  } else {
    content = {
      msgtype: message.msgtype ?? 'm.text',
      body: message.body,
      ...(message.formattedBody !== undefined
        ? { formatted_body: message.formattedBody, format: 'org.matrix.custom.html' }
        : {}),
      ...(message.url !== undefined ? { url: message.url } : {}),
      ...(message.filename !== undefined ? { filename: message.filename } : {}),
      ...(message.info !== undefined ? { info: message.info } : {}),
      ...(message.replaces !== undefined
        ? {
            'm.new_content': {
              msgtype: message.msgtype ?? 'm.text',
              body: message.body,
              ...(message.formattedBody !== undefined
                ? {
                    formatted_body: message.formattedBody,
                    format: 'org.matrix.custom.html',
                  }
                : {}),
            },
          }
        : {}),
      ...(Object.keys(relation).length > 0 ? { 'm.relates_to': relation } : {}),
    };
  }
  if (message.formattedBody !== undefined) {
    content.formatted_body = message.formattedBody;
    content.format = 'org.matrix.custom.html';
  }
  if (message.url !== undefined) content.url = message.url;
  if (message.filename !== undefined) content.filename = message.filename;
  if (message.info !== undefined) content.info = message.info;
  if (
    message.replaces !== undefined &&
    !Object.prototype.hasOwnProperty.call(content, 'm.new_content')
  ) {
    content['m.new_content'] = {
      msgtype: message.msgtype ?? 'm.text',
      body: message.body,
      ...(message.formattedBody !== undefined
        ? {
            formatted_body: message.formattedBody,
            format: 'org.matrix.custom.html',
          }
        : {}),
    };
  }
  if (
    message.replaces !== undefined ||
    message.replyTo !== undefined ||
    message.threadRoot !== undefined
  ) {
    content['m.relates_to'] = relation;
  }
  if (message.redacted && message.content === undefined) {
    Object.keys(content).forEach((key) => delete content[key]);
  }
  eventCounter += 1;
  const event = new MatrixEvent({
    type: message.eventType ?? (message.encrypted ? 'm.room.encrypted' : 'm.room.message'),
    sender: message.sender,
    room_id: roomId,
    event_id: message.eventId,
    origin_server_ts: message.timestamp ?? 1_700_000_000_000 + eventCounter,
    ...(message.stateKey !== undefined ? { state_key: message.stateKey } : {}),
    content,
    unsigned:
      message.redacted ||
      message.redactionReason !== undefined ||
      message.redactionEventId !== undefined
        ? {
            ...(message.unsigned ?? {}),
            redacted_because: redactionEvent(
              roomId,
              message.sender,
              message.redactionReason,
              message.redactionEventId
            ),
          }
        : { ...(message.unsigned ?? {}) },
  });
  const statusByFixture: Record<string, EventStatus> = {
    sending: EventStatus.SENDING,
    failed: EventStatus.NOT_SENT,
    sent: EventStatus.SENT,
  };
  event.setStatus(statusByFixture[message.status ?? 'sent']);
  return event;
}

function reactionEvent(roomId: string, reaction: SyncFixtureReaction): MatrixEvent {
  eventCounter += 1;
  return new MatrixEvent({
    type: 'm.reaction',
    sender: reaction.sender,
    room_id: roomId,
    event_id: reaction.eventId,
    origin_server_ts: 1_700_000_000_000 + eventCounter,
    content: reaction.redacted
      ? {}
      : {
          'm.relates_to': {
            rel_type: 'm.annotation',
            event_id: reaction.target,
            key: reaction.key,
          },
          ...(reaction.shortcode !== undefined ? { shortcode: reaction.shortcode } : {}),
        },
    unsigned:
      reaction.redacted ||
      reaction.redactionReason !== undefined ||
      reaction.redactionEventId !== undefined
        ? {
            redacted_because: redactionEvent(
              roomId,
              reaction.sender,
              reaction.redactionReason,
              reaction.redactionEventId
            ),
          }
        : {},
  });
}

class FakeEmitter {
  private listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  on(event: string, listener: (...args: unknown[]) => void) {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener);
    this.listeners.set(event, listeners);
  }

  removeListener(event: string, listener: (...args: unknown[]) => void) {
    this.listeners.get(event)?.delete(listener);
  }

  protected emit(event: string, ...args: unknown[]) {
    this.listeners.get(event)?.forEach((listener) => listener(...args));
  }
}

class FakeVerifier extends FakeEmitter {
  async verify() {
    this.emit(VerifierEvent.ShowSas, {
      sas: { emoji: [['🐱', 'Cat']] },
      confirm: async () => undefined,
      mismatch: () => undefined,
      cancel: () => undefined,
    });
  }
}

class FakeVerificationRequest extends FakeEmitter {
  phase = VerificationPhase.Requested;

  verifier: FakeVerifier | undefined;

  readonly initiatedByMe = true;

  readonly otherUserId = TEST_USER_ID;

  readonly otherDeviceId = 'DEVICE1';

  readonly isSelfVerification = true;

  async accept() {
    this.phase = VerificationPhase.Ready;
    this.emit(VerificationRequestEvent.Change);
  }

  async startVerification() {
    this.verifier = new FakeVerifier();
    this.phase = VerificationPhase.Started;
    this.emit(VerificationRequestEvent.Change);
    return this.verifier;
  }

  async cancel() {
    this.phase = VerificationPhase.Cancelled;
    this.emit(VerificationRequestEvent.Change);
  }
}

const DEFAULT_EXPORTED_ROOM_KEYS =
  '{\n  "algorithm": "m.megolm.v1.aes-sha2",\n  "note": "ключ 🔐",\n  "rooms": {}\n}\n';

type FakeCryptoState = {
  exportedRoomKeysJson: string;
  importedKeysJson: string | undefined;
  activeSessionBackupVersion: string | undefined;
  keyBackupInfo: Record<string, unknown> | null;
  keyBackupTrust: { trusted: boolean; matchesDecryptionKey: boolean };
  uiaChallenges: UIAChallengeView[];
  omitRecoveryKeyEncoding: boolean;
  uiaRequestCount: number;
  pendingUIARequests: number;
  generatedKeyCount: number;
  deferredUIARequest: Promise<void> | undefined;
  releaseDeferredUIARequest: (() => void) | undefined;
};

type FakeClearEvent = { readonly type: string; readonly content: Record<string, unknown> };

const createFakeCrypto = (
  state: FakeCryptoState,
  cryptoCalls: string[],
  failOperation: (operation: string) => void,
  recoveryKeyInputs: (string | undefined)[],
  uiaRequests: FakeUIARequest[],
  cacheSecretStorageKey: NonNullable<CryptoCallbacks['cacheSecretStorageKey']>
) => {
  const clearEvents = new Map<string, FakeClearEvent>();
  const failureQueues = new Map<string, DecryptionFailureCode[]>();
  const pendingDecryptions = new Map<
    string,
    {
      promise: Promise<EventDecryptionResult>;
      resolve: (result: EventDecryptionResult) => void;
      reject: (error: unknown) => void;
    }
  >();
  const resolvePendingDecryption = (eventId: string) => {
    const pending = pendingDecryptions.get(eventId);
    if (!pending) return;
    const failureCode = failureQueues.get(eventId)?.shift();
    if (failureCode) {
      pendingDecryptions.delete(eventId);
      pending.promise.catch(() => undefined);
      pending.reject(new DecryptionError(failureCode, `Fake decryption failure: ${failureCode}`));
      return;
    }
    const clear = clearEvents.get(eventId);
    if (clear) {
      pendingDecryptions.delete(eventId);
      pending.resolve({ clearEvent: clear });
    }
  };
  const crypto = {
    getDeviceVerificationStatus: async () => ({ crossSigningVerified: false }),
    getOwnDeviceKeys: async () => ({ ed25519: 'ed25519-test-key' }),
    requestDeviceVerification: async () =>
      new FakeVerificationRequest() as unknown as VerificationRequest,
    exportRoomKeysAsJson: async () => {
      cryptoCalls.push('crypto.exportRoomKeys');
      failOperation('crypto.exportRoomKeys');
      return state.exportedRoomKeysJson;
    },
    importRoomKeysAsJson: async (keysJson: string) => {
      cryptoCalls.push('crypto.importRoomKeys');
      failOperation('crypto.importRoomKeys');
      Object.assign(state, { importedKeysJson: keysJson });
    },
    getActiveSessionBackupVersion: async () => {
      cryptoCalls.push('crypto.backup.getActiveSessionBackupVersion');
      failOperation('crypto.backup.refreshStatus');
      return state.activeSessionBackupVersion;
    },
    getKeyBackupInfo: async () => {
      cryptoCalls.push('crypto.backup.getKeyBackupInfo');
      failOperation('crypto.backup.refreshStatus');
      return state.keyBackupInfo;
    },
    isKeyBackupTrusted: async () => {
      cryptoCalls.push('crypto.backup.isKeyBackupTrusted');
      failOperation('crypto.backup.refreshStatus');
      return state.keyBackupTrust;
    },
    resetKeyBackup: async () => {
      cryptoCalls.push('crypto.backup.reset');
      failOperation('crypto.backup.reset');
      Object.assign(state, {
        activeSessionBackupVersion: '2',
        keyBackupInfo: { version: '2', count: 0 },
      });
    },
    restoreKeyBackup: async (options?: { progressCallback?: (progress: unknown) => void }) => {
      options?.progressCallback?.({ stage: ImportRoomKeyStage.Fetch });
      options?.progressCallback?.({
        stage: ImportRoomKeyStage.LoadKeys,
        total: 1,
        successes: 1,
        failures: 0,
      });
      return { total: 1, successes: 1, failures: 0 };
    },
    createRecoveryKeyFromPassphrase: async (
      passphrase?: string
    ): Promise<GeneratedSecretStorageKey> => {
      cryptoCalls.push('crypto.createRecoveryKey');
      failOperation('crypto.createRecoveryKey');
      recoveryKeyInputs.push(passphrase);
      const privateKey = Uint8Array.from(
        Array.from(TEST_PRIVATE_KEY_TEXT, (character) => character.charCodeAt(0))
      );
      const omitEncoding = state.omitRecoveryKeyEncoding;
      Object.assign(state, { omitRecoveryKeyEncoding: false });
      return {
        privateKey,
        ...(omitEncoding ? {} : { encodedPrivateKey: TEST_RECOVERY_KEY }),
      };
    },
    bootstrapSecretStorage: async (options: CreateSecretStorageOpts) => {
      cryptoCalls.push('crypto.bootstrapSecretStorage');
      failOperation('crypto.bootstrapSecretStorage');
      const generated = await options.createSecretStorageKey?.();
      if (generated) {
        const keyCount = state.generatedKeyCount + 1;
        Object.assign(state, { generatedKeyCount: keyCount });
        cacheSecretStorageKey(
          `generated-key-${keyCount}`,
          (generated.keyInfo ?? {}) as never,
          generated.privateKey
        );
      }
    },
    bootstrapCrossSigning: async (options: BootstrapCrossSigningOpts) => {
      cryptoCalls.push('crypto.bootstrapCrossSigning');
      failOperation('crypto.bootstrapCrossSigning');
      if (!options.authUploadDeviceSigningKeys) return;
      const makeRequest = async (auth: AuthDict | null): Promise<void> => {
        uiaRequests.push({ request: makeRequest, auth });
        Object.assign(state, {
          uiaRequestCount: state.uiaRequestCount + 1,
          pendingUIARequests: state.pendingUIARequests + 1,
        });
        cryptoCalls.push('crypto.uia.request');
        try {
          const deferred = state.deferredUIARequest;
          Object.assign(state, { deferredUIARequest: undefined });
          if (deferred) await deferred;
          failOperation('crypto.setup.auth');
          const challenge = state.uiaChallenges.shift();
          if (challenge) {
            throw new MatrixError(challenge as unknown as Record<string, unknown>, 401);
          }
        } finally {
          Object.assign(state, { pendingUIARequests: state.pendingUIARequests - 1 });
        }
      };
      await options.authUploadDeviceSigningKeys(makeRequest);
    },
    loadSessionBackupPrivateKeyFromSecretStorage: async () => undefined,
    decryptEvent: async (event: MatrixEvent): Promise<EventDecryptionResult> => {
      const eventId = event.getId() ?? '';
      const failureCode = failureQueues.get(eventId)?.shift();
      if (failureCode) {
        throw new DecryptionError(failureCode, `Fake decryption failure: ${failureCode}`);
      }
      const clear = clearEvents.get(eventId);
      if (clear) return { clearEvent: clear };
      const pending = pendingDecryptions.get(eventId);
      if (pending) return pending.promise;
      throw new DecryptionError(
        DecryptionFailureCode.MEGOLM_UNKNOWN_INBOUND_SESSION_ID,
        'No fake decryption data'
      );
    },
  } as unknown as CryptoApi;

  return {
    crypto,
    queueDecryption(
      eventId: string,
      clear?: FakeClearEvent,
      failureCode?: CoreDecryptionFailureCode
    ) {
      if (clear) clearEvents.set(eventId, clear);
      if (failureCode) {
        const queue = failureQueues.get(eventId) ?? [];
        queue.push(failureCode as DecryptionFailureCode);
        failureQueues.set(eventId, queue);
      }
      resolvePendingDecryption(eventId);
    },
    markPendingDecryption(eventId: string) {
      if (pendingDecryptions.has(eventId)) return;
      let resolve!: (result: EventDecryptionResult) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<EventDecryptionResult>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      pendingDecryptions.set(eventId, { promise, resolve, reject });
    },
  };
};

export function createSyncDriver(options: SyncDriverOptions = {}): SyncDriver {
  const client = createClient({
    baseUrl: 'https://matrix.example.org',
    userId: TEST_USER_ID,
    accessToken: 'test-token',
    deviceId: 'CURRENTDEV',
    timelineSupport: true,
    scheduler: new MatrixScheduler(() => -1),
  });
  const secretStorageKeys = options.secretStorageKeys ?? createMemorySecretStorageKeyStore();
  const secretStorageCallbacks = createSecretStorageCryptoCallbackBinding(secretStorageKeys);
  associateMatrixJsClientSecretStorage(client, secretStorageKeys, secretStorageCallbacks.revoke);
  const recoveryKeyInputs: (string | undefined)[] = [];
  const uiaRequests: FakeUIARequest[] = [];
  const operationFailures: Array<{ operation: string; failure: SyncOperationFailure }> = [];
  const takeOperationFailure = (
    matches: (operation: string) => boolean
  ): SyncOperationFailure | undefined => {
    const index = operationFailures.findIndex(({ operation }) => matches(operation));
    if (index < 0) return undefined;
    const [{ failure }] = operationFailures.splice(index, 1);
    return failure;
  };
  const throwOperationFailure = (failure: SyncOperationFailure | undefined) => {
    if (!failure) return;
    const data = {
      ...failure.data,
      ...(failure.errcode !== undefined ? { errcode: failure.errcode } : {}),
      ...(failure.error !== undefined ? { error: failure.error } : {}),
    };
    const error = new MatrixError(data, failure.httpStatus);
    if (failure.retryAfterMs !== undefined) {
      Object.assign(error, { retryAfterMs: failure.retryAfterMs });
    }
    throw error;
  };
  const failMatchingOperation = (path: string) => {
    throwOperationFailure(takeOperationFailure((operation) => path.includes(operation)));
  };
  const failNamedOperation = (operation: string) => {
    throwOperationFailure(takeOperationFailure((queued) => queued === operation));
  };
  const cryptoCalls: string[] = [];
  const cryptoState: FakeCryptoState = {
    exportedRoomKeysJson: DEFAULT_EXPORTED_ROOM_KEYS,
    importedKeysJson: undefined,
    activeSessionBackupVersion: undefined,
    keyBackupInfo: null,
    keyBackupTrust: { trusted: false, matchesDecryptionKey: false },
    uiaChallenges: [],
    omitRecoveryKeyEncoding: false,
    uiaRequestCount: 0,
    pendingUIARequests: 0,
    generatedKeyCount: 0,
    deferredUIARequest: undefined,
    releaseDeferredUIARequest: undefined,
  };
  const fakeCrypto = createFakeCrypto(
    cryptoState,
    cryptoCalls,
    failNamedOperation,
    recoveryKeyInputs,
    uiaRequests,
    secretStorageCallbacks.callbacks.cacheSecretStorageKey
  );
  const crypto = options.crypto === false ? undefined : fakeCrypto.crypto;
  // The SDK applies threadSupport in startClient; fixtures need the same mode before sync starts.
  (client as unknown as { clientOpts: { threadSupport: boolean } }).clientOpts = {
    threadSupport: true,
  };
  let devices: readonly {
    deviceId: string;
    displayName?: string;
    lastSeenIp?: string;
    lastSeenTs?: number;
  }[] = [];
  client.getDevices = (async () => {
    cryptoCalls.push('devices.refresh');
    failNamedOperation('devices.refresh');
    return {
      devices: devices.map((device) => ({
        device_id: device.deviceId,
        ...(device.displayName !== undefined ? { display_name: device.displayName } : {}),
        ...(device.lastSeenIp !== undefined ? { last_seen_ip: device.lastSeenIp } : {}),
        ...(device.lastSeenTs !== undefined ? { last_seen_ts: device.lastSeenTs } : {}),
      })),
    };
  }) as typeof client.getDevices;
  client.getCrypto = (() => crypto) as typeof client.getCrypto;
  let notifications: readonly SyncFixtureNotification[] = [];
  const directRooms = new Set<string>();
  const sendFailRooms = new Set<string>();
  const sendAttempts = new Map<string, number>();
  const knownEvents = new Map<string, Record<string, unknown>>();
  const historyByRoom = new Map<string, SyncFixtureRoom['history']>();
  const rangeByRoom = new Map<string, SyncFixtureRoom['range']>();
  const roomSummaryResponses = new Map<string, unknown>();
  const calls: FakeTransportCall[] = [];
  const sentEventLog: Array<{
    roomId: string;
    type: string;
    content: Record<string, unknown>;
  }> = [];
  const originalSendEvent = client.sendEvent.bind(client);
  client.sendEvent = (async (
    roomId: string,
    eventType: string,
    content: Record<string, unknown>,
    ...args: unknown[]
  ) => {
    sentEventLog.push({
      roomId,
      type: eventType,
      content: JSON.parse(JSON.stringify(content)) as Record<string, unknown>,
    });
    return (originalSendEvent as (...params: unknown[]) => Promise<unknown>)(
      roomId,
      eventType,
      content,
      ...args
    );
  }) as typeof client.sendEvent;
  type FakeCallMembership = {
    readonly userId: string;
    readonly deviceId?: string;
    readonly memberId?: string;
    readonly callIntent?: string;
  };
  type FakeRTCSession = MatrixRTCSession & {
    __setMemberships(next: readonly FakeCallMembership[]): void;
  };
  const rtcSessions = new Map<string, FakeRTCSession>();
  const rtcSessionWasNonEmpty = new Map<string, boolean>();
  const emitRTCManagerEvent = (
    event: MatrixRTCSessionManagerEvents,
    roomId: string,
    session: FakeRTCSession
  ) => {
    (client.matrixRTC as unknown as { emit: (...args: unknown[]) => void }).emit(
      event,
      roomId,
      session
    );
  };
  const ensureRTCSession = (roomId: string): FakeRTCSession => {
    const existing = rtcSessions.get(roomId);
    if (existing) return existing;
    let memberships: readonly FakeCallMembership[] = [];
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    let session: FakeRTCSession;
    const on = (event: string, handler: (...args: unknown[]) => void) => {
      const handlers = listeners.get(event) ?? new Set();
      handlers.add(handler);
      listeners.set(event, handlers);
      return session;
    };
    const off = (event: string, handler: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(handler);
      return session;
    };
    const emit = (event: string, ...args: unknown[]) => {
      [...(listeners.get(event) ?? [])].forEach((handler) => handler(...args));
    };
    session = {
      memberships: [] as FakeCallMembership[],
      initialMembershipCalculated: Promise.resolve(),
      on,
      off,
      emit,
      __setMemberships(next: readonly FakeCallMembership[]) {
        const prev = memberships;
        const same =
          prev.length === next.length &&
          prev.every(
            (m, i) =>
              m.userId === next[i]?.userId &&
              m.deviceId === next[i]?.deviceId &&
              m.memberId === next[i]?.memberId &&
              m.callIntent === next[i]?.callIntent
          );
        if (same) return;
        memberships = next.map((m) => ({ ...m }));
        (session as unknown as { memberships: unknown[] }).memberships = [...memberships];
        emit(
          MatrixRTCSessionEvent.MembershipsChanged,
          prev as unknown[],
          session.memberships as unknown[]
        );
        const wasNonEmpty = rtcSessionWasNonEmpty.get(roomId) ?? false;
        const isNonEmpty = memberships.length > 0;
        rtcSessionWasNonEmpty.set(roomId, isNonEmpty);
        if (!wasNonEmpty && isNonEmpty) {
          emitRTCManagerEvent(MatrixRTCSessionManagerEvents.SessionStarted, roomId, session);
        } else if (wasNonEmpty && !isNonEmpty) {
          emitRTCManagerEvent(MatrixRTCSessionManagerEvents.SessionEnded, roomId, session);
        }
      },
    } as unknown as FakeRTCSession;
    rtcSessions.set(roomId, session);
    rtcSessionWasNonEmpty.set(roomId, false);
    return session;
  };
  if (client.matrixRTC) {
    (
      client.matrixRTC as unknown as { getRoomSession: (room: Room) => MatrixRTCSession }
    ).getRoomSession = (room: Room) => ensureRTCSession(room.roomId);
    (
      client.matrixRTC as unknown as {
        getActiveRoomSession: (room: Room) => MatrixRTCSession | undefined;
      }
    ).getActiveRoomSession = (room: Room) => {
      const session = rtcSessions.get(room.roomId);
      return session ?? ensureRTCSession(room.roomId);
    };
  }

  const rtcNotificationEvents = new Map<string, MatrixEvent>();
  const rtcNotificationClears = new Map<
    string,
    { type: string; content: Record<string, unknown> }
  >();
  let threepids: unknown = [];
  let thirdPartyProtocolsResponse: unknown = {
    'org.example.bridge': {
      user_fields: ['@alice:example.org'],
      location_fields: ['!room:example.org'],
      icon: 'mxc://example.org/bridge',
      field_types: { token: { regexp: '^[a-z]+$', placeholder: 'Token' } },
      instances: [
        {
          instance_id: 'bridge-one',
          desc: 'Example Bridge',
          network_id: 'matrix',
          icon: 'mxc://example.org/bridge-one',
          fields: { token: 'example' },
        },
      ],
    },
    'org.example.irc': {
      user_fields: [],
      location_fields: ['#channel:example.org'],
      field_types: {},
      instances: [
        {
          instance_id: 'irc-one',
          desc: 'Example IRC',
          network_id: 'irc',
          fields: {},
        },
      ],
    },
  };
  client.getAuthMetadata = (async () => undefined) as unknown as typeof client.getAuthMetadata;
  client.getVersions = (async () => ({
    versions: ['v1.11'],
    unstable_features: {},
  })) as typeof client.getVersions;
  const ensureOwnUser = () => {
    const existing = client.getUser(TEST_USER_ID);
    if (existing) return existing;
    const user = User.createUser(TEST_USER_ID, client);
    user.setDisplayName('');
    client.store.storeUser(user);
    return user;
  };
  client.http.authedRequest = (async (
    method: string,
    path: string,
    query?: Record<string, unknown>,
    body?: unknown
  ) => {
    calls.push({
      method,
      path,
      ...(query !== undefined ? { query: structuredClone(query) } : {}),
      ...(body !== undefined ? { body: structuredClone(body) } : {}),
    });
    failMatchingOperation(path);
    if (method === 'PUT' && /^\/profile\/[^/]+\/displayname$/.test(path)) {
      ensureOwnUser();
      return {};
    }
    if (method === 'PUT' && /^\/profile\/[^/]+\/avatar_url$/.test(path)) {
      ensureOwnUser();
      return {};
    }
    if (method === 'GET' && path === '/account/3pid') return { threepids };
    if (path.endsWith('/logout')) return {};
    if (path.includes('/join/')) {
      return { room_id: decodeURIComponent(path.split('/join/')[1]?.split('/')[0] ?? '') };
    }
    if (path.endsWith('/leave')) return {};
    if (path.includes('/upload')) return { content_uri: 'mxc://example.org/uploaded' };
    if (path.includes('/presence/')) return {};
    if (path.includes('/devices/') || path.endsWith('/delete_devices')) return {};
    if (path.includes('/pushrules/')) return {};
    if (path.endsWith('/config') || path.includes('/media/config')) return {};
    if (path.includes('/preview_url')) return {};
    if (path.includes('/notifications')) {
      return {
        notifications: notifications.map((notification) => ({
          room_id: notification.roomId,
          ...(notification.event
            ? {
                event: {
                  ...(notification.event.eventId !== undefined
                    ? { event_id: notification.event.eventId }
                    : {}),
                  ...(notification.event.sender !== undefined
                    ? { sender: notification.event.sender }
                    : {}),
                  ...(notification.event.type !== undefined
                    ? { type: notification.event.type }
                    : {}),
                  ...(notification.event.content !== undefined
                    ? { content: notification.event.content }
                    : {}),
                  ...(notification.event.unsigned !== undefined
                    ? { unsigned: notification.event.unsigned }
                    : {}),
                  ...(notification.event.timestamp !== undefined
                    ? { origin_server_ts: notification.event.timestamp }
                    : {}),
                },
              }
            : {}),
          ...(notification.timestamp !== undefined ? { ts: notification.timestamp } : {}),
          ...(notification.read !== undefined ? { read: notification.read } : {}),
        })),
        next_token: 't1',
      };
    }
    if (path.includes('/capabilities')) return {};
    if (path.endsWith('/search')) {
      return { search_categories: { room_events: { results: [], highlights: [] } } };
    }
    if (path.includes('/receipt/')) return {};
    if (path.includes('/typing/')) return {};
    if (path.includes('/redact/')) {
      const txnId = path.split('/').pop() ?? '';
      return { event_id: `$redacted-${txnId}` };
    }
    if (path.includes('/send/')) {
      const roomId = decodeURIComponent(path.split('/rooms/')[1]?.split('/')[0] ?? '');
      const attempts = (sendAttempts.get(roomId) ?? 0) + 1;
      sendAttempts.set(roomId, attempts);
      if (sendFailRooms.has(roomId) && attempts === 1) {
        const error = new Error('Send failed') as Error & { httpStatus: number };
        error.httpStatus = 403;
        throw error;
      }
      const txnId = path.split('/').pop() ?? '';
      return { event_id: `$sent-${txnId}` };
    }
    if (method === 'POST' && /^\/rooms\/[^/]+\/(kick|ban|unban)$/.test(path)) return {};
    if (method === 'POST' && /^\/rooms\/[^/]+\/report\/[^/]+$/.test(path)) return {};
    if (method === 'POST' && /^\/rooms\/[^/]+\/report$/.test(path)) return {};
    if (path.endsWith('/invite')) return {};
    if (path.endsWith('/createRoom')) return { room_id: '!created:example.org' };
    if (path.endsWith('/upgrade')) return { replacement_room: '!upgraded:example.org' };
    if (path.includes('/state/')) return {};
    if (path.includes('/account_data/')) return {};
    if (path.endsWith('/publicRooms')) {
      return {
        chunk: [
          {
            room_id: '!public:example.org',
            name: 'Public Room',
            topic: 'A public room',
            avatar_url: 'mxc://example.org/public-avatar',
            canonical_alias: '#public:example.org',
            num_joined_members: 42,
            room_type: undefined,
            world_readable: true,
            guest_can_join: false,
          },
        ],
        next_batch: 'page-2',
      };
    }
    if (path.endsWith('/hierarchy')) {
      return {
        rooms: [
          {
            room_id: '!child:example.org',
            name: 'Child Room',
            topic: undefined,
            avatar_url: undefined,
            canonical_alias: undefined,
            num_joined_members: 7,
            children_state: [],
            guest_can_join: true,
            world_readable: false,
          },
        ],
        next_batch: undefined,
      };
    }
    const summaryMatch = /^\/summary\/(.+)$/.exec(path);
    if (summaryMatch) {
      const roomIdOrAlias = decodeURIComponent(summaryMatch[1]);
      return roomSummaryResponses.has(roomIdOrAlias)
        ? roomSummaryResponses.get(roomIdOrAlias)
        : DEFAULT_ROOM_SUMMARY_RESPONSE;
    }
    const fallbackSummaryMatch = /^\/rooms\/([^/]+)\/summary$/.exec(path);
    if (fallbackSummaryMatch) {
      const roomIdOrAlias = decodeURIComponent(fallbackSummaryMatch[1]);
      return roomSummaryResponses.has(roomIdOrAlias)
        ? roomSummaryResponses.get(roomIdOrAlias)
        : DEFAULT_ROOM_SUMMARY_RESPONSE;
    }
    if (path === '/thirdparty/protocols') return thirdPartyProtocolsResponse;
    if (path.endsWith('/timestamp_to_event')) {
      const roomId = decodeURIComponent(path.split('/rooms/')[1]?.split('/')[0] ?? '');
      const range = rangeByRoom.get(roomId);
      if (!range) {
        throw new MatrixError({ errcode: 'M_NOT_FOUND', error: 'Range not found' }, 404);
      }
      if (query?.ts !== String(range.timestamp) || query.dir !== 'f') {
        throw new MatrixError({ errcode: 'M_INVALID_PARAM', error: 'Invalid range anchor' }, 400);
      }
      return { event_id: range.eventId, origin_server_ts: range.timestamp };
    }
    if (path.includes('/context/')) {
      const roomId = decodeURIComponent(path.split('/rooms/')[1]?.split('/')[0] ?? '');
      const eventId = decodeURIComponent(path.split('/context/')[1]?.split('/')[0] ?? '');
      const raw = knownEvents.get(eventId);
      if (!raw) {
        throw new MatrixError({ errcode: 'M_NOT_FOUND', error: 'Event not found' }, 404);
      }
      const range = rangeByRoom.get(roomId);
      const start = range?.eventId === eventId ? range.startToken : 'ctx-start';
      return {
        ...(start !== undefined ? { start } : {}),
        end: 'ctx-end',
        event: raw,
        events_before: [],
        events_after: [],
        state: [],
      };
    }
    if (path.endsWith('/messages')) {
      const roomId = decodeURIComponent(path.split('/rooms/')[1]?.split('/')[0] ?? '');
      if (query?.dir === 'f') {
        const range = rangeByRoom.get(roomId);
        const from = typeof query.from === 'string' ? query.from : undefined;
        const page = range?.pages.find((candidate) => candidate.from === from);
        if (!range || !page) {
          throw new MatrixError({ errcode: 'M_NOT_FOUND', error: 'Range page not found' }, 404);
        }
        const events = page.messages.map((message) => messageEvent(roomId, message));
        events.forEach((event) => {
          const eventId = event.getId();
          if (eventId) knownEvents.set(eventId, event.event);
        });
        return {
          start: from,
          ...(page.nextToken !== undefined && page.nextToken.length > 0
            ? { end: page.nextToken }
            : {}),
          chunk: events.map((event) => event.event),
        };
      }
      const history = historyByRoom.get(roomId);
      if (!history) throw new Error(`No fake history for ${roomId}`);
      return {
        start: typeof query?.from === 'string' ? query.from : 't0',
        end: history.nextToken,
        chunk: history.messages.map((message) => messageEvent(roomId, message).event),
      };
    }
    throw new Error(`Unexpected fake request: ${path}`);
  }) as typeof client.http.authedRequest;

  const publishDirectRooms = () => {
    const event = new MatrixEvent({
      type: 'm.direct',
      content: { [DIRECT_PARTNER_ID]: [...directRooms] },
    });
    client.store.storeAccountDataEvents([event]);
    client.emit(ClientEvent.AccountData, event);
  };

  const rememberEvent = (event: MatrixEvent) => {
    const eventId = event.getId();
    if (eventId)
      knownEvents.set(eventId, JSON.parse(JSON.stringify(event.event)) as Record<string, unknown>);
  };
  const registerFixtureDecryption = (message: SyncFixtureMessage) => {
    if (!message.encrypted) return;
    const legacyFailures: Record<
      NonNullable<SyncFixtureMessage['failure']>,
      DecryptionFailureCode
    > = {
      'missing-keys': DecryptionFailureCode.MEGOLM_UNKNOWN_INBOUND_SESSION_ID,
      'unknown-device': DecryptionFailureCode.UNKNOWN_SENDER_DEVICE,
      unknown: DecryptionFailureCode.UNKNOWN_ERROR,
    };
    const legacyFailure = message.failure ? legacyFailures[message.failure] : undefined;
    if (message.decryptedContent !== undefined || message.decryptedType !== undefined) {
      fakeCrypto.queueDecryption(message.eventId, {
        type: message.decryptedType ?? 'm.room.message',
        content: message.decryptedContent ?? {},
      });
    }
    const failureCode = message.failureCode ?? legacyFailure;
    if (failureCode !== undefined)
      fakeCrypto.queueDecryption(message.eventId, undefined, failureCode);
  };
  const decryptKnownEvent = async (eventId: string): Promise<boolean> => {
    const event = client
      .getRooms()
      .flatMap((room) => room.findEventById(eventId) ?? [])
      .find(Boolean);
    if (
      !event?.isEncrypted() ||
      (!event.shouldAttemptDecryption() && !event.isDecryptionFailure())
    ) {
      return false;
    }
    await event.attemptDecryption(fakeCrypto.crypto as never);
    client.emit(MatrixEventEvent.Decrypted, event);
    return true;
  };
  const redactExistingEvent = (
    room: Room,
    eventId: string,
    reason?: string,
    redactionEventId?: string
  ) => {
    const target = room.findEventById(eventId);
    if (!target) return;
    const redaction = new MatrixEvent(
      redactionEvent(room.roomId, target.getSender() ?? TEST_USER_ID, reason, redactionEventId)
    );
    target.makeRedacted(redaction, room);
    rememberEvent(target);
    client.emit(RoomEvent.Redaction, redaction, room, target.threadRootId);
  };

  const applyRoom = async (item: SyncFixtureRoom) => {
    const existingRoom = client.getRoom(item.roomId);
    const room =
      existingRoom ?? new Room(item.roomId, client, TEST_USER_ID, { timelineSupport: true });
    if (!existingRoom) client.store.storeRoom(room);
    const prevMembership = room.getMyMembership();
    room.updateMyMembership(item.membership);
    if (prevMembership !== item.membership) {
      client.emit(RoomEvent.MyMembership, room, item.membership, prevMembership);
    }
    const states: MatrixEvent[] = [];
    if (item.name !== undefined) {
      states.push(stateEvent(item.roomId, 'm.room.name', '', { name: item.name }));
    }
    if (
      item.space ||
      item.roomType !== undefined ||
      item.roomVersion !== undefined ||
      item.additionalCreators !== undefined
    ) {
      states.push(
        stateEvent(item.roomId, 'm.room.create', '', {
          ...(item.space ? { type: 'm.space' } : {}),
          ...(item.roomType !== undefined ? { type: item.roomType } : {}),
          ...(item.roomVersion !== undefined ? { room_version: item.roomVersion } : {}),
          ...(item.additionalCreators !== undefined
            ? { additional_creators: [...item.additionalCreators] }
            : {}),
        })
      );
    }
    if (item.powerLevels !== undefined) {
      states.push(stateEvent(item.roomId, 'm.room.power_levels', '', item.powerLevels));
    }
    if (item.topic !== undefined) {
      states.push(stateEvent(item.roomId, 'm.room.topic', '', { topic: item.topic }));
    }
    if (item.encrypted) {
      states.push(
        stateEvent(item.roomId, 'm.room.encryption', '', { algorithm: 'm.megolm.v1.aes-sha2' })
      );
    }
    (item.stateEvents ?? []).forEach((stateEventItem) => {
      states.push(
        stateEvent(
          item.roomId,
          stateEventItem.type,
          stateEventItem.stateKey,
          stateEventItem.content
        )
      );
    });
    (item.members ?? []).forEach((member) => {
      states.push(
        stateEvent(item.roomId, 'm.room.member', member.userId, {
          membership: member.membership ?? 'join',
          displayname: member.displayName,
          ...(member.avatarUrl !== undefined ? { avatar_url: member.avatarUrl } : {}),
        })
      );
    });
    (item.children ?? []).forEach((childId) => {
      states.push(stateEvent(item.roomId, 'm.space.child', childId, { via: ['example.org'] }));
    });
    (item.typing ?? []).forEach((userId) => {
      states.push(
        stateEvent(item.roomId, 'm.room.member', userId, {
          membership: 'join',
          displayname: userId,
        })
      );
    });
    if (states.length > 0) {
      const forwardStateEvent = (
        event: MatrixEvent,
        state: RoomState,
        previousEvent: MatrixEvent | null
      ) => {
        client.emit(RoomStateEvent.Events, event, state, previousEvent);
      };
      const forwardStateUpdate = () => {
        client.emit(RoomStateEvent.Update, room.currentState);
      };
      room.currentState.on(RoomStateEvent.Events, forwardStateEvent);
      room.currentState.on(RoomStateEvent.Update, forwardStateUpdate);
      try {
        room.currentState.setStateEvents(states);
      } finally {
        room.currentState.removeListener(RoomStateEvent.Events, forwardStateEvent);
        room.currentState.removeListener(RoomStateEvent.Update, forwardStateUpdate);
      }
    }
    if (item.accountData) {
      Object.entries(item.accountData).forEach(([type, content]) => {
        eventCounter += 1;
        const event = new MatrixEvent({
          type,
          room_id: item.roomId,
          event_id: `$accountData${eventCounter}`,
          origin_server_ts: 1_700_000_000_000 + eventCounter,
          content,
        });
        room.accountData.set(type, event);
        client.emit(RoomEvent.AccountData, event, room, undefined);
      });
    }
    if (item.direct) directRooms.add(item.roomId);
    if (item.sendFails) sendFailRooms.add(item.roomId);
    if (item.callMemberships !== undefined) {
      ensureRTCSession(item.roomId).__setMemberships(item.callMemberships);
    }
    // SyncApi.injectRoomEvents awaits timeline processing before the final recalculate.
    await Promise.resolve();
    const forwardRoomName = () => {
      client.emit(RoomEvent.Name, room);
    };
    room.on(RoomEvent.Name, forwardRoomName);
    try {
      room.recalculate();
    } finally {
      room.removeListener(RoomEvent.Name, forwardRoomName);
    }
    if (!existingRoom) client.emit(ClientEvent.Room, room);
    states.forEach((event) => {
      client.emit(ClientEvent.Event, event);
    });

    const fixtureEvents: Array<{
      event: MatrixEvent;
      message?: SyncFixtureMessage;
      reaction?: SyncFixtureReaction;
    }> = [
      ...(item.messages ?? []).map((message) => ({
        event: messageEvent(item.roomId, message),
        message,
      })),
      ...(item.reactions ?? []).map((reaction) => ({
        event: reactionEvent(item.roomId, reaction),
        reaction,
      })),
      ...(item.timelineStateEvents ?? []).map((stateItem) => {
        eventCounter += 1;
        return {
          event: new MatrixEvent({
            type: stateItem.type,
            state_key: stateItem.stateKey,
            sender: stateItem.sender,
            room_id: item.roomId,
            event_id: stateItem.eventId,
            origin_server_ts: stateItem.timestamp ?? 1_700_000_000_000 + eventCounter,
            content: stateItem.content,
            unsigned: stateItem.prevContent ? { prev_content: stateItem.prevContent } : {},
          }),
        };
      }),
    ];
    const newEvents: MatrixEvent[] = [];
    await fixtureEvents.reduce(async (previous, { event, message, reaction }) => {
      await previous;
      const eventId = event.getId();
      const existing = eventId ? room.findEventById(eventId) : undefined;
      if (existing) {
        if (message) {
          registerFixtureDecryption(message);
          if (
            message.decryptedContent !== undefined ||
            message.decryptedType !== undefined ||
            message.failureCode !== undefined ||
            message.failure !== undefined
          ) {
            await decryptKnownEvent(message.eventId);
          }
          if (
            message.redacted ||
            message.redactionReason !== undefined ||
            message.redactionEventId !== undefined
          ) {
            redactExistingEvent(
              room,
              message.eventId,
              message.redactionReason,
              message.redactionEventId
            );
          }
        }
        if (
          reaction &&
          (reaction.redacted ||
            reaction.redactionReason !== undefined ||
            reaction.redactionEventId !== undefined)
        ) {
          redactExistingEvent(
            room,
            reaction.eventId,
            reaction.redactionReason,
            reaction.redactionEventId
          );
        }
        return;
      }
      if (message) {
        registerFixtureDecryption(message);
        if (
          message.decryptedContent !== undefined ||
          message.decryptedType !== undefined ||
          message.failureCode !== undefined ||
          message.failure !== undefined
        ) {
          await event.attemptDecryption(fakeCrypto.crypto as never);
          client.emit(MatrixEventEvent.Decrypted, event);
        }
      }
      rememberEvent(event);
      newEvents.push(event);
    }, Promise.resolve());
    (item.history?.messages ?? []).forEach((message) => {
      const event = messageEvent(item.roomId, message);
      registerFixtureDecryption(message);
      rememberEvent(event);
      if (
        message.decryptedContent !== undefined ||
        message.decryptedType !== undefined ||
        message.failureCode !== undefined ||
        message.failure !== undefined
      ) {
        decryptKnownEvent(message.eventId).catch(() => undefined);
      }
    });
    if (item.range) {
      rangeByRoom.set(item.roomId, item.range);
      if (!knownEvents.has(item.range.eventId)) {
        knownEvents.set(
          item.range.eventId,
          new MatrixEvent({
            type: 'm.room.message',
            sender: TEST_USER_ID,
            room_id: item.roomId,
            event_id: item.range.eventId,
            origin_server_ts: item.range.timestamp,
            content: {},
          }).event
        );
      }
      item.range.pages.forEach((page) => {
        page.messages.forEach((message) => {
          knownEvents.set(message.eventId, messageEvent(item.roomId, message).event);
        });
      });
    }
    (item.receipts ?? []).forEach((receipt) => {
      room.addReceiptToStructure(
        receipt.eventId,
        ReceiptType.Read,
        receipt.userId,
        { ts: 1 },
        false
      );
    });
    if (item.typing?.length) {
      const typingEvent = new MatrixEvent({
        type: 'm.typing',
        room_id: item.roomId,
        content: { user_ids: [...item.typing] },
      });
      room.addEphemeralEvents([typingEvent]);
      item.typing.forEach((userId) => {
        const member = room.getMember(userId);
        if (member) client.emit(RoomMemberEvent.Typing, typingEvent, member);
      });
    }
    if (item.history) historyByRoom.set(item.roomId, item.history);
    if (item.unread) {
      room.setUnreadNotificationCount(NotificationCountType.Total, item.unread.total);
      room.setUnreadNotificationCount(NotificationCountType.Highlight, item.unread.highlight);
    }
    if (item.backwardToken !== undefined) {
      room.getLiveTimeline().setPaginationToken(item.backwardToken, EventTimeline.BACKWARDS);
    }
    if (item.eventOrder) {
      const order = new Map(item.eventOrder.map((eventId, index) => [eventId, index]));
      newEvents.sort(
        (a, b) =>
          (order.get(a.getId() ?? '') ?? item.eventOrder!.length) -
          (order.get(b.getId() ?? '') ?? item.eventOrder!.length)
      );
    }
    await newEvents.reduce(async (previous, event) => {
      await previous;
      await room.addLiveEvents([event], { addToState: false });
      client.emit(RoomEvent.Timeline, event, room, false, false, {
        timeline: room.getLiveTimeline(),
        liveEvent: true,
      });
    }, Promise.resolve());
    (item.redactions ?? []).forEach((redaction) => {
      redactExistingEvent(room, redaction.eventId, redaction.reason, redaction.redactionEventId);
    });
    (item.receipts ?? []).forEach((receipt) => {
      const receiptEvent = new MatrixEvent({
        type: 'm.receipt',
        room_id: room.roomId,
        content: {
          [receipt.eventId]: {
            [ReceiptType.Read]: {
              [receipt.userId]: { ts: Date.now() },
            },
          },
        },
      });
      room.addReceipt(receiptEvent, false);
    });
    if (item.receipts?.length) {
      client.emit(
        RoomEvent.Receipt,
        new MatrixEvent({ type: 'm.receipt', room_id: item.roomId, content: {} }),
        room
      );
    }
  };

  return {
    client,
    secretStorageKeys,
    get cryptoCalls() {
      return [...cryptoCalls];
    },
    get operationLog() {
      return [...cryptoCalls];
    },
    get importedKeysJson() {
      return cryptoState.importedKeysJson;
    },
    get recoveryKeyInputs() {
      return [...recoveryKeyInputs];
    },
    get uiaRequests() {
      return [...uiaRequests];
    },
    get uiaRequestCount() {
      return cryptoState.uiaRequestCount;
    },
    get pendingUIARequests() {
      return cryptoState.pendingUIARequests;
    },
    failNextOperation(operation, failure) {
      operationFailures.push({ operation, failure });
    },
    clearOperationFailures() {
      operationFailures.length = 0;
    },
    recordOperation(operation) {
      cryptoCalls.push(operation);
      failNamedOperation(operation);
    },
    queueUIAChallenges(challenges) {
      cryptoState.uiaChallenges.push(...challenges);
    },
    omitNextRecoveryKeyEncoding() {
      cryptoState.omitRecoveryKeyEncoding = true;
    },
    deferNextUIARequest() {
      cryptoState.deferredUIARequest = new Promise<void>((resolve) => {
        cryptoState.releaseDeferredUIARequest = resolve;
      });
    },
    releaseDeferredUIARequest() {
      cryptoState.releaseDeferredUIARequest?.();
      cryptoState.releaseDeferredUIARequest = undefined;
    },
    setRoomSummaryResponse(roomIdOrAlias, response) {
      roomSummaryResponses.set(roomIdOrAlias, response);
    },
    setThirdPartyProtocolsResponse(response) {
      thirdPartyProtocolsResponse = response;
    },
    setExportedRoomKeysJson(keysJson) {
      cryptoState.exportedRoomKeysJson = keysJson;
    },
    setKeyBackupInfo(info) {
      cryptoState.keyBackupInfo = info;
    },
    setActiveSessionBackupVersion(version) {
      cryptoState.activeSessionBackupVersion = version;
    },
    setKeyBackupTrust(trust) {
      cryptoState.keyBackupTrust = trust;
    },
    queueDecryption(eventId, clear, failureCode) {
      fakeCrypto.queueDecryption(eventId, clear, failureCode);
    },
    async decryptEvent(eventId) {
      return decryptKnownEvent(eventId);
    },
    getCalls() {
      return [...calls];
    },
    sentEvents() {
      return sentEventLog.map((event) => ({
        roomId: event.roomId,
        type: event.type,
        content: JSON.parse(JSON.stringify(event.content)) as Record<string, unknown>,
      }));
    },
    async emitRTCNotification(input) {
      const room = client.getRoom(input.roomId);
      if (!room) throw new Error(`Unknown room ${input.roomId}`);
      const relationType = input.relationType ?? 'm.reference';
      const eventType = input.eventType ?? 'org.matrix.msc4075.rtc.notification';
      const notificationContent: Record<string, unknown> = {
        'm.mentions': {
          ...(input.mentions?.room !== undefined ? { room: input.mentions.room } : {}),
          ...(input.mentions?.userIds !== undefined
            ? { user_ids: [...input.mentions.userIds] }
            : {}),
        },
        notification_type: input.notificationType,
        sender_ts: input.senderTs,
        lifetime: input.lifetime,
        ...(input.intent !== undefined ? { 'm.call.intent': input.intent } : {}),
      };
      const relation = { rel_type: relationType, event_id: input.refEventId };
      const encrypted = input.encrypted === true;
      const wireContent = encrypted
        ? {
            algorithm: 'm.megolm.v1.aes-sha2',
            ciphertext: `fake:${input.eventId}`,
            device_id: 'CURRENTDEV',
            sender_key: 'fake-sender-key',
            session_id: 'fake-session',
            'm.relates_to': relation,
          }
        : {
            ...notificationContent,
            'm.relates_to': relation,
          };
      const event = new MatrixEvent({
        type: encrypted ? 'm.room.encrypted' : eventType,
        sender: input.sender,
        room_id: input.roomId,
        event_id: input.eventId,
        origin_server_ts: input.timestamp ?? input.senderTs,
        content: wireContent,
      });
      rtcNotificationEvents.set(input.eventId, event);
      knownEvents.set(
        input.eventId,
        JSON.parse(JSON.stringify(event.event)) as Record<string, unknown>
      );
      if (encrypted) {
        rtcNotificationClears.set(input.eventId, { type: eventType, content: notificationContent });
        fakeCrypto.markPendingDecryption(input.eventId);
      }
      try {
        room.getLiveTimeline().addEvent(event, { toStartOfTimeline: false, addToState: false });
      } catch {
        // Timeline may reject duplicates in some setups; emission below still exercises listeners.
      }
      client.emit(RoomEvent.Timeline, event, room, false, false, {
        timeline: room.getLiveTimeline(),
        liveEvent: input.live !== false,
      });
      return input.eventId;
    },
    async resolveRTCNotificationDecryption(eventId, outcome) {
      const event = rtcNotificationEvents.get(eventId);
      if (!event) throw new Error(`Unknown RTC notification ${eventId}`);
      const clear = rtcNotificationClears.get(eventId);
      if (outcome === 'success') {
        if (!clear) throw new Error(`No clear content for ${eventId}`);
        fakeCrypto.queueDecryption(eventId, clear);
      } else {
        fakeCrypto.queueDecryption(
          eventId,
          undefined,
          'MEGOLM_UNKNOWN_INBOUND_SESSION_ID' as CoreDecryptionFailureCode
        );
      }
      if (!event.isEncrypted()) return;
      if (event.isBeingDecrypted()) {
        await event.getDecryptionPromise();
        return;
      }
      if (event.shouldAttemptDecryption() || event.isDecryptionFailure()) {
        await event.attemptDecryption(fakeCrypto.crypto as never);
        client.emit(MatrixEventEvent.Decrypted, event);
      }
    },
    async applyFixture(fixture) {
      if (fixture.devices) devices = fixture.devices;
      if (fixture.threepids !== undefined) threepids = fixture.threepids;
      if (fixture.notifications !== undefined) notifications = fixture.notifications;
      await (fixture.rooms ?? []).reduce(async (previous, item) => {
        await previous;
        await applyRoom(item);
      }, Promise.resolve());
      publishDirectRooms();
      const overrideRules = fixture.rooms
        .filter((item) => item.notificationMode && item.notificationMode !== 'all')
        .map((item) => ({
          rule_id: item.roomId,
          enabled: true,
          actions: item.notificationMode === 'mute' ? [] : ['highlight'],
          conditions: [{ kind: 'event_match', key: 'room_id', pattern: item.roomId }],
        }));
      if (overrideRules.length > 0) {
        const event = new MatrixEvent({
          type: 'm.push_rules',
          content: { global: { override: overrideRules } },
        });
        client.store.storeAccountDataEvents([event]);
        client.emit(ClientEvent.AccountData, event);
      }
      (fixture.presence ?? []).forEach((item) => {
        const user = client.store.getUser(item.userId) ?? User.createUser(item.userId, client);
        const event = new MatrixEvent({
          type: 'm.presence',
          content: {
            presence: item.status,
            ...(item.displayName !== undefined ? { displayname: item.displayName } : {}),
            ...(item.avatarUrl !== undefined ? { avatar_url: item.avatarUrl } : {}),
            ...(item.statusMessage !== undefined ? { status_msg: item.statusMessage } : {}),
            ...(item.active !== undefined ? { currently_active: item.active } : {}),
            ...(item.lastActiveTs !== undefined
              ? { last_active_ago: Math.max(0, Date.now() - item.lastActiveTs) }
              : {}),
          },
        });
        // The SDK can emit user events before the new user reaches its store.
        user.setPresenceEvent(event);
        client.store.storeUser(user);
        client.emit(ClientEvent.Event, event);
      });
    },
  };
}
