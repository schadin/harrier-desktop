import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import { ClientEvent, MatrixEventEvent, RoomStateEvent } from 'matrix-js-sdk';
import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk';
import { createCallWidgetSession } from './widgetFeed';

type EvOpts = {
  id?: string;
  roomId?: string;
  sender?: string;
  type?: string;
  content?: Record<string, unknown>;
  ts?: number;
  stateKey?: string;
  unsigned?: Record<string, unknown>;
  encrypted?: boolean;
  decrypted?: boolean;
  decryptionFailure?: boolean;
  redacted?: boolean;
  relation?: { rel_type?: string; event_id?: string };
  replyEventId?: string;
};

const makeEvent = (opts: EvOpts = {}) => {
  let clearContent: Record<string, unknown> | null = null;
  if (opts.encrypted && opts.decrypted) {
    clearContent = opts.content ?? { body: 'hi' };
  }
  let failure = opts.decryptionFailure === true;
  let decrypted = opts.decrypted === true;
  let beingDecrypted = false;
  let decryptPromise: Promise<void> | null = null;
  let resolveDecrypt: (() => void) | null = null;

  const effective = () => {
    const wireType = opts.encrypted ? 'm.room.encrypted' : opts.type ?? 'm.room.message';
    const clearType = opts.type ?? 'm.room.message';
    const content =
      opts.encrypted && !decrypted && !failure
        ? opts.content ?? { ciphertext: 'x' }
        : opts.content ?? { body: 'hi' };
    return {
      event_id: opts.id ?? '$ev1',
      room_id: opts.roomId ?? '!room:example.org',
      sender: opts.sender ?? '@alice:example.org',
      type: opts.encrypted && decrypted ? clearType : wireType,
      content,
      origin_server_ts: opts.ts ?? 1000,
      ...(opts.stateKey !== undefined ? { state_key: opts.stateKey } : {}),
      ...(opts.unsigned !== undefined ? { unsigned: opts.unsigned } : {}),
    };
  };

  const event: any = {
    getId: () => opts.id ?? '$ev1',
    getRoomId: () => opts.roomId ?? '!room:example.org',
    getSender: () => opts.sender ?? '@alice:example.org',
    getType: () => {
      if (opts.encrypted && decrypted) return opts.type ?? 'm.room.message';
      if (opts.encrypted) return 'm.room.message';
      return opts.type ?? 'm.room.message';
    },
    getWireType: () => (opts.encrypted ? 'm.room.encrypted' : opts.type ?? 'm.room.message'),
    getTs: () => opts.ts ?? 1000,
    getStateKey: () => opts.stateKey,
    isState: () => opts.stateKey !== undefined,
    isEncrypted: () => opts.encrypted === true,
    isDecryptionFailure: () => failure,
    isBeingDecrypted: () => beingDecrypted,
    getDecryptionPromise: () => decryptPromise,
    getClearContent: () => {
      if (opts.encrypted && decrypted && !failure) return clearContent;
      return null;
    },
    getEffectiveEvent: () => effective(),
    getContent: () => effective().content,
    getWireContent: () =>
      opts.encrypted ? opts.content ?? { ciphertext: 'x' } : opts.content ?? { body: 'hi' },
    getOriginalContent: () =>
      opts.encrypted && !decrypted
        ? opts.content ?? { ciphertext: 'x' }
        : opts.content ?? { body: 'hi' },
    isRedacted: () => opts.redacted === true,
    getRelation: () => opts.relation,
    replyEventId: opts.replyEventId,
    _setDecrypted: (content: Record<string, unknown>) => {
      failure = false;
      decrypted = true;
      clearContent = content;
      beingDecrypted = false;
      resolveDecrypt?.();
    },
    _setFailure: () => {
      failure = true;
      decrypted = false;
      beingDecrypted = false;
      resolveDecrypt?.();
    },
    _setPending: () => {
      failure = false;
      decrypted = false;
      beingDecrypted = true;
      decryptPromise = new Promise<void>((r) => {
        resolveDecrypt = r;
      });
    },
  };
  return event as MatrixEvent & {
    _setDecrypted: (c: Record<string, unknown>) => void;
    _setFailure: () => void;
    _setPending: () => void;
  };
};

