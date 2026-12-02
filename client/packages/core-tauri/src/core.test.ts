import { describe, expect, it } from 'vitest';
import { createTauriCore } from './core';
import { createMockTransport } from './testing/mockTransport';

const roomId = '!room:example.org';

describe('createTauriCore', () => {
  it('reports read-only Rust capabilities', () => {
    const core = createTauriCore(createMockTransport());

    expect(core.capabilities).toEqual({
      readOnly: true,
      calls: false,
      threads: false,
      crypto: false,
    });
  });

  it('starts with safe snapshots and no IPC traffic', () => {
    const transport = createMockTransport();

    const core = createTauriCore(transport);

    expect(core.auth.sync.getSnapshot()).toEqual({ revision: 0, value: { phase: 'idle' } });
    expect(core.auth.session.getSnapshot()).toEqual({ revision: 0, value: null });
    expect(core.rooms.all.getSnapshot()).toEqual({ revision: 0, value: [] });
    expect(core.rooms.list.getSnapshot()).toEqual({ revision: 0, value: [] });
    expect(core.rooms.room(roomId).getSnapshot()).toEqual({ revision: 0, value: null });
    expect(core.timeline.timeline(roomId).getSnapshot()).toMatchObject({
      revision: 0,
      value: { roomId, items: [] },
    });
    expect(transport.invocations).toHaveLength(0);
    expect(transport.subscriptions).toHaveLength(0);
  });
});
