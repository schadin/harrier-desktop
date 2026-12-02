import { describe, expect, it, vi } from 'vitest';
import { CoreError, type CallWidgetDriverPort, type CoreResult } from '@harrier/core';
import { OpenIDRequestState, SimpleObservable, type IOpenIDUpdate } from 'matrix-widget-api';
import { WidgetDriverAdapter } from './WidgetDriverAdapter';

const ok = <T>(value: T): CoreResult<T> => ({ ok: true, value });
const fail = (error: CoreError): CoreResult<never> => ({ ok: false, error });

const makePort = (): CallWidgetDriverPort => ({
  validateCapabilities: vi.fn(async () => ok(new Set(['cap.a']))),
  sendEvent: vi.fn(async () => ok({ roomId: '!r:ex', eventId: '$ev' })),
  sendDelayedEvent: vi.fn(async () => ok({ roomId: '!r:ex', delayId: 'd1' })),
  cancelScheduledDelayedEvent: vi.fn(async () => ok(undefined)),
  restartScheduledDelayedEvent: vi.fn(async () => ok(undefined)),
  sendScheduledDelayedEvent: vi.fn(async () => ok(undefined)),
  sendToDevice: vi.fn(async () => ok(undefined)),
  readRoomTimeline: vi.fn(async () =>
    ok([
      {
        eventId: '$ev',
        roomId: '!r:ex',
        sender: '@u:ex',
        type: 'm.room.message',
        content: { body: 'hi' },
        timestamp: 1,
      },
    ])
  ),
  readRoomState: vi.fn(async () =>
    ok([
      {
        eventId: '$st',
        roomId: '!r:ex',
        sender: '@u:ex',
        type: 'm.room.topic',
        content: { topic: 't' },
        timestamp: 2,
        stateKey: '',
      },
    ])
  ),
  readEventRelations: vi.fn(async () =>
    ok({
      chunk: [
        {
          eventId: '$rel',
          roomId: '!r:ex',
          sender: '@u:ex',
          type: 'm.reaction',
          content: {},
          timestamp: 3,
        },
      ],
      nextBatch: 'n',
      prevBatch: 'p',
    })
  ),
  askOpenID: vi.fn(async (observer) => {
    observer.update({
      state: 'allowed',
      accessToken: 'tok',
      expiresIn: 3600,
      matrixServerName: 'example.org',
      tokenType: 'Bearer',
    });
    return ok(undefined);
  }),
  searchUserDirectory: vi.fn(async () =>
    ok({ limited: false, results: [{ userId: '@u:ex', displayName: 'U', avatarUrl: 'mxc://a' }] })
  ),
  getMediaConfig: vi.fn(async () => ok({ 'm.upload.size': 1024 })),
  uploadFile: vi.fn(async () => ok({ contentUri: 'mxc://f' })),
  downloadFile: vi.fn(async () => ok({ file: new Blob(['x']) })),
  getKnownRooms: vi.fn(() => ok(['!r:ex'])),
  processError: vi.fn((error: CoreError) => {
    const data = error.data as { widget?: { matrixApiError?: unknown } } | undefined;
    const matrix = data?.widget?.matrixApiError as
      | {
          httpStatus: number;
          httpHeaders: Record<string, string>;
          url: string;
          response: Record<string, unknown>;
        }
      | undefined;
    return matrix
      ? {
          matrixApiError: {
            ...matrix,
            response: matrix.response as unknown as import('@harrier/core').JsonObject,
          },
        }
      : undefined;
  }),
});