const makeRoom = (roomId: string, events: MatrixEvent[] = [], membership = 'join') =>
  ({
    roomId,
    getLiveTimeline: () => ({ getEvents: () => events }),
    getMyMembership: () => membership,
    findEventById: (id: string) => events.find((e) => e.getId() === id),
  } as unknown as Room);

const makeClient = (rooms: Room[] = []) => {
  const emitter = new EventEmitter();
  const decryptEventIfNeeded = vi.fn(async () => undefined);
  const client: any = {
    getRooms: () => rooms,
    getRoom: (id: string) => rooms.find((r) => r.roomId === id) ?? null,
    getCrypto: () => ({}),
    decryptEventIfNeeded,
    on: (ev: string, fn: (...args: any[]) => void) => emitter.on(ev, fn),
    off: (ev: string, fn: (...args: any[]) => void) => emitter.off(ev, fn),
    emit: (ev: string, ...args: any[]) => emitter.emit(ev, ...args),
  };
  return client as MatrixClient &
    EventEmitter & {
      decryptEventIfNeeded: ReturnType<typeof vi.fn>;
      emit: (...a: any[]) => boolean;
    };
};

const widget = {
  id: 'call-embed',
  creatorUserId: '@tester:example.org',
  name: 'Call' as const,
  type: 'm.call' as const,
  url: 'https://call.example',
  waitForIframeLoad: false as const,
  data: {},
};

const createSession = (
  client: MatrixClient,
  roomId = '!room:example.org',
  hooks: { isLifecycleActive?: () => boolean; getLifecycleEpoch?: () => number } = {}
) =>
  createCallWidgetSession(client, roomId, widget, {} as any, {
    isLifecycleActive: hooks.isLifecycleActive ?? (() => true),
    getLifecycleEpoch: hooks.getLifecycleEpoch ?? (() => 0),
  });

const waitFor = async (fn: () => void) => {
  await vi.waitFor(fn, { timeout: 2000, interval: 5 });
};

