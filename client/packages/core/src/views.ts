export type RoomId = string;
export type EventId = string;
export type UserId = string;
export type Timestamp = number;

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export type Membership = 'join' | 'invite' | 'leave' | 'ban' | 'knock';

export type SendStatus = 'sending' | 'sent' | 'failed';

export type DecryptionFailureCode =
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
  | 'UNKNOWN_ERROR';

export type DecryptionFailureReason = 'missing-keys' | 'unknown-device' | 'unknown';

export type MatrixEventView = {
  readonly event_id: string;
  readonly room_id?: string;
  readonly sender: string;
  readonly type: string;
  readonly content: JsonObject;
  readonly origin_server_ts?: number;
  readonly state_key?: string;
  readonly unsigned?: JsonObject;
};

export type TimelineEventSourceView = {
  readonly original: MatrixEventView;
  readonly effective: MatrixEventView;
};

export type TimelineSourceView = {
  readonly event: TimelineEventSourceView;
  readonly edits: readonly TimelineEventSourceView[];
};

export type TimelineRelationView = {
  readonly relType: string;
  readonly eventId?: EventId;
  readonly key?: string;
  readonly inReplyTo?: EventId;
};

export type ReactionEventView = {
  readonly eventId: EventId;
  readonly sender: UserId;
  readonly key: string;
  readonly shortcode?: string;
};

export type SessionView = {
  readonly userId: UserId;
  readonly deviceId: string;
  readonly ready: boolean;
};

export type SyncPhase = 'idle' | 'syncing' | 'prepared' | 'error' | 'stopped';

export type SyncView = {
  readonly phase: SyncPhase;
  readonly error?: string;
};

export type UnreadCountView = {
  readonly total: number;
  readonly highlight: number;
};

export type NotificationMode = 'all' | 'mentions' | 'mute';

export type RoomSummaryView = {
  readonly roomId: RoomId;
  readonly name: string;
  readonly lastActiveTimestamp: Timestamp;
  readonly membership: Membership;
  readonly isDirect: boolean;
  readonly isSpace: boolean;
  readonly roomType?: string;
  readonly unread?: UnreadCountView;
  readonly notificationMode?: NotificationMode;
};

export type FederatedRoomSummaryView = {
  readonly roomId: RoomId;
  readonly name?: string;
  readonly avatarMxc?: string;
  readonly topic?: string;
  readonly joinedMembers?: number;
  readonly roomType?: string;
  readonly membership?: Membership;
  readonly roomVersion?: string;
  readonly encryption?: string;
};

export type RoomAliasesView = {
  readonly canonical?: string;
  readonly alternatives: readonly string[];
  readonly local: readonly string[];
};

export type RoomView = RoomSummaryView & {
  readonly topic?: string;
  readonly encrypted: boolean;
  readonly guestCanJoin?: boolean;
  readonly memberCount?: number;
  readonly historyVisibility?: string;
  readonly joinRule?: string;
  readonly joinRuleContent?: JsonObject;
  readonly roomType?: string;
  readonly roomVersion?: string;
  readonly canonicalAlias?: string;
  readonly dmUserId?: string;
  readonly avatarMxc?: string;
  readonly dmAvatarMxc?: string;
  readonly viaServers: readonly string[];
  readonly spaceChildren: readonly string[];
};

export type MemberView = {
  readonly userId: UserId;
  readonly displayName: string;
  readonly rawDisplayName?: string;
  readonly membership: Membership;
  readonly avatarMxc?: string;
  readonly powerLevel: number;
  readonly joinedAt?: Timestamp;
  readonly leftBySelf?: boolean;
};

export type MessageAttachmentKind = 'image' | 'video' | 'audio' | 'file' | 'location';

export type MessageAttachmentView = {
  readonly kind: MessageAttachmentKind;
  readonly mxcUrl?: string;
  readonly filename?: string;
  readonly mimetype?: string;
  readonly size?: number;
  readonly width?: number;
  readonly height?: number;
  readonly duration?: number;
  readonly geoUri?: string;
};

