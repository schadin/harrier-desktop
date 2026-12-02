import { describe, expect, it } from 'vitest';
import { createRemoteSnapshotStore } from './snapshot';
import { createMockTransport } from './testing/mockTransport';

const channel = 'core:room' as const;
const args = { roomId: '!room:example.org' } as const;

describe('remote snapshot refcount', () => {
  it('starts the IPC subscription only for the first listener', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<string | null>(transport, channel, args, null);

    expect(transport.subscriptions).toHaveLength(0);
    const offFirst = store.subscribe(() => {});
    expect(transport.subscriptions).toHaveLength(1);
    const offSecond = store.subscribe(() => {});
    expect(transport.subscriptions).toHaveLength(1);

    offFirst();
    offSecond();
  });

  it('keeps the IPC subscription while one listener remains', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<string | null>(transport, channel, args, null);
    const offFirst = store.subscribe(() => {});
    store.subscribe(() => {});

    offFirst();

    expect(transport.subscriptions).toHaveLength(1);
    expect(transport.subscriptions[0]?.disposed).toBe(false);
  });

  it('closes the IPC subscription after the last listener leaves', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<string | null>(transport, channel, args, null);
    const offFirst = store.subscribe(() => {});
    const offSecond = store.subscribe(() => {});

    offFirst();
    expect(transport.subscriptions[0]?.disposed).toBe(false);
    offSecond();

    expect(transport.subscriptions[0]?.disposed).toBe(true);
  });

  it('tolerates a repeated unsubscribe without closing others', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<string | null>(transport, channel, args, null);
    const offFirst = store.subscribe(() => {});
    store.subscribe(() => {});

    offFirst();
    expect(() => offFirst()).not.toThrow();

    expect(transport.subscriptions).toHaveLength(1);
    expect(transport.subscriptions[0]?.disposed).toBe(false);
  });

  it('opens a fresh IPC subscription after everyone left', () => {
    const transport = createMockTransport();
    const store = createRemoteSnapshotStore<string | null>(transport, channel, args, null);

    const offFirst = store.subscribe(() => {});
    offFirst();
    store.subscribe(() => {});

    expect(transport.subscriptions).toHaveLength(2);
    expect(transport.subscriptions[0]?.disposed).toBe(true);
    expect(transport.subscriptions[1]?.disposed).toBe(false);
  });
});
