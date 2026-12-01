import { describe, expectTypeOf, it } from 'vitest';
import type {
  BackupModule,
  CallWidgetDelayedSendResult,
  CallWidgetDriverPort,
  CallWidgetErrorView,
  CallWidgetFeedItem,
  CallWidgetFeedView,
  CallWidgetLaunch,
  CallWidgetMatrixErrorView,
  CallWidgetOpenIdUpdate,
  CallWidgetRelationsView,
  CallWidgetRoomEventView,
  CallWidgetSendResult,
  CallWidgetSession,
  CallWidgetTheme,
  CallWidgetToDeviceEventView,
  CallWidgetUserDirectoryView,
  CallWidgetUserView,
  CallWidgetView,
  CallsModule,
  CoreCapabilities,
  CoreError,
  CoreResult,
  CryptoModule,
  EventId,
  HarrierCore,
  IncomingCallView,
  OwnProfileUpdate,
  RTCNotificationTypeView,
  RoomId,
  RoomSummaryView,
  RoomView,
  ThreepidMediumView,
  ThreepidView,
  TimelineItem,
  TimelineModule,
  TimelineSourceView,
  MatrixEventView,
  TimelineEventSourceView,
  TimelineRelationView,
  ReactionEventView,
  ReactionCountView,
  NotificationView,
  DecryptionFailureCode,
  UIAAuthDict,
  UIAChallengeView,
  UIAFlowView,
  VerificationSetupInput,
  VerificationSetupOperationView,
  TimelineRangePage,
  TimelineRangeQuery,
  UserId,
} from './index';

