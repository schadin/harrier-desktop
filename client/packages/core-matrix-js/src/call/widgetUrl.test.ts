import { describe, expect, it } from 'vitest';
import type { MatrixClient, Room } from 'matrix-js-sdk';
import { EventType } from 'matrix-js-sdk';
import { buildCallWidget } from './widgetUrl';

type MockRoomOpts = {
  roomId?: string;
  encrypted?: boolean;
  callRoom?: boolean;
};

const makeRoom = (opts: MockRoomOpts = {}): Room =>
  ({
    roomId: opts.roomId ?? '!room:example.org',
    hasEncryptionStateEvent: () => opts.encrypted === true,
    isCallRoom: () => opts.callRoom === true,
  } as unknown as Room);

type MockClientOpts = {
  room?: Room | null;
  directRooms?: string[];
  memberships?: unknown[];
  userId?: string;
  deviceId?: string | null;
  baseUrl?: string;
};

const makeClient = (opts: MockClientOpts = {}): MatrixClient => {
  const room = opts.room === undefined ? makeRoom() : opts.room;
  const directContent = { '@other:example.org': opts.directRooms ?? [] };
  return {
    getRoom: (id: string) => (room && room.roomId === id ? room : null),
    getAccountData: (type: string) =>
      type === EventType.Direct ? { getContent: () => directContent } : undefined,
    matrixRTC: {
      getRoomSession: () => ({ memberships: opts.memberships ?? [] }),
    },
    getSafeUserId: () => opts.userId ?? '@tester:example.org',
    getDeviceId: () => (opts.deviceId === undefined ? 'DEVICE1' : opts.deviceId),
    baseUrl: opts.baseUrl ?? 'https://matrix.example.org',
  } as unknown as MatrixClient;
};

const launch = (overrides: Partial<Parameters<typeof buildCallWidget>[1]> = {}) => ({
  roomId: '!room:example.org',
  video: false,
  theme: 'light' as const,
  entryUrl: 'https://app.example/element-call/',
  ...overrides,
});

describe('buildCallWidget', () => {
  it.each([
    { direct: false, ongoing: false, video: false, intent: 'start_call_voice' },
    { direct: false, ongoing: false, video: true, intent: 'start_call' },
    { direct: false, ongoing: true, video: false, intent: 'join_existing_voice' },
    { direct: false, ongoing: true, video: true, intent: 'join_existing' },
    { direct: true, ongoing: false, video: false, intent: 'start_call_dm_voice' },
    { direct: true, ongoing: false, video: true, intent: 'start_call_dm' },
    { direct: true, ongoing: true, video: false, intent: 'join_existing_dm_voice' },
    { direct: true, ongoing: true, video: true, intent: 'join_existing_dm' },
  ] as const)(
    'derives intent $intent (direct=$direct ongoing=$ongoing video=$video)',
    ({ direct, ongoing, video, intent }) => {
      const client = makeClient({
        room: makeRoom(),
        directRooms: direct ? ['!room:example.org'] : [],
        memberships: ongoing ? [{ userId: '@a:example.org' }] : [],
      });
      const result = buildCallWidget(client, launch({ video }));
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const params = new URL(result.value.url).searchParams;
      expect(params.get('intent')).toBe(intent);
    }
  );

  it('sets sendNotificationType=notification for group start', () => {
    const client = makeClient({ memberships: [] });
    const result = buildCallWidget(client, launch({ video: true }));
    expect(result.ok && new URL(result.value.url).searchParams.get('sendNotificationType')).toBe(
      'notification'
    );
  });

  it('sets sendNotificationType=ring for DM start', () => {
    const client = makeClient({ directRooms: ['!room:example.org'], memberships: [] });
    const result = buildCallWidget(client, launch({ video: false }));
    expect(result.ok && new URL(result.value.url).searchParams.get('sendNotificationType')).toBe(
      'ring'
    );
  });

  it('omits sendNotificationType for ongoing join', () => {
    const client = makeClient({ memberships: [{ userId: '@a:example.org' }] });
    const result = buildCallWidget(client, launch({ video: true }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(new URL(result.value.url).searchParams.has('sendNotificationType')).toBe(false);
  });

  it('omits sendNotificationType for call-room start', () => {
    const client = makeClient({ room: makeRoom({ callRoom: true }), memberships: [] });
    const result = buildCallWidget(client, launch({ video: true }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(new URL(result.value.url).searchParams.has('sendNotificationType')).toBe(false);
  });

  it('sets perParticipantE2EE from encryption state', () => {
    [true, false].forEach((encrypted) => {
      const client = makeClient({ room: makeRoom({ encrypted }) });
      const result = buildCallWidget(client, launch());
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(new URL(result.value.url).searchParams.get('perParticipantE2EE')).toBe(
          String(encrypted)
        );
      }
    });
  });

  it('preserves theme, identity, baseUrl, parentUrl, roomId and widget fields', () => {
    const client = makeClient({
      userId: '@me:example.org',
      deviceId: 'DEV42',
      baseUrl: 'https://hs.example.org',
    });
    const result = buildCallWidget(
      client,
      launch({ theme: 'dark', entryUrl: 'https://app.example/base/call/' })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      id: 'call-embed',
      creatorUserId: '@me:example.org',
      name: 'Call',
      type: 'm.call',
      waitForIframeLoad: false,
      data: {},
    });
    const url = new URL(result.value.url);
    expect(url.origin).toBe('https://app.example');
    expect(url.pathname).toBe('/base/call/');
    const p = url.searchParams;
    expect(p.get('widgetId')).toBe('call-embed');
    expect(p.get('parentUrl')).toBe('https://app.example');
    expect(p.get('baseUrl')).toBe('https://hs.example.org');
    expect(p.get('roomId')).toBe('!room:example.org');
    expect(p.get('userId')).toBe('@me:example.org');
    expect(p.get('deviceId')).toBe('DEV42');
    expect(p.get('skipLobby')).toBe('true');
    expect(p.get('confineToRoom')).toBe('true');
    expect(p.get('appPrompt')).toBe('false');
    expect(p.get('lang')).toBe('en-EN');
    expect(p.get('theme')).toBe('dark');
    expect(p.get('header')).toBe('none');
  });

  it('preserves unrelated existing query params', () => {
    const client = makeClient();
    const result = buildCallWidget(
      client,
      launch({ entryUrl: 'https://app.example/call/?extra=1&keep=yes' })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const p = new URL(result.value.url).searchParams;
    expect(p.get('extra')).toBe('1');
    expect(p.get('keep')).toBe('yes');
  });

  it('returns not-found for unknown room', () => {
    const client = makeClient({ room: null });
    const result = buildCallWidget(client, launch());
    expect(result).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });

  it('returns invalid-request for malformed entry URL', () => {
    const client = makeClient();
    const result = buildCallWidget(client, launch({ entryUrl: 'not a url' }));
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-request' } });
  });

  it('returns invalid-request for missing device identity', () => {
    const client = makeClient({ deviceId: null });
    const result = buildCallWidget(client, launch());
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-request' } });
  });

  it('does not include access token in URL or error', () => {
    const client = makeClient();
    (client as unknown as { getAccessToken: () => string }).getAccessToken = () => 'SECRET_TOKEN';
    const result = buildCallWidget(client, launch());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.url).not.toContain('SECRET_TOKEN');
    expect(JSON.stringify(result.value)).not.toContain('SECRET_TOKEN');
  });
});
