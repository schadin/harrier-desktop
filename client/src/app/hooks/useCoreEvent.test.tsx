import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSnapshotStore, type HarrierCore, type TimelineItem } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CoreProvider } from './useCore';
import { useCoreEvent } from './useCoreTimeline';

const baseItem = (over: Partial<TimelineItem> = {}): TimelineItem =>
  ({
    kind: 'message',
    eventId: '$e:example.org',
    roomId: '!r:example.org',
    sender: '@alice:example.org',
    timestamp: 1,
    eventType: 'm.room.message',
    preview: 'hi',
    content: { msgtype: 'm.text', body: 'hi', raw: { msgtype: 'm.text', body: 'hi' } },
    status: 'sent',
    ...over,
  } as TimelineItem);

function Probe({ eventId, enabled = true }: { eventId: string; enabled?: boolean }) {
  const value = useCoreEvent('!r:example.org', eventId, enabled);
  let label = 'null';
  if (value === undefined) label = 'undefined';
  else if (value !== null) label = value.eventId;
  return <span>{label}</span>;
}

const render = (core: HarrierCore, eventId = '$e:example.org', enabled = true) =>
  renderToStaticMarkup(
    <CoreProvider value={core}>
      <Probe eventId={eventId} enabled={enabled} />
    </CoreProvider>
  );

describe('useCoreEvent', () => {
  it('uses timeline.observeEvent (not stale infinite query)', () => {
    const store = createSnapshotStore<TimelineItem | null | undefined>(undefined);
    const observeEvent = vi.fn(() => store);
    const core = { timeline: { observeEvent } } as unknown as HarrierCore;

    expect(render(core)).toBe('<span>undefined</span>');
    expect(observeEvent).toHaveBeenCalledWith('!r:example.org', '$e:example.org');
    expect((core.timeline as { event?: unknown }).event).toBeUndefined();
  });

  it('undefined → null → item', () => {
    const store = createSnapshotStore<TimelineItem | null | undefined>(undefined);
    const core = { timeline: { observeEvent: () => store } } as unknown as HarrierCore;

    expect(render(core)).toBe('<span>undefined</span>');

    store.publish(null);
    expect(render(core)).toBe('<span>null</span>');

    store.publish(baseItem());
    expect(render(core)).toBe('<span>$e:example.org</span>');
  });

  it('observable late decryption: store publishes updated item', () => {
    const store = createSnapshotStore<TimelineItem | null | undefined>(
      baseItem({ kind: 'encrypted' })
    );
    const core = { timeline: { observeEvent: () => store } } as unknown as HarrierCore;

    expect(render(core)).toBe('<span>$e:example.org</span>');

    // late decryption swaps encrypted → message in place; listener notified
    const listener = vi.fn();
    store.subscribe(listener);
    store.publish(baseItem({ kind: 'message' }));
    expect(listener).toHaveBeenCalled();
    expect(render(core)).toBe('<span>$e:example.org</span>');
  });
});

describe('useCoreEvent lazy observeEvent', () => {
  it('does not call observeEvent when enabled=false', () => {
    const observeEvent = vi.fn(() =>
      createSnapshotStore<TimelineItem | null | undefined>(undefined)
    );
    const core = { timeline: { observeEvent } } as unknown as HarrierCore;
    expect(render(core, '$e:example.org', false)).toBe('<span>undefined</span>');
    expect(observeEvent).not.toHaveBeenCalled();
  });

  it("does not call observeEvent when eventId===''", () => {
    const observeEvent = vi.fn(() =>
      createSnapshotStore<TimelineItem | null | undefined>(undefined)
    );
    const core = { timeline: { observeEvent } } as unknown as HarrierCore;
    expect(render(core, '')).toBe('<span>undefined</span>');
    expect(observeEvent).not.toHaveBeenCalled();
  });

  it("does not call observeEvent when eventId==='' and enabled=false", () => {
    const observeEvent = vi.fn(() =>
      createSnapshotStore<TimelineItem | null | undefined>(undefined)
    );
    const core = { timeline: { observeEvent } } as unknown as HarrierCore;
    expect(render(core, '', false)).toBe('<span>undefined</span>');
    expect(observeEvent).not.toHaveBeenCalled();
  });
});