describe('WidgetDriverAdapter', () => {
  it('delegates validateCapabilities and copies sets', async () => {
    const port = makePort();
    const adapter = new WidgetDriverAdapter(port);
    const requested = new Set(['cap.a', 'cap.b']);
    const result = await adapter.validateCapabilities(requested);
    expect(port.validateCapabilities).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(port.validateCapabilities).mock.calls[0][0];
    expect([...arg]).toEqual(['cap.a', 'cap.b']);
    expect(arg).not.toBe(requested);
    expect([...result]).toEqual(['cap.a']);
    expect([...requested]).toEqual(['cap.a', 'cap.b']);
  });

  it('maps room events to snake_case widget-api shape', async () => {
    const port = makePort();
    const adapter = new WidgetDriverAdapter(port);
    const timeline = await adapter.readRoomTimeline(
      '!r:ex',
      'm.room.message',
      undefined,
      undefined,
      10,
      undefined
    );
    expect(timeline[0]).toEqual({
      type: 'm.room.message',
      sender: '@u:ex',
      event_id: '$ev',
      room_id: '!r:ex',
      origin_server_ts: 1,
      content: { body: 'hi' },
      unsigned: {},
    });
    const state = await adapter.readRoomState('!r:ex', 'm.room.topic', '');
    expect(state[0]).toMatchObject({ event_id: '$st', state_key: '', origin_server_ts: 2 });
  });

  it('maps relations, search, openid, and known rooms', async () => {
    const port = makePort();
    const adapter = new WidgetDriverAdapter(port);
    const rel = await adapter.readEventRelations(
      '$ev',
      '!r:ex',
      'm.ref',
      'm.room.message',
      'a',
      'b',
      5,
      'f'
    );
    expect(rel.chunk[0]).toMatchObject({ event_id: '$rel', origin_server_ts: 3 });
    expect(rel.nextBatch).toBe('n');
    expect(rel.prevBatch).toBe('p');

    const search = await adapter.searchUserDirectory('u', 10);
    expect(search).toEqual({
      limited: false,
      results: [{ userId: '@u:ex', displayName: 'U', avatarUrl: 'mxc://a' }],
    });

    const updates: IOpenIDUpdate[] = [];
    const obs = new SimpleObservable<IOpenIDUpdate>();
    obs.onUpdate((u) => updates.push(u));
    await adapter.askOpenID(obs);
    expect(updates[0]).toEqual({
      state: OpenIDRequestState.Allowed,
      token: {
        access_token: 'tok',
        expires_in: 3600,
        matrix_server_name: 'example.org',
        token_type: 'Bearer',
      },
    });

    expect(adapter.getKnownRooms()).toEqual(['!r:ex']);
  });

  it('rejects with the same CoreError object and maps processError to snake_case matrix_api_error', async () => {
    const error = new CoreError('forbidden', 'nope', false, 403, 'M_FORBIDDEN', {
      widget: {
        matrixApiError: {
          httpStatus: 403,
          httpHeaders: { 'content-type': 'application/json' },
          url: 'https://hs/_matrix',
          response: { errcode: 'M_FORBIDDEN', error: 'nope' },
        },
      },
    });
    const port = makePort();
    vi.mocked(port.sendEvent).mockResolvedValue(fail(error));
    const adapter = new WidgetDriverAdapter(port);

    await expect(adapter.sendEvent('m.room.message', { body: 'x' }, null, null)).rejects.toBe(
      error
    );
    expect(adapter.processError(error)).toEqual({
      matrix_api_error: {
        http_status: 403,
        http_headers: { 'content-type': 'application/json' },
        url: 'https://hs/_matrix',
        response: { errcode: 'M_FORBIDDEN', error: 'nope' },
      },
    });
    expect(adapter.processError(new Error('x'))).toBeUndefined();
  });

  it('sends Blocked on OpenID failure and catches unexpected rejection', async () => {
    const port = makePort();
    vi.mocked(port.askOpenID).mockResolvedValue(fail(new CoreError('unknown', 'bad')));
    const adapter = new WidgetDriverAdapter(port);
    const updates: IOpenIDUpdate[] = [];
    const obs = new SimpleObservable<IOpenIDUpdate>();
    obs.onUpdate((u) => updates.push(u));
    await expect(adapter.askOpenID(obs)).resolves.toBeUndefined();
    expect(updates).toEqual([{ state: OpenIDRequestState.Blocked }]);

    const port2 = makePort();
    vi.mocked(port2.askOpenID).mockRejectedValue(new Error('boom'));
    const adapter2 = new WidgetDriverAdapter(port2);
    const updates2: IOpenIDUpdate[] = [];
    const obs2 = new SimpleObservable<IOpenIDUpdate>();
    obs2.onUpdate((u) => updates2.push(u));
    await expect(adapter2.askOpenID(obs2)).resolves.toBeUndefined();
    expect(updates2).toEqual([{ state: OpenIDRequestState.Blocked }]);
  });
});