export type MessageContentView = {
  readonly msgtype: string;
  readonly body: string;
  readonly formattedBody?: string;
  readonly format?: string;
  readonly attachment?: MessageAttachmentView;
  readonly raw: JsonObject;
};

export type ReactionCountView = {
  readonly key: string;
  readonly count: number;
  readonly senders: readonly UserId[];
  readonly shortcode?: string;
  readonly events: readonly ReactionEventView[];
};

type TimelineBase = {
  readonly eventId: EventId;
  readonly roomId: RoomId;
  readonly sender: UserId;
  readonly timestamp: Timestamp;
  readonly eventType: string;
  readonly preview: string;
  readonly relation?: TimelineRelationView;
  readonly reactions?: readonly ReactionCountView[];
};

export type TimelineItem =
  | (TimelineBase & {
      readonly kind: 'message';
      readonly content: MessageContentView;
      readonly status: SendStatus;
      readonly localId?: string;
      readonly edited?: boolean;
      readonly editEventId?: EventId;
      readonly replyTo?: EventId;
      readonly readBy?: readonly UserId[];
      readonly threadRoot?: EventId;
    })
  | (TimelineBase & {
      readonly kind: 'sticker';
      readonly content: JsonObject;
    })
  | (TimelineBase & {
      readonly kind: 'state';
      readonly stateKey: string;
      readonly content: JsonObject;
      readonly prevContent?: JsonObject;
    })
  | (TimelineBase & {
      readonly kind: 'encrypted';
      readonly content: JsonObject;
      readonly failure?: DecryptionFailureReason;
      readonly failureCode?: DecryptionFailureCode;
    })
  | (TimelineBase & {
      readonly kind: 'redacted';
      readonly redactionReason?: string;
      readonly redactionEventId?: EventId;
    })
  | (TimelineBase & {
      readonly kind: 'unsupported';
      readonly content: JsonObject;
    });

export type TimelineView = {
  readonly roomId: RoomId;
  readonly items: readonly TimelineItem[];
  readonly hasBackwardHistory: boolean;
  readonly readUpTo?: EventId;
  /** Index of the first displayed item after the own read receipt, when its target is loaded. */
  readonly unreadStartIndex?: number;
  readonly focusedEventId?: EventId;
};

export type TimelineRangeEventView = {
  readonly eventId: EventId;
  readonly roomId: RoomId;
  readonly sender: UserId;
  readonly type: string;
  readonly content: JsonObject;
  readonly timestamp?: Timestamp;
  readonly stateKey?: string;
  readonly redacted: boolean;
};

export type TimelineRangeQuery =
  | {
      readonly timestamp: Timestamp;
      readonly limit?: number;
      readonly token?: never;
    }
  | {
      readonly token: string;
      readonly limit?: number;
      readonly timestamp?: never;
    };

export type TimelineRangePage = {
  readonly events: readonly TimelineRangeEventView[];
  readonly nextToken?: string;
};

export type ServerDiscoveryView = {
  readonly 'm.homeserver': { readonly base_url: string };
  readonly [key: string]: unknown;
};

export type IdentityProviderView = {
  readonly id?: string;
  readonly name?: string;
  readonly icon?: string;
  readonly brand?: string;
};

export type LoginFlowView = {
  readonly type: string;
  readonly identity_providers?: readonly IdentityProviderView[];
};

export type LoginFlowsView = {
  readonly flows: readonly LoginFlowView[];
};

export type LoginRequestView = {
  readonly type?: string;
  readonly [key: string]: unknown;
};

export type LoginResponseView = {
  readonly accessToken: string;
  readonly deviceId: string;
  readonly userId: string;
};

export type RegisterResponseView = {
  readonly userId: string;
  readonly accessToken?: string;
  readonly deviceId?: string;
};

export type RequestTokenView = {
  readonly sid: string;
  readonly submitUrl?: string;
};

export type RegistrationResultView = {
  readonly auth?: JsonObject;
  readonly response?: RegisterResponseView;
};

export type PasswordResetResultView = {
  readonly auth?: JsonObject;
  readonly response?: JsonObject;
};

export type SsoActionView = 'login' | 'register';

