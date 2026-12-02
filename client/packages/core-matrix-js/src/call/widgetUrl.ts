import {
  CoreError,
  type CallWidgetLaunch,
  type CallWidgetView,
  type CoreResult,
} from '@harrier/core';
import { EventType, type MatrixClient } from 'matrix-js-sdk';

const directRoomIds = (client: MatrixClient): Set<string> => {
  const content = client.getAccountData(EventType.Direct)?.getContent<Record<string, unknown>>();
  const ids = new Set<string>();
  Object.values(content ?? {}).forEach((rooms) => {
    if (Array.isArray(rooms)) rooms.forEach((id) => typeof id === 'string' && ids.add(id));
  });
  return ids;
};

type ElementCallIntent =
  | 'start_call_voice'
  | 'start_call'
  | 'join_existing_voice'
  | 'join_existing'
  | 'start_call_dm_voice'
  | 'start_call_dm'
  | 'join_existing_dm_voice'
  | 'join_existing_dm';

const getIntent = (direct: boolean, ongoing: boolean, video: boolean): ElementCallIntent => {
  if (direct && ongoing) return video ? 'join_existing_dm' : 'join_existing_dm_voice';
  if (direct) return video ? 'start_call_dm' : 'start_call_dm_voice';
  if (ongoing) return video ? 'join_existing' : 'join_existing_voice';
  return video ? 'start_call' : 'start_call_voice';
};

const startingCall = (intent: ElementCallIntent): boolean =>
  intent === 'start_call_dm' ||
  intent === 'start_call_dm_voice' ||
  intent === 'start_call' ||
  intent === 'start_call_voice';

const dmCall = (intent: ElementCallIntent): boolean =>
  intent === 'join_existing_dm' ||
  intent === 'join_existing_dm_voice' ||
  intent === 'start_call_dm' ||
  intent === 'start_call_dm_voice';

const invalid = (message: string): CoreResult<never> => ({
  ok: false,
  error: new CoreError('invalid-request', message),
});

const notFound = (message: string): CoreResult<never> => ({
  ok: false,
  error: new CoreError('not-found', message),
});

export const buildCallWidget = (
  client: MatrixClient,
  input: CallWidgetLaunch
): CoreResult<CallWidgetView> => {
  const room = client.getRoom(input.roomId);
  if (!room) return notFound(`Room not found: ${input.roomId}`);

  let entry: URL;
  try {
    entry = new URL(input.entryUrl);
  } catch {
    return invalid('Invalid widget entry URL');
  }
  if (entry.protocol !== 'http:' && entry.protocol !== 'https:') {
    return invalid('Invalid widget entry URL');
  }

  const userId = client.getSafeUserId?.() ?? client.getUserId?.();
  if (typeof userId !== 'string' || userId.length === 0) {
    return invalid('Missing user identity');
  }
  const deviceId = client.getDeviceId?.();
  if (typeof deviceId !== 'string' || deviceId.length === 0) {
    return invalid('Missing device identity');
  }

  const direct = directRoomIds(client).has(room.roomId);
  const manager = client.matrixRTC;
  const session = manager?.getRoomSession?.(room) ?? manager?.getActiveRoomSession?.(room);
  const ongoing = (session?.memberships?.length ?? 0) > 0;
  const intent = getIntent(direct, ongoing, input.video === true);
  const perParticipantE2EE = room.hasEncryptionStateEvent().toString();
  const callRoom = room.isCallRoom?.() === true;
  const { baseUrl } = client;

  const url = new URL(input.entryUrl);
  const params = url.searchParams;
  params.set('widgetId', 'call-embed');
  params.set('parentUrl', entry.origin);
  params.set('baseUrl', baseUrl);
  params.set('roomId', room.roomId);
  params.set('userId', userId);
  params.set('deviceId', deviceId);
  params.set('intent', intent);
  params.set('skipLobby', 'true');
  params.set('confineToRoom', 'true');
  params.set('appPrompt', 'false');
  params.set('perParticipantE2EE', perParticipantE2EE);
  params.set('lang', 'en-EN');
  params.set('theme', input.theme);
  params.set('header', 'none');
  if (!callRoom && startingCall(intent)) {
    params.set('sendNotificationType', dmCall(intent) ? 'ring' : 'notification');
  }

  return {
    ok: true,
    value: {
      id: 'call-embed',
      creatorUserId: userId,
      name: 'Call',
      type: 'm.call',
      url: url.href,
      waitForIframeLoad: false,
      data: {},
    },
  };
};