describe('public contract consumer', () => {
  it('exposes required room activity and optional room version snapshots', () => {
    expectTypeOf<RoomSummaryView['lastActiveTimestamp']>().toEqualTypeOf<number>();
    expectTypeOf<RoomView['lastActiveTimestamp']>().toEqualTypeOf<number>();
    expectTypeOf<RoomView['roomVersion']>().toEqualTypeOf<string | undefined>();
  });

  it('exposes the root interface and timeline item union without SDK types', () => {
    expectTypeOf<HarrierCore['capabilities']>().toMatchTypeOf<{ calls: boolean }>();
    expectTypeOf<TimelineItem['kind']>().toEqualTypeOf<
      'message' | 'sticker' | 'state' | 'encrypted' | 'redacted' | 'unsupported'
    >();
  });

  it('exposes crypto capability and key-management commands without SDK handles', () => {
    expectTypeOf<CoreCapabilities['crypto']>().toEqualTypeOf<boolean>();
    expectTypeOf<CryptoModule['exportRoomKeys']>().returns.toEqualTypeOf<
      Promise<CoreResult<string>>
    >();
    expectTypeOf<CryptoModule['importRoomKeys']>().returns.toEqualTypeOf<
      Promise<CoreResult<void>>
    >();
    expectTypeOf<BackupModule['reset']>().returns.toEqualTypeOf<Promise<CoreResult<void>>>();
    expectTypeOf<CryptoModule['setupVerification']>().returns.toEqualTypeOf<
      Promise<CoreResult<VerificationSetupOperationView>>
    >();
    expectTypeOf<CryptoModule['submitSetupAuth']>().returns.toEqualTypeOf<
      Promise<CoreResult<VerificationSetupOperationView>>
    >();
    expectTypeOf<CryptoModule['cancelSetup']>().returns.toEqualTypeOf<Promise<CoreResult<void>>>();
    expectTypeOf<keyof CryptoModule>().toEqualTypeOf<
      | 'devices'
      | 'verification'
      | 'backup'
      | 'exportRoomKeys'
      | 'importRoomKeys'
      | 'refreshDevices'
      | 'trust'
      | 'unverifiedCount'
      | 'renameDevice'
      | 'deleteDevices'
      | 'setupVerification'
      | 'submitSetupAuth'
      | 'cancelSetup'
    >();
  });

  it('exposes plain source, relation, reaction and notification DTOs', () => {
    expectTypeOf<MatrixEventView['content']>().toEqualTypeOf<{
      [key: string]: import('./views').JsonValue;
    }>();
    expectTypeOf<TimelineEventSourceView['original']>().toEqualTypeOf<MatrixEventView>();
    expectTypeOf<TimelineSourceView['edits']>().toEqualTypeOf<readonly TimelineEventSourceView[]>();
    expectTypeOf<TimelineRelationView['relType']>().toEqualTypeOf<string>();
    expectTypeOf<ReactionEventView['eventId']>().toEqualTypeOf<string>();
    expectTypeOf<ReactionCountView['events']>().toEqualTypeOf<readonly ReactionEventView[]>();
    expectTypeOf<NotificationView['event']['unsigned']>().toEqualTypeOf<
      { [key: string]: import('./views').JsonValue } | undefined
    >();
    expectTypeOf<NotificationView['timelineItem']>().toEqualTypeOf<TimelineItem | null>();
    expectTypeOf<DecryptionFailureCode>().toEqualTypeOf<
      | 'MEGOLM_UNKNOWN_INBOUND_SESSION_ID'
      | 'MEGOLM_KEY_WITHHELD'
      | 'MEGOLM_KEY_WITHHELD_FOR_UNVERIFIED_DEVICE'
      | 'OLM_UNKNOWN_MESSAGE_INDEX'
      | 'HISTORICAL_MESSAGE_NO_KEY_BACKUP'
      | 'HISTORICAL_MESSAGE_BACKUP_UNCONFIGURED'
      | 'HISTORICAL_MESSAGE_WORKING_BACKUP'
      | 'HISTORICAL_MESSAGE_USER_NOT_JOINED'
      | 'SENDER_IDENTITY_PREVIOUSLY_VERIFIED'
      | 'UNSIGNED_SENDER_DEVICE'
      | 'UNKNOWN_SENDER_DEVICE'
      | 'UNKNOWN_ERROR'
    >();
  });

  it('exposes observable event lookup and source through the timeline module', () => {
    expectTypeOf<TimelineModule['source']>().toEqualTypeOf<
      (
        roomId: string,
        eventId: string
      ) => Promise<import('./core').CoreResult<TimelineSourceView | null>>
    >();
    expectTypeOf<TimelineModule['observeEvent']>().toEqualTypeOf<
      (
        roomId: string,
        eventId: string
      ) => import('./snapshot').SnapshotStore<TimelineItem | null | undefined>
    >();
  });

  it('allows reactions on every shared timeline item variant but readBy only on messages', () => {
    expectTypeOf<Extract<TimelineItem, { kind: 'sticker' }>['reactions']>().toEqualTypeOf<
      readonly ReactionCountView[] | undefined
    >();
    expectTypeOf<Extract<TimelineItem, { kind: 'encrypted' }>['reactions']>().toEqualTypeOf<
      readonly ReactionCountView[] | undefined
    >();
    expectTypeOf<Extract<TimelineItem, { kind: 'redacted' }>['reactions']>().toEqualTypeOf<
      readonly ReactionCountView[] | undefined
    >();
    expectTypeOf<Extract<TimelineItem, { kind: 'message' }>['readBy']>().toEqualTypeOf<
      readonly string[] | undefined
    >();
    expectTypeOf<
      'readBy' extends keyof Extract<TimelineItem, { kind: 'sticker' }> ? true : false
    >().toEqualTypeOf<false>();
  });

  it('exposes resumable verification setup as plain readonly views', () => {
    expectTypeOf<VerificationSetupInput>().toEqualTypeOf<{
      readonly mode: 'enable' | 'reset';
      readonly passphrase?: string;
    }>();
    expectTypeOf<VerificationSetupOperationView['phase']>().toEqualTypeOf<'uia' | 'complete'>();
    expectTypeOf<UIAFlowView['stages']>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<UIAChallengeView['completed']>().toEqualTypeOf<readonly string[] | undefined>();
    expectTypeOf<UIAChallengeView['flows']>().toEqualTypeOf<readonly UIAFlowView[] | undefined>();
    expectTypeOf<UIAChallengeView['params']>().toEqualTypeOf<
      Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined
    >();
    expectTypeOf<UIAAuthDict>().toEqualTypeOf<{
      readonly type?: string;
      readonly session?: string;
      readonly [key: string]: unknown;
    }>();
  });

  it('exposes timeline range and confirmed redaction signatures without SDK types', () => {
    expectTypeOf<HarrierCore['timeline']['eventsRange']>().toEqualTypeOf<
      (roomId: RoomId, query: TimelineRangeQuery) => Promise<CoreResult<TimelineRangePage>>
    >();
    expectTypeOf<HarrierCore['send']['redactConfirmed']>().toEqualTypeOf<
      (roomId: RoomId, eventId: EventId, reason?: string) => Promise<CoreResult<string>>
    >();
    expectTypeOf<HarrierCore['rooms']['createDm']>().toEqualTypeOf<
      (params: {
        readonly userIds: readonly UserId[];
        readonly encrypted: boolean;
        readonly version?: string;
      }) => Promise<CoreResult<RoomId>>
    >();
  });

  it('exposes own profile updates and homeserver 3PID views', () => {
    expectTypeOf<ThreepidMediumView>().toEqualTypeOf<'email' | 'msisdn'>();
    expectTypeOf<OwnProfileUpdate['avatarUrl']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<ThreepidView['validatedAt']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<ThreepidView['addedAt']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<ThreepidView['bound']>().toEqualTypeOf<boolean | undefined>();
  });

  it('exposes calls module with real snapshots, incoming view and commands', () => {
    expectTypeOf<RTCNotificationTypeView>().toEqualTypeOf<'ring' | 'notification'>();
    expectTypeOf<IncomingCallView['roomId']>().toEqualTypeOf<string>();
    expectTypeOf<IncomingCallView['sender']>().toEqualTypeOf<string>();
    expectTypeOf<IncomingCallView['senderTs']>().toEqualTypeOf<number>();
    expectTypeOf<IncomingCallView['lifetime']>().toEqualTypeOf<number>();
    expectTypeOf<IncomingCallView['intent']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<IncomingCallView['notificationType']>().toEqualTypeOf<RTCNotificationTypeView>();
    expectTypeOf<IncomingCallView['refEventId']>().toEqualTypeOf<string>();
    expectTypeOf<keyof IncomingCallView>().toEqualTypeOf<
      'roomId' | 'sender' | 'senderTs' | 'lifetime' | 'intent' | 'notificationType' | 'refEventId'
    >();

    expectTypeOf<CallsModule['active']>().toEqualTypeOf<
      import('./snapshot').SnapshotStore<readonly import('./views').CallView[]>
    >();
    expectTypeOf<CallsModule['incoming']>().toEqualTypeOf<
      import('./snapshot').SnapshotStore<IncomingCallView | null>
    >();
    expectTypeOf<CallsModule['session']>().toEqualTypeOf<
      (roomId: string) => import('./snapshot').SnapshotStore<import('./views').CallView | null>
    >();
    expectTypeOf<CallsModule['decline']>().toEqualTypeOf<
      (roomId: string, refEventId: string) => Promise<CoreResult<void>>
    >();
    expectTypeOf<CallsModule['dismissIncoming']>().toEqualTypeOf<
      (refEventId: string) => Promise<CoreResult<void>>
    >();
    expectTypeOf<HarrierCore['calls']>().toEqualTypeOf<CallsModule | undefined>();
  });

  it('exposes widget session/port/feed views without SDK or widget-api types', () => {
    expectTypeOf<CallWidgetTheme>().toEqualTypeOf<'light' | 'dark'>();
    expectTypeOf<CallWidgetLaunch>().toEqualTypeOf<{
      readonly roomId: string;
      readonly video: boolean;
      readonly theme: CallWidgetTheme;
      readonly entryUrl: string;
    }>();
    expectTypeOf<CallWidgetView['id']>().toEqualTypeOf<string>();
    expectTypeOf<CallWidgetView['name']>().toEqualTypeOf<'Call'>();
    expectTypeOf<CallWidgetView['type']>().toEqualTypeOf<'m.call'>();
    expectTypeOf<CallWidgetView['waitForIframeLoad']>().toEqualTypeOf<false>();
    expectTypeOf<CallWidgetFeedItem['kind']>().toEqualTypeOf<'timeline' | 'state' | 'to-device'>();
    expectTypeOf<CallWidgetFeedView['readMarkers']>().toEqualTypeOf<
      Readonly<Record<string, string>>
    >();
    expectTypeOf<CallWidgetSession['feed']>().toEqualTypeOf<
      import('./snapshot').SnapshotStore<CallWidgetFeedView>
    >();
    expectTypeOf<CallWidgetSession['driver']>().toEqualTypeOf<CallWidgetDriverPort>();
    expectTypeOf<CallWidgetSession['acknowledgeFeed']>().toEqualTypeOf<
      (keys: readonly string[]) => void
    >();
    expectTypeOf<CallWidgetSession['dispose']>().toEqualTypeOf<() => void>();
    expectTypeOf<CallsModule['openWidget']>().toEqualTypeOf<
      (input: CallWidgetLaunch) => CoreResult<CallWidgetSession>
    >();
    expectTypeOf<keyof CallsModule>().toEqualTypeOf<
      'active' | 'incoming' | 'session' | 'openWidget' | 'decline' | 'dismissIncoming'
    >();
    expectTypeOf<CallWidgetDriverPort['getKnownRooms']>().toEqualTypeOf<
      () => CoreResult<readonly string[]>
    >();
    expectTypeOf<CallWidgetDriverPort['processError']>().toEqualTypeOf<
      (error: CoreError) => CallWidgetErrorView | undefined
    >();
    expectTypeOf<
      'navigate' extends keyof CallWidgetDriverPort ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<
      'getTurnServers' extends keyof CallWidgetDriverPort ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<
      'readRoomEvents' extends keyof CallWidgetDriverPort ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<
      'readStateEvents' extends keyof CallWidgetDriverPort ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<CallWidgetSendResult>().toEqualTypeOf<{
      readonly roomId: string;
      readonly eventId: string;
    }>();
    expectTypeOf<CallWidgetDelayedSendResult>().toEqualTypeOf<{
      readonly roomId: string;
      readonly delayId: string;
    }>();
    expectTypeOf<CallWidgetRelationsView['chunk']>().toEqualTypeOf<
      readonly CallWidgetRoomEventView[]
    >();
    expectTypeOf<CallWidgetUserDirectoryView['results']>().toEqualTypeOf<
      readonly CallWidgetUserView[]
    >();
    expectTypeOf<CallWidgetOpenIdUpdate['state']>().toEqualTypeOf<
      'allowed' | 'blocked' | 'request'
    >();
    expectTypeOf<CallWidgetMatrixErrorView['httpStatus']>().toEqualTypeOf<number>();
    expectTypeOf<CallWidgetToDeviceEventView>().toEqualTypeOf<{
      readonly sender: string;
      readonly type: string;
      readonly content: { [key: string]: import('./views').JsonValue };
    }>();
  });
});

describe('raw SDK access is absent from the public root', () => {
  it('has no raw client, room or event handles', () => {
    expectTypeOf<keyof HarrierCore>().toEqualTypeOf<
      | 'capabilities'
      | 'auth'
      | 'rooms'
      | 'timeline'
      | 'presence'
      | 'crypto'
      | 'notifications'
      | 'media'
      | 'calls'
      | 'send'
      | 'uploads'
    >();
  });
});