export type AuthMetadataView = {
  readonly issuer?: string;
  readonly account_management_uri?: string;
  readonly account_management_actions_supported?: Readonly<Record<string, unknown>>;
  readonly [key: string]: unknown;
};

export type ThreepidMediumView = 'email' | 'msisdn';

export type ThreepidView = {
  readonly medium: ThreepidMediumView;
  readonly address: string;
  readonly validatedAt?: Timestamp;
  readonly addedAt?: Timestamp;
  readonly bound?: boolean;
};

export type CapabilitiesView = {
  readonly 'm.room_versions'?: {
    readonly default?: string;
    readonly available?: Readonly<Record<string, unknown>>;
  };
  readonly 'm.change_password'?: { readonly enabled?: boolean };
  readonly 'm.set_avatar_url'?: { readonly enabled?: boolean };
  readonly 'm.set_displayname'?: { readonly enabled?: boolean };
  readonly [key: string]: unknown;
};

export type MediaConfigView = {
  readonly maxUploadSize?: number;
};

export type MediaResizeMethod = 'crop' | 'scale';

export type EncryptedAttachmentView = {
  readonly url: string;
  readonly key: JsonObject | string;
  readonly iv: string;
  readonly hashes?: Readonly<Record<string, string>>;
  readonly name?: string;
  readonly type?: string;
};

export type MediaRef = {
  readonly mxcUrl: string;
  readonly encrypted?: EncryptedAttachmentView;
  readonly mimeType?: string;
  readonly width?: number;
  readonly height?: number;
  readonly resizeMethod?: MediaResizeMethod;
};

export type MediaSourceView =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'blob'; readonly blob: Blob };

export type UrlPreviewView = {
  readonly siteName?: string;
  readonly title?: string;
  readonly description?: string;
  readonly image?: MediaRef;
};

export type NotificationView = {
  readonly id: string;
  readonly roomId: string;
  readonly eventId?: string;
  readonly senderId?: string;
  readonly type: string;
  readonly content: JsonObject;
  readonly event: MatrixEventView & {
    readonly origin_server_ts: number;
  };
  readonly timelineItem: TimelineItem | null;
  readonly timestamp: number;
  readonly read: boolean;
};

export type NotificationPageView = {
  readonly items: readonly NotificationView[];
  readonly nextToken?: string;
};

export type MessageSearchEventView = {
  readonly event_id: string;
  readonly room_id: string;
  readonly sender: string;
  readonly type: string;
  readonly content: JsonObject;
  readonly origin_server_ts: number;
  readonly unsigned?: {
    readonly redacted_because?: { readonly content?: { readonly reason?: string } };
  };
};

export type MessageSearchContextView = {
  readonly start?: string;
  readonly end?: string;
  readonly events_before?: readonly MessageSearchEventView[];
  readonly events_after?: readonly MessageSearchEventView[];
};

export type MessageSearchItemView = {
  readonly rank: number;
  readonly event: MessageSearchEventView;
  readonly context: MessageSearchContextView;
};

export type MessageSearchGroupView = {
  readonly roomId: string;
  readonly items: readonly MessageSearchItemView[];
};

export type MessageSearchResultView = {
  readonly nextToken?: string;
  readonly highlights: readonly string[];
  readonly groups: readonly MessageSearchGroupView[];
};

export type MessageSearchParamsView = {
  readonly term?: string;
  readonly order?: 'recent' | 'rank';
  readonly rooms?: readonly string[];
  readonly senders?: readonly string[];
};

export type RoomNotificationModeView = 'unset' | 'mute' | 'special' | 'all';

export type NotificationPreferencesView = {
  readonly mute: readonly string[];
  readonly specialMessages: readonly string[];
  readonly allMessages: readonly string[];
};

export type BackupTrustView = {
  readonly trusted: boolean;
  readonly matchesDecryptionKey: boolean;
};

export type BackupStatusView = {
  readonly enabled: boolean;
  readonly version?: string;
  readonly count?: number;
  readonly infoAbsent: boolean;
  readonly sessionsRemaining: number;
  readonly failure?: string;
  readonly trust?: BackupTrustView;
};

