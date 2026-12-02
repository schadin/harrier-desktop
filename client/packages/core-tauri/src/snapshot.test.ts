import { describe, expect, it, vi } from 'vitest';
import { createRemoteSnapshotStore } from './snapshot';
import { createMockTransport } from './testing/mockTransport';

const channel = 'core:rooms' as const;

describe('createRemoteSnapshotStore', () => {
  it('keeps the safe initial snapshot until the first IPC reply', () => {
    const transport = createMockTransport();

    const store = createRemoteSnapshotStore<readonly string[]>(transport, channel, {}, []);

    expect(store.getSnapshot()).toEqual({ revision: 0, value: [] });
    expect(transport.subscriptions).toHaveLength(0);
  });

  it('opens one IPC subscription for the first local listener', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<readonly string[]>(transport, channel, {}, []);

    store.subscribe(() => {});

    expect(transport.subscriptions).toHaveLength(1);
    expect(transport.subscriptions[0]).toMatchObject({ channel, args: {} });
  });

  it('publishes newer snapshots with a growing revision', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<readonly string[]>(transport, channel, {}, []);
    const listener = vi.fn();
    store.subscribe(listener);

    const before = store.getSnapshot();
    transport.emit(channel, { revision: 1, value: ['!a:example.org'] });
    const first = store.getSnapshot();
    transport.emit(channel, { revision: 2, value: ['!a:example.org', '!b:example.org'] });
    const second = store.getSnapshot();

    expect(listener).toHaveBeenCalledTimes(2);
    expect(before.revision).toBe(0);
    expect(first.revision).toBe(1);
    expect(second.revision).toBe(2);
    expect(first.revision).toBeGreaterThan(before.revision);
    expect(second.revision).toBeGreaterThan(first.revision);
    expect(second.value).toEqual(['!a:example.org', '!b:example.org']);
  });

  it('shares unchanged nested objects between revisions', () => {
    const transport = createMockTransport();
    const roomA = { roomId: '!a:example.org' };
    const roomB = { roomId: '!b:example.org' };
    const initial = { rooms: [roomA, roomB] };
    const store = createRemoteSnapshotStore<{ rooms: readonly { roomId: string }[] }>(
      transport,
      channel,
      {},
      initial
    );
    store.subscribe(() => {});

    transport.emit(channel, {
      revision: 1,
      value: { rooms: [roomA, roomB, { roomId: '!c:example.org' }] },
    });

    const next = store.getSnapshot().value;
    expect(next).not.toBe(initial);
    expect(next.rooms[0]).toBe(roomA);
    expect(next.rooms[1]).toBe(roomB);
  });

  it('ignores a stale revision that arrives after a newer one', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<readonly string[]>(transport, channel, {}, []);
    const listener = vi.fn();
    store.subscribe(listener);

    transport.emit(channel, { revision: 2, value: ['!b:example.org'] });
    transport.emit(channel, { revision: 1, value: ['!a:example.org'] });

    expect(store.getSnapshot()).toEqual({ revision: 2, value: ['!b:example.org'] });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('accepts a snapshot that arrives during the subscribe call', () => {
    const transport = createMockTransport();
    transport.deliverOnSubscribe(channel, { revision: 1, value: ['!a:example.org'] });
    const store = createRemoteSnapshotStore<readonly string[]>(transport, channel, {}, []);
    const listener = vi.fn();

    store.subscribe(listener);

    expect(store.getSnapshot()).toEqual({ revision: 1, value: ['!a:example.org'] });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops notifying a listener after it unsubscribes', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<readonly string[]>(transport, channel, {}, []);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    transport.emit(channel, { revision: 1, value: ['!a:example.org'] });
    unsubscribe();
    transport.emit(channel, { revision: 2, value: ['!b:example.org'] });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().revision).toBe(1);
  });
});
