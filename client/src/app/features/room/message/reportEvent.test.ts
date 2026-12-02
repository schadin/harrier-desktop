import type { HarrierCore } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { reportEvent } from './reportEvent';

describe('reportEvent', () => {
  it('uses core.rooms.reportEvent + unwrapCoreResult', async () => {
    const reportEventFn = vi.fn(() => Promise.resolve({ ok: true, value: undefined }));
    const core = { rooms: { reportEvent: reportEventFn } } as unknown as HarrierCore;

    await reportEvent(core, '!room', '$event', -100, 'spam');

    expect(reportEventFn).toHaveBeenCalledWith('!room', '$event', -100, 'spam');
  });

  it('throws unwrapped error', async () => {
    const core = {
      rooms: { reportEvent: () => Promise.resolve({ ok: false, error: new Error('x') }) },
    } as unknown as HarrierCore;
    await expect(reportEvent(core, '!room', '$e', -50, 'No reason provided')).rejects.toThrow('x');
  });
});