export type BackupProgressDataView = {
  readonly downloaded: number;
  readonly successes: number;
  readonly failures: number;
  readonly total: number;
};

export type BackupProgressView =
  | { readonly status: 'idle' }
  | { readonly status: 'fetching' }
  | { readonly status: 'loading'; readonly data: BackupProgressDataView }
  | { readonly status: 'done' };

export type UIAFlowView = {
  readonly stages: readonly string[];
};

export type UIAChallengeView = {
  readonly session?: string;
  readonly completed?: readonly string[];
  readonly flows?: readonly UIAFlowView[];
  readonly params?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly errcode?: string;
  readonly error?: string;
};

export type UIAAuthDict = {
  readonly type?: string;
  readonly session?: string;
  readonly [key: string]: unknown;
};

export type VerificationSetupOperationView =
  | {
      readonly id: string;
      readonly phase: 'uia';
      readonly challenge: UIAChallengeView;
    }
  | {
      readonly id: string;
      readonly phase: 'complete';
      readonly recoveryKey: string;
    };

export type VerificationPhaseView =
  | 'unsent'
  | 'requested'
  | 'ready'
  | 'started'
  | 'cancelled'
  | 'done';

export type SasEmojiView = {
  readonly emoji: string;
  readonly name: string;
};

export type VerificationRequestView = {
  readonly id: string;
  readonly otherUserId: UserId;
  readonly otherDeviceId?: string;
  readonly isSelf: boolean;
  readonly initiatedByMe: boolean;
  readonly hasVerifier: boolean;
  readonly phase: VerificationPhaseView;
  readonly sas?: { readonly emoji: readonly SasEmojiView[] };
};

export type CallParticipantView = {
  readonly userId: UserId;
  readonly deviceId?: string;
  readonly memberId?: string;
  readonly callIntent?: string;
};

export type CallView = {
  readonly roomId: RoomId;
  readonly participants: readonly CallParticipantView[];
};

export type RTCNotificationTypeView = 'ring' | 'notification';

export type IncomingCallView = {
  readonly roomId: RoomId;
  readonly sender: UserId;
  readonly senderTs: Timestamp;
  readonly lifetime: number;
  readonly intent?: string;
  readonly notificationType: RTCNotificationTypeView;
  readonly refEventId: EventId;
};

export type CallWidgetTheme = 'light' | 'dark';

export type CallWidgetLaunch = {
  readonly roomId: RoomId;
  readonly video: boolean;
  readonly theme: CallWidgetTheme;
  /** Query-free absolute URL of the same-origin Element Call entry point. */
  readonly entryUrl: string;
};

export type CallWidgetView = {
  readonly id: string;
  readonly creatorUserId: UserId;
  readonly name: 'Call';
  readonly type: 'm.call';
  readonly url: string;
  readonly waitForIframeLoad: false;
  readonly data: JsonObject;
};

export type CallWidgetRoomEventView = {
  readonly eventId: EventId;
  readonly roomId: RoomId;
  readonly sender: UserId;
  readonly type: string;
  readonly content: JsonObject;
  readonly timestamp: Timestamp;
  readonly stateKey?: string;
  readonly unsigned?: JsonObject;
};

export type CallWidgetToDeviceEventView = {
  readonly sender: UserId;
  readonly type: string;
  readonly content: JsonObject;
};

export type CallWidgetFeedItem =
  | {
      readonly key: string;
      readonly kind: 'timeline';
      readonly event: CallWidgetRoomEventView;
      readonly encrypted: boolean;
      readonly decryption: 'clear' | 'decrypted';
      readonly membership?: Membership;
    }
  | {
      readonly key: string;
      readonly kind: 'state';
      readonly event: CallWidgetRoomEventView;
      readonly membership?: Membership;
    }
  | {
      readonly key: string;
      readonly kind: 'to-device';
      readonly event: CallWidgetToDeviceEventView;
      readonly encrypted: boolean;
      readonly decryption: 'clear' | 'decrypted';
    };

