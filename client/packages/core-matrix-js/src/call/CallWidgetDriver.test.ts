import { describe, expect, it, vi } from 'vitest';
import { MatrixError } from 'matrix-js-sdk';
import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk';
import { CoreError } from '@harrier/core';
import { MatrixCallWidgetDriverPort } from './CallWidgetDriver';

const makeEvent = (overrides: Record<string, unknown> = {}): MatrixEvent => {
  const raw = {
    event_id: '$ev1',
    room_id: '!room:example.org',
    sender: '@alice:example.org',
    type: 'm.room.message',
    content: { body: 'hi', msgtype: 'm.text' },
    origin_server_ts: 1000,
    ...overrides,
  };
  return {
    getId: () => raw.event_id as string,
    getRoomId: () => raw.room_id as string,
    getSender: () => raw.sender as string,
    getType: () => (raw.type === 'm.room.encrypted' ? 'm.room.message' : (raw.type as string)),
    getWireType: () => raw.type as string,
    getTs: () => raw.origin_server_ts as number,
    getContent: () => raw.content as Record<string, unknown>,
    getWireContent: () => raw.content as Record<string, unknown>,
    getClearContent: () => (raw.type === 'm.room.encrypted' ? raw.content : null),
    isEncrypted: () => raw.type === 'm.room.encrypted',
    isDecryptionFailure: () => false,
    isBeingDecrypted: () => false,
    isState: () => typeof (raw as { state_key?: unknown }).state_key === 'string',
    getStateKey: () => (raw as { state_key?: string }).state_key,
    getEffectiveEvent: () => ({
      type: raw.type === 'm.room.encrypted' ? 'm.room.message' : raw.type,
      content: raw.content,
      room_id: raw.room_id,
      sender: raw.sender,
      event_id: raw.event_id,
      origin_server_ts: raw.origin_server_ts,
      ...((raw as { state_key?: string }).state_key !== undefined
        ? { state_key: (raw as { state_key?: string }).state_key }
        : {}),
      ...((raw as { unsigned?: unknown }).unsigned !== undefined
        ? { unsigned: (raw as { unsigned?: unknown }).unsigned }
        : {}),
    }),
  } as unknown as MatrixEvent;
};

const makeRoom = (events: MatrixEvent[] = [], stateEvents: MatrixEvent[] = []) =>
  ({
    roomId: '!room:example.org',
    getLiveTimeline: () => ({
      getEvents: () => events,
      getState: () => ({
        getStateEvents: (type: string, key?: string) => {
          if (key === undefined) return stateEvents.filter((e) => e.getType() === type);
          return stateEvents.find((e) => e.getType() === type && e.getStateKey() === key) ?? null;
        },
      }),
    }),
  } as unknown as Room);

const makeClient = (overrides: Record<string, unknown> = {}): MatrixClient =>
  ({
    getSafeUserId: () => '@tester:example.org',
    getDeviceId: () => 'DEV1',
    getRoom: () => makeRoom(),
    getVisibleRooms: () => [{ roomId: '!room:example.org' }, { roomId: '!other:example.org' }],
    sendStateEvent: vi.fn(async () => ({ event_id: '$state' })),
    sendEvent: vi.fn(async () => ({ event_id: '$msg' })),
    redactEvent: vi.fn(async () => ({ event_id: '$redact' })),
    _unstable_sendDelayedStateEvent: vi.fn(async () => ({ delay_id: 'd1' })),
    _unstable_sendDelayedEvent: vi.fn(async () => ({ delay_id: 'd2' })),
    _unstable_cancelScheduledDelayedEvent: vi.fn(async () => undefined),
    _unstable_restartScheduledDelayedEvent: vi.fn(async () => undefined),
    _unstable_sendScheduledDelayedEvent: vi.fn(async () => undefined),
    getCrypto: () => undefined,
    queueToDevice: vi.fn(async () => undefined),
    getOpenIdToken: vi.fn(async () => ({
      access_token: 'tok',
      expires_in: 3600,
      matrix_server_name: 'example.org',
      token_type: 'Bearer',
    })),
    relations: vi.fn(async () => ({ events: [], nextBatch: null, prevBatch: null })),
    searchUserDirectory: vi.fn(async () => ({
      limited: false,
      results: [{ user_id: '@u:example.org', display_name: 'U', avatar_url: 'mxc://a/b' }],
    })),
    getMediaConfig: vi.fn(async () => ({ 'm.upload.size': 1024 })),
    uploadContent: vi.fn(async () => ({ content_uri: 'mxc://example.org/file' })),
    mxcUrlToHttp: vi.fn(() => 'https://media.example.org/file'),
    ...overrides,
  } as unknown as MatrixClient);