describe('widgetFeed', () => {
  it('seeds markers from last live events and ignores empty rooms', () => {
    const e1 = makeEvent({ id: '$last', roomId: '!r1:e' });
    const r1 = makeRoom('!r1:e', [makeEvent({ id: '$a', roomId: '!r1:e' }), e1]);
    const r2 = makeRoom('!r2:e', []);
    const client = makeClient([r1, r2]);
    const session = createSession(client, '!r1:e');
    expect(session.feed.getSnapshot().value.readMarkers).toEqual({ '!r1:e': '$last' });
  });

  it('suppresses before/equal marker, delivers after marker once and advances marker', async () => {
    const m1 = makeEvent({ id: '$m1', roomId: '!r:e', ts: 1 });
    const m2 = makeEvent({ id: '$m2', roomId: '!r:e', ts: 2 });
    const m3 = makeEvent({ id: '$m3', roomId: '!r:e', ts: 3 });
    const room = makeRoom('!r:e', [m1, m2]);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');
    expect(session.feed.getSnapshot().value.readMarkers['!r:e']).toBe('$m2');

    (client as any).emit(ClientEvent.Event, m1, room, false, false, { liveEvent: true });
    (client as any).emit(ClientEvent.Event, m2, room, false, false, { liveEvent: true });
    await new Promise<void>((r) => {
      setTimeout(r, 20);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(0);

    room.getLiveTimeline().getEvents().push(m3);
    (client as any).emit(ClientEvent.Event, m3, room, false, false, { liveEvent: true });
    await waitFor(() => expect(session.feed.getSnapshot().value.items).toHaveLength(1));
    expect(session.feed.getSnapshot().value.items[0]).toMatchObject({
      kind: 'timeline',
      event: { eventId: '$m3' },
    });
    expect(session.feed.getSnapshot().value.readMarkers['!r:e']).toBe('$m3');

    // deliver once
    (client as any).emit(ClientEvent.Event, m3, room, false, false, { liveEvent: true });
    await new Promise<void>((r) => {
      setTimeout(r, 20);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(1);
  });

  it('handles unknown relation and invite bypass without advancing marker', async () => {
    const marker = makeEvent({ id: '$marker', roomId: '!r:e', ts: 1 });
    const room = makeRoom('!r:e', [marker], 'join');
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');

    const unknownRel = makeEvent({
      id: '$rel',
      roomId: '!r:e',
      ts: 2,
      relation: { rel_type: 'm.annotation', event_id: '$missing' },
    });
    room.getLiveTimeline().getEvents().push(unknownRel);
    (client as any).emit(ClientEvent.Event, unknownRel, room, false, false, { liveEvent: true });
    await waitFor(() => expect(session.feed.getSnapshot().value.items).toHaveLength(1));
    expect(session.feed.getSnapshot().value.readMarkers['!r:e']).toBe('$marker');

    // invite bypass
    const inviteRoom = makeRoom('!inv:e', [makeEvent({ id: '$im', roomId: '!inv:e' })], 'invite');
    (client as any).getRooms = () => [room, inviteRoom];
    (client as any).getRoom = (id: string) => {
      if (id === '!r:e') return room;
      if (id === '!inv:e') return inviteRoom;
      return null;
    };
    const inviteEv = makeEvent({ id: '$iev', roomId: '!inv:e', ts: 5 });
    inviteRoom.getLiveTimeline().getEvents().push(inviteEv);
    (client as any).emit(ClientEvent.Event, inviteEv, inviteRoom, false, false, {
      liveEvent: true,
    });
    await waitFor(() =>
      expect(
        session.feed.getSnapshot().value.items.some((i: any) => i.event?.eventId === '$iev')
      ).toBe(true)
    );
    const invItem = session.feed
      .getSnapshot()
      .value.items.find((i: any) => i.event?.eventId === '$iev') as any;
    expect(invItem.membership).toBe('invite');
    expect(session.feed.getSnapshot().value.readMarkers['!inv:e']).toBeUndefined();
  });

  it('respects 100-event window', async () => {
    const events = Array.from({ length: 105 }, (_, i) =>
      makeEvent({ id: `$e${i}`, roomId: '!r:e', ts: i })
    );
    const room = makeRoom('!r:e', events);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');
    // marker seeded to last ($e104)
    expect(session.feed.getSnapshot().value.readMarkers['!r:e']).toBe('$e104');

    // event within window but before marker? marker is $e104 (last). Try $e50 - far behind, but marker is at end; $e50 is before marker in timeline -> should be suppressed
    (client as any).emit(ClientEvent.Event, events[50], room, false, false, { liveEvent: true });
    await new Promise<void>((r) => {
      setTimeout(r, 20);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(0);

    // event after marker not possible since marker is last; create new one
    const newer = makeEvent({ id: '$new', roomId: '!r:e', ts: 200 });
    room.getLiveTimeline().getEvents().push(newer);
    (client as any).emit(ClientEvent.Event, newer, room, false, false, { liveEvent: true });
    await waitFor(() => expect(session.feed.getSnapshot().value.items).toHaveLength(1));
  });

  it('emits state and to-device items', async () => {
    const marker = makeEvent({ id: '$m', roomId: '!r:e' });
    const room = makeRoom('!r:e', [marker]);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');

    const stateEv = makeEvent({
      id: '$st',
      roomId: '!r:e',
      type: 'm.room.topic',
      stateKey: '',
      content: { topic: 'T' },
      ts: 2,
    });
    (client as any).emit(RoomStateEvent.Events, stateEv);
    await waitFor(() =>
      expect(session.feed.getSnapshot().value.items.some((i: any) => i.kind === 'state')).toBe(true)
    );
    const st = session.feed.getSnapshot().value.items.find((i: any) => i.kind === 'state') as any;
    expect(st.event.eventId).toBe('$st');

    const toDevice = makeEvent({
      id: '$td',
      roomId: '!r:e',
      sender: '@a:e',
      type: 'm.call.invite',
      content: { a: 1 },
    });
    (client as any).emit(ClientEvent.ToDeviceEvent, toDevice);
    await waitFor(() =>
      expect(session.feed.getSnapshot().value.items.some((i: any) => i.kind === 'to-device')).toBe(
        true
      )
    );
  });

  it('ack removes only acknowledged keys and rejected feed remains retryable', async () => {
    const m = makeEvent({ id: '$m', roomId: '!r:e' });
    const room = makeRoom('!r:e', [m]);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');

    const e2 = makeEvent({ id: '$e2', roomId: '!r:e', ts: 2 });
    const e3 = makeEvent({ id: '$e3', roomId: '!r:e', ts: 3 });
    room.getLiveTimeline().getEvents().push(e2, e3);
    (client as any).emit(ClientEvent.Event, e2, room, false, false, { liveEvent: true });
    (client as any).emit(ClientEvent.Event, e3, room, false, false, { liveEvent: true });
    await waitFor(() => expect(session.feed.getSnapshot().value.items.length).toBe(2));

    const [i1, i2] = session.feed.getSnapshot().value.items;
    session.acknowledgeFeed([i1.key]);
    expect(session.feed.getSnapshot().value.items.map((i) => i.key)).toEqual([i2.key]);

    // re-emit acked event should not create duplicate
    (client as any).emit(ClientEvent.Event, e2, room, false, false, { liveEvent: true });
    await new Promise<void>((r) => {
      setTimeout(r, 20);
    });
    expect(session.feed.getSnapshot().value.items.map((i) => i.key)).toEqual([i2.key]);

    // rejected/unacked remains same snapshot on repeated read
    const snap = session.feed.getSnapshot();
    expect(session.feed.getSnapshot()).toBe(snap);
  });

  it('does not publish pending/failure decryption, publishes one terminal success', async () => {
    const marker = makeEvent({ id: '$m', roomId: '!r:e' });
    const room = makeRoom('!r:e', [marker]);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');

    const enc = makeEvent({
      id: '$enc',
      roomId: '!r:e',
      ts: 2,
      encrypted: true,
      decrypted: false,
      content: { body: 'secret' },
    });
    // decryptEventIfNeeded will leave it pending (no clear content, no failure)
    (client.decryptEventIfNeeded as any).mockImplementation(async () => {
      // stays pending
    });
    room.getLiveTimeline().getEvents().push(enc);
    (client as any).emit(ClientEvent.Event, enc, room, false, false, { liveEvent: true });
    await new Promise<void>((r) => {
      setTimeout(r, 30);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(0);

    // failure
    (client.decryptEventIfNeeded as any).mockImplementation(async () => {
      enc._setFailure();
    });
    (client as any).emit(MatrixEventEvent.Decrypted, enc);
    await new Promise<void>((r) => {
      setTimeout(r, 30);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(0);

    // eventual success
    (client.decryptEventIfNeeded as any).mockImplementation(async () => {
      enc._setDecrypted({ body: 'secret', msgtype: 'm.text' });
    });
    (client as any).emit(MatrixEventEvent.Decrypted, enc);
    await waitFor(() => expect(session.feed.getSnapshot().value.items).toHaveLength(1));
    const item = session.feed.getSnapshot().value.items[0] as any;
    expect(item.decryption).toBe('decrypted');
    expect(item.encrypted).toBe(true);

    // no duplicate on another decrypted callback
    (client as any).emit(MatrixEventEvent.Decrypted, enc);
    await new Promise<void>((r) => {
      setTimeout(r, 30);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(1);
  });

  it('dispose stops notifications and ignores late decryption', async () => {
    const marker = makeEvent({ id: '$m', roomId: '!r:e' });
    const room = makeRoom('!r:e', [marker]);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');

    const enc = makeEvent({
      id: '$late',
      roomId: '!r:e',
      ts: 2,
      encrypted: true,
      decrypted: false,
    });
    let resolveDecrypt!: () => void;
    (client.decryptEventIfNeeded as any).mockImplementation(
      () =>
        new Promise<void>((r) => {
          resolveDecrypt = r;
        })
    );
    room.getLiveTimeline().getEvents().push(enc);
    (client as any).emit(ClientEvent.Event, enc, room, false, false, { liveEvent: true });
    await new Promise<void>((r) => {
      setTimeout(r, 20);
    });

    session.dispose();
    enc._setDecrypted({ body: 'late' });
    resolveDecrypt();
    await new Promise<void>((r) => {
      setTimeout(r, 30);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(0);

    // post-dispose event ignored
    const after = makeEvent({ id: '$after', roomId: '!r:e', ts: 3 });
    room.getLiveTimeline().getEvents().push(after);
    (client as any).emit(ClientEvent.Event, after, room, false, false, { liveEvent: true });
    await new Promise<void>((r) => {
      setTimeout(r, 20);
    });
    expect(session.feed.getSnapshot().value.items).toHaveLength(0);
  });

  it('dedupes same state event from timeline and RoomStateEvent.Events into one state item', async () => {
    const marker = makeEvent({ id: '$m', roomId: '!r:e' });
    const room = makeRoom('!r:e', [marker]);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');

    const stateEv = makeEvent({
      id: '$st1',
      roomId: '!r:e',
      type: 'm.room.topic',
      stateKey: '',
      content: { topic: 'T' },
      ts: 2,
    });
    room.getLiveTimeline().getEvents().push(stateEv);
    (client as any).emit(ClientEvent.Event, stateEv, room, false, false, { liveEvent: true });
    (client as any).emit(RoomStateEvent.Events, stateEv);
    await waitFor(() => expect(session.feed.getSnapshot().value.items).toHaveLength(1));
    expect(session.feed.getSnapshot().value.items[0]).toMatchObject({
      kind: 'state',
      event: { eventId: '$st1' },
    });
  });

  it('keeps markers and feeds independent across two sessions', async () => {
    const m = makeEvent({ id: '$m', roomId: '!r:e', ts: 1 });
    const room = makeRoom('!r:e', [m]);
    const client = makeClient([room]);
    const s1 = createSession(client, '!r:e');
    const s2 = createSession(client, '!r:e');

    const e2 = makeEvent({ id: '$e2', roomId: '!r:e', ts: 2 });
    room.getLiveTimeline().getEvents().push(e2);
    (client as any).emit(ClientEvent.Event, e2, room, false, false, { liveEvent: true });
    await waitFor(() => expect(s1.feed.getSnapshot().value.items).toHaveLength(1));
    await waitFor(() => expect(s2.feed.getSnapshot().value.items).toHaveLength(1));

    const key1 = s1.feed.getSnapshot().value.items[0].key;
    s1.acknowledgeFeed([key1]);
    expect(s1.feed.getSnapshot().value.items).toHaveLength(0);
    expect(s2.feed.getSnapshot().value.items).toHaveLength(1);
    expect(s1.feed.getSnapshot().value.readMarkers['!r:e']).toBe('$e2');
    expect(s2.feed.getSnapshot().value.readMarkers['!r:e']).toBe('$e2');
  });

  it('dispose does not publish terminal snapshot and acknowledge becomes no-op', async () => {
    const marker = makeEvent({ id: '$m', roomId: '!r:e' });
    const room = makeRoom('!r:e', [marker]);
    const client = makeClient([room]);
    const session = createSession(client, '!r:e');

    const e2 = makeEvent({ id: '$e2', roomId: '!r:e', ts: 2 });
    room.getLiveTimeline().getEvents().push(e2);
    (client as any).emit(ClientEvent.Event, e2, room, false, false, { liveEvent: true });
    await waitFor(() => expect(session.feed.getSnapshot().value.items).toHaveLength(1));

    const before = session.feed.getSnapshot();
    const { key } = before.value.items[0];
    session.dispose();
    expect(session.feed.getSnapshot()).toBe(before);

    session.acknowledgeFeed([key]);
    expect(session.feed.getSnapshot()).toBe(before);
    expect(session.feed.getSnapshot().value.items).toHaveLength(1);
  });
});