export type CallWidgetFeedView = {
  readonly items: readonly CallWidgetFeedItem[];
  /** Current per-room marker; seeded from the last live event when the widget opens. */
  readonly readMarkers: Readonly<Record<RoomId, EventId>>;
};

export type CallWidgetSendResult = {
  readonly roomId: RoomId;
  readonly eventId: EventId;
};

export type CallWidgetDelayedSendResult = {
  readonly roomId: RoomId;
  readonly delayId: string;
};

export type CallWidgetRelationsView = {
  readonly chunk: readonly CallWidgetRoomEventView[];
  readonly nextBatch?: string;
  readonly prevBatch?: string;
};

export type CallWidgetUserView = {
  readonly userId: UserId;
  readonly displayName?: string;
  readonly avatarUrl?: string;
};

export type CallWidgetUserDirectoryView = {
  readonly limited: boolean;
  readonly results: readonly CallWidgetUserView[];
};

export type CallWidgetOpenIdUpdate = {
  readonly state: 'allowed' | 'blocked' | 'request';
  readonly accessToken?: string;
  readonly expiresIn?: number;
  readonly matrixServerName?: string;
  readonly tokenType?: string;
};

export type CallWidgetMatrixErrorView = {
  readonly httpStatus: number;
  readonly httpHeaders: Readonly<Record<string, string>>;
  readonly url: string;
  readonly response: JsonObject;
};

export type CallWidgetErrorView = {
  readonly matrixApiError?: CallWidgetMatrixErrorView;
};

export type DeviceTrust = 'unknown' | 'unverified' | 'verified' | 'unsupported';

export type DeviceView = {
  readonly deviceId: string;
  readonly displayName?: string;
  readonly lastSeenIp?: string;
  readonly lastSeenTs?: number;
  readonly isCurrent: boolean;
  readonly trust: DeviceTrust;
  readonly ed25519?: string;
};

export type PresenceStatus = 'online' | 'offline' | 'unavailable';

export type UserProfileView = {
  readonly userId: UserId;
  readonly avatarUrl?: string;
  readonly displayName?: string;
};

export type PresenceView = {
  readonly userId: UserId;
  readonly status: PresenceStatus;
  readonly statusMessage?: string;
  readonly active: boolean;
  readonly lastActiveTs?: number;
};

export type UnreadMapEntry = {
  readonly roomId: RoomId;
  readonly unread: UnreadCountView;
};

export type RoomAccountDataEntry = {
  readonly type: string;
  readonly content: JsonObject;
};

export type RoomStateEntry = {
  readonly eventType?: string;
  readonly stateKey: string;
  readonly content: JsonObject;
  readonly eventId?: string;
  readonly sender?: string;
  readonly timestamp?: number;
};

export type PublicRoomView = {
  readonly roomId: RoomId;
  readonly name?: string;
  readonly topic?: string;
  readonly avatarMxc?: string;
  readonly canonicalAlias?: string;
  readonly joinRule?: string;
  readonly roomType?: string;
  readonly joinedMembers: number;
  readonly worldReadable: boolean;
  readonly guestCanJoin: boolean;
};

export type ThirdPartyFieldTypeView = {
  readonly regexp: string;
  readonly placeholder: string;
};

export type ThirdPartyInstanceView = {
  readonly instanceId: string;
  readonly description: string;
  readonly networkId: string;
  readonly icon?: string;
  readonly fields: JsonObject;
};

export type ThirdPartyProtocolView = {
  readonly protocol: string;
  readonly userFields: readonly string[];
  readonly locationFields: readonly string[];
  readonly icon?: string;
  readonly fieldTypes: Readonly<Record<string, ThirdPartyFieldTypeView>>;
  readonly instances: readonly ThirdPartyInstanceView[];
};

export type UploadStatus = 'uploading' | 'done' | 'failed';

export type UploadView = {
  readonly localId: string;
  readonly filename: string;
  readonly status: UploadStatus;
  readonly loaded: number;
  readonly total: number;
  readonly mxc?: string;
  readonly error?: string;
};

export type SendStatusView = {
  readonly localId: string;
  readonly roomId: RoomId;
  readonly status: SendStatus;
  readonly error?: string;
};