describe('MatrixCallWidgetDriverPort', () => {
  it('validateCapabilities filters by allowed capabilities and does not mutate requested', () => {
    const port = new MatrixCallWidgetDriverPort(makeClient(), '!room:example.org');
    const requested = new Set(['org.matrix.msc2762.timeline:!room:example.org', 'unknown.cap']);
    const result = port.validateCapabilities(requested);
    return result.then((r) => {
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect([...r.value]).toEqual(['org.matrix.msc2762.timeline:!room:example.org']);
      expect([...requested]).toEqual([
        'org.matrix.msc2762.timeline:!room:example.org',
        'unknown.cap',
      ]);
    });
  });

  it('sendEvent sends state, message and redaction with correct args', async () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');

    const state = await port.sendEvent('m.room.topic', { topic: 't' }, '', '!other:example.org');
    expect(state).toEqual({ ok: true, value: { roomId: '!other:example.org', eventId: '$state' } });
    expect(client.sendStateEvent).toHaveBeenCalledWith(
      '!other:example.org',
      'm.room.topic',
      { topic: 't' },
      ''
    );

    const msg = await port.sendEvent('m.room.message', { body: 'hi' }, null, null);
    expect(msg).toEqual({ ok: true, value: { roomId: '!room:example.org', eventId: '$msg' } });
    expect(client.sendEvent).toHaveBeenCalledWith('!room:example.org', 'm.room.message', {
      body: 'hi',
    });

    const red = await port.sendEvent('m.room.redaction', { redacts: '$target' }, null, null);
    expect(red).toEqual({ ok: true, value: { roomId: '!room:example.org', eventId: '$redact' } });
    expect(client.redactEvent).toHaveBeenCalledWith('!room:example.org', '$target');
  });

  it('sendDelayedEvent handles delay/parent/both/neither and state/message', async () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');

    const delayOnly = await port.sendDelayedEvent(1000, null, 'm.room.message', { body: 'a' });
    expect(delayOnly.ok).toBe(true);
    expect(client._unstable_sendDelayedEvent).toHaveBeenCalled();

    const parentOnly = await port.sendDelayedEvent(null, 'p1', 'm.room.message', { body: 'b' });
    expect(parentOnly.ok).toBe(true);

    const both = await port.sendDelayedEvent(1000, 'p1', 'm.room.message', { body: 'c' });
    expect(both.ok).toBe(true);

    const state = await port.sendDelayedEvent(1000, null, 'm.room.topic', { topic: 't' }, '');
    expect(state.ok).toBe(true);
    expect(client._unstable_sendDelayedStateEvent).toHaveBeenCalled();

    const neither = await port.sendDelayedEvent(null, null, 'm.room.message', { body: 'x' });
    expect(neither).toMatchObject({ ok: false, error: { code: 'invalid-request' } });
  });

  it('cancel/restart/send scheduled delayed events call exact methods', async () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    expect((await port.cancelScheduledDelayedEvent('d1')).ok).toBe(true);
    expect(client._unstable_cancelScheduledDelayedEvent).toHaveBeenCalledWith('d1');
    expect((await port.restartScheduledDelayedEvent('d2')).ok).toBe(true);
    expect(client._unstable_restartScheduledDelayedEvent).toHaveBeenCalledWith('d2');
    expect((await port.sendScheduledDelayedEvent('d3')).ok).toBe(true);
    expect(client._unstable_sendScheduledDelayedEvent).toHaveBeenCalledWith('d3');
  });

  it('sendToDevice returns unsupported without crypto when encrypted', async () => {
    const port = new MatrixCallWidgetDriverPort(makeClient({ getCrypto: () => undefined }), '!r:e');
    const result = await port.sendToDevice('m.test', true, { '@u:e': { D1: { a: 1 } } });
    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } });
  });

  it('sendToDevice encrypts and groups by identical payload', async () => {
    const encryptToDeviceMessages = vi.fn(
      async (_type: string, recipients: unknown[], content: unknown) => ({
        eventType: 'm.room.encrypted',
        batch: recipients.map((r: any) => ({ ...r, payload: content })),
      })
    );
    const queueToDevice = vi.fn(async () => undefined);
    const client = makeClient({ getCrypto: () => ({ encryptToDeviceMessages }), queueToDevice });
    const port = new MatrixCallWidgetDriverPort(client, '!r:e');
    const content = { hello: 'world' };
    const result = await port.sendToDevice('m.test', true, {
      '@a:e': { D1: content, D2: content },
      '@b:e': { D3: { other: true } },
    });
    expect(result.ok).toBe(true);
    expect(encryptToDeviceMessages).toHaveBeenCalledTimes(2);
    expect(queueToDevice).toHaveBeenCalledTimes(2);
  });

  it('sendToDevice clear flattens batch', async () => {
    const queueToDevice = vi.fn(async () => undefined);
    const client = makeClient({ queueToDevice });
    const port = new MatrixCallWidgetDriverPort(client, '!r:e');
    const result = await port.sendToDevice('m.test', false, { '@a:e': { D1: { a: 1 } } });
    expect(result.ok).toBe(true);
    expect(queueToDevice).toHaveBeenCalledWith({
      eventType: 'm.test',
      batch: [{ userId: '@a:e', deviceId: 'D1', payload: { a: 1 } }],
    });
  });

  it('readRoomTimeline filters, limits, respects since and unknown room', async () => {
    const events = [
      makeEvent({
        event_id: '$1',
        type: 'm.room.message',
        content: { body: 'a', msgtype: 'm.text' },
      }),
      makeEvent({
        event_id: '$2',
        type: 'm.room.message',
        content: { body: 'b', msgtype: 'm.notice' },
      }),
      makeEvent({ event_id: '$3', type: 'm.room.topic', state_key: '', content: { topic: 't' } }),
      makeEvent({
        event_id: '$4',
        type: 'm.room.message',
        content: { body: 'c', msgtype: 'm.text' },
      }),
    ];
    const room = makeRoom(events);
    const client = makeClient({
      getRoom: (id: string) => (id === '!room:example.org' ? room : null),
    });
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');

    const all = await port.readRoomTimeline(
      '!room:example.org',
      'm.room.message',
      undefined,
      undefined,
      10,
      undefined
    );
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(all.value.map((e) => e.eventId)).toEqual(['$4', '$2', '$1']);

    const msgtype = await port.readRoomTimeline(
      '!room:example.org',
      'm.room.message',
      'm.text',
      undefined,
      10,
      undefined
    );
    expect(msgtype.ok && msgtype.value.map((e) => e.eventId)).toEqual(['$4', '$1']);

    const limited = await port.readRoomTimeline(
      '!room:example.org',
      'm.room.message',
      undefined,
      undefined,
      1,
      undefined
    );
    expect(limited.ok && limited.value.map((e) => e.eventId)).toEqual(['$4']);

    const since = await port.readRoomTimeline(
      '!room:example.org',
      'm.room.message',
      undefined,
      undefined,
      10,
      '$2'
    );
    expect(since.ok && since.value.map((e) => e.eventId)).toEqual(['$4']);

    const unknown = await port.readRoomTimeline(
      '!unknown:example.org',
      'm.room.message',
      undefined,
      undefined,
      10,
      undefined
    );
    expect(unknown).toEqual({ ok: true, value: [] });
  });

  it('readRoomState returns all or exact state key and handles unknown', async () => {
    const stateEvents = [
      makeEvent({
        event_id: '$s1',
        type: 'm.room.member',
        state_key: '@a:e',
        content: { membership: 'join' },
      }),
      makeEvent({
        event_id: '$s2',
        type: 'm.room.member',
        state_key: '@b:e',
        content: { membership: 'join' },
      }),
    ];
    const room = makeRoom([], stateEvents);
    const client = makeClient({ getRoom: () => room });
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');

    const all = await port.readRoomState('!room:example.org', 'm.room.member', undefined);
    expect(all.ok && all.value.map((e) => e.eventId)).toEqual(['$s1', '$s2']);

    const one = await port.readRoomState('!room:example.org', 'm.room.member', '@b:e');
    expect(one.ok && one.value.map((e) => e.eventId)).toEqual(['$s2']);

    const missing = await port.readRoomState('!room:example.org', 'm.room.member', '@none:e');
    expect(missing).toEqual({ ok: true, value: [] });
  });

  it('readEventRelations forwards params and maps response', async () => {
    const relEvent = makeEvent({ event_id: '$rel1' });
    const relations = vi.fn(async () => ({ events: [relEvent], nextBatch: 'n', prevBatch: 'p' }));
    const client = makeClient({ relations });
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    const result = await port.readEventRelations(
      '$root',
      '!other:e',
      'm.reference',
      'm.room.message',
      'f1',
      't1',
      5,
      'b'
    );
    expect(relations).toHaveBeenCalledWith('!other:e', '$root', 'm.reference', 'm.room.message', {
      from: 'f1',
      to: 't1',
      limit: 5,
      dir: 'b',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.chunk[0]?.eventId).toBe('$rel1');
    expect(result.value.nextBatch).toBe('n');
    expect(result.value.prevBatch).toBe('p');
  });

  it('askOpenID maps token and reports allowed', async () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    const updates: unknown[] = [];
    const result = await port.askOpenID({ update: (u) => updates.push(u) });
    expect(result.ok).toBe(true);
    expect(updates).toEqual([
      {
        state: 'allowed',
        accessToken: 'tok',
        expiresIn: 3600,
        matrixServerName: 'example.org',
        tokenType: 'Bearer',
      },
    ]);
  });

  it('searchUserDirectory maps results', async () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    const result = await port.searchUserDirectory('alice', 10);
    expect(client.searchUserDirectory).toHaveBeenCalledWith({ term: 'alice', limit: 10 });
    expect(result).toEqual({
      ok: true,
      value: {
        limited: false,
        results: [{ userId: '@u:example.org', displayName: 'U', avatarUrl: 'mxc://a/b' }],
      },
    });
  });

  it('getMediaConfig returns plain config', async () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    const result = await port.getMediaConfig();
    expect(result).toEqual({ ok: true, value: { 'm.upload.size': 1024 } });
  });

  it('uploadFile returns contentUri', async () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    const body = new Blob(['hi']);
    const result = await port.uploadFile(body);
    expect(client.uploadContent).toHaveBeenCalledWith(body);
    expect(result).toEqual({ ok: true, value: { contentUri: 'mxc://example.org/file' } });
  });

  it('downloadFile uses authenticated mxcUrlToHttp and fetches blob', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(new Blob(['data'])));
    try {
      const client = makeClient();
      const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
      const result = await port.downloadFile('mxc://example.org/file');
      expect(client.mxcUrlToHttp).toHaveBeenCalledWith(
        'mxc://example.org/file',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        true
      );
      expect(fetchSpy).toHaveBeenCalledWith('https://media.example.org/file', { method: 'GET' });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.file).toBeInstanceOf(Blob);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('downloadFile returns error when mxcUrlToHttp returns null', async () => {
    const client = makeClient({ mxcUrlToHttp: () => null });
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    const result = await port.downloadFile('mxc://bad/file');
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-request' } });
  });

  it('getKnownRooms returns visible room ids', () => {
    const client = makeClient();
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    expect(port.getKnownRooms()).toEqual({
      ok: true,
      value: ['!room:example.org', '!other:example.org'],
    });
  });

  it('processError maps normalized matrix widget error and hides non-matrix', async () => {
    const matrixError = new MatrixError(
      { errcode: 'M_FORBIDDEN', error: 'nope' },
      403,
      'https://hs.example.org/_matrix/client/v3/rooms?access_token=SECRET',
      undefined,
      new Headers({ authorization: 'Bearer secret', 'x-ok': '1' })
    );
    const client = makeClient({
      sendEvent: vi.fn(async () => {
        throw matrixError;
      }),
    });
    const port = new MatrixCallWidgetDriverPort(client, '!room:example.org');
    const result = await port.sendEvent('m.room.message', { body: 'x' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const view = port.processError(result.error);
    expect(view?.matrixApiError?.httpStatus).toBe(403);
    expect(view?.matrixApiError?.httpHeaders).toEqual({ 'x-ok': '1' });
    expect(view?.matrixApiError?.url).not.toContain('SECRET');
    expect(view?.matrixApiError?.url).not.toContain('access_token');
    expect(JSON.stringify(view)).not.toContain('secret');
    expect(JSON.stringify(view)).not.toContain('SECRET');

    const plain = new CoreError('unknown', 'x');
    expect(port.processError(plain)).toBeUndefined();
  });
});
