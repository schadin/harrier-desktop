import { CoreError } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { createTauriCore } from './core';
import { createMockTransport } from './testing/mockTransport';

const roomId = '!room:example.org';
const timelineView = { roomId, items: [], hasBackwardHistory: true };

const flush = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

describe('timeline.paginateBackward', () => {
  it('waits for the initial snapshot before calling core_paginate_backward', async () => {
    const transport = createMockTransport();
    transport.onInvoke('core_paginate_backward', () => undefined);
    const core = createTauriCore(transport);
    core.timeline.timeline(roomId).subscribe(() => {});

    const pending = core.timeline.paginateBackward(roomId, 20);
    await flush();
    expect(transport.commandedCommands()).not.toContain('core_paginate_backward');

    transport.emit('core:timeline', { revision: 1, value: timelineView });
    const result = await pending;

    expect(result).toEqual({ ok: true, value: undefined });
    expect(transport.invocations).toEqual([
      { command: 'core_paginate_backward', args: { roomId, limit: 20 } },
    ]);
  });

  it('returns the CoreError DTO of a failed pagination', async () => {
    const transport = createMockTransport();
    transport.failInvoke('core_paginate_backward', {
      code: 'network',
      message: 'Server unreachable',
      retryable: true,
    });
    const core = createTauriCore(transport);
    core.timeline.timeline(roomId).subscribe(() => {});
    transport.emit('core:timeline', { revision: 1, value: timelineView });

    const result = await core.timeline.paginateBackward(roomId, 20);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a failed pagination');
    expect(result.error).toBeInstanceOf(CoreError);
    expect(result.error).toMatchObject({ code: 'network', retryable: true });
  });

  it('rejects pagination outside the read-only profile', async () => {
    const transport = createMockTransport();
    const core = createTauriCore(transport);

    const result = await core.timeline.paginateForward(roomId, 20);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected unsupported');
    expect(result.error.code).toBe('unsupported');
    expect(transport.invocations).toHaveLength(0);
  });
});
