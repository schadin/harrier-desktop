import { createSnapshotStore } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';

describe('timeline structural sharing', () => {
  it('preserves identity when published value is structurally equal', () => {
    const store = createSnapshotStore({ kind: 'message', eventId: '$e', nested: [1, 2] });
    const first = store.getSnapshot().value;
    const listener = vi.fn();
    store.subscribe(listener);
    store.publish({ kind: 'message', eventId: '$e', nested: [1, 2] });
    expect(store.getSnapshot().value).toBe(first);
    expect(listener).not.toHaveBeenCalled();
  });
});
