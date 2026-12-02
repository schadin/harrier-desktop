import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSnapshotStore, type HarrierCore, type TimelineItem } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CoreProvider } from '../../../hooks/useCore';
import { MessageUnsupportedContent, RedactedContent } from '../../../components/message';
import { Reply } from '../../../components/message/Reply';

vi.hoisted(() => {
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

const base = {
  roomId: '!room:example.org',
  sender: '@alice:example.org',
  timestamp: 1,
  eventType: 'm.room.message',
  preview: '',
};

const messageItem = (
  over: Partial<Extract<TimelineItem, { kind: 'message' }>> = {}
): TimelineItem => ({
  kind: 'message',
  eventId: '$e:example.org',
  ...base,
  content: { msgtype: 'm.text', body: 'hello', raw: { msgtype: 'm.text', body: 'hello' } },
  status: 'sent',
  ...over,
});

const makeCore = (): HarrierCore => {
  const members = createSnapshotStore<never[]>([]);
  return {
    rooms: { members: () => members },
    timeline: {
      observeEvent: () => createSnapshotStore<TimelineItem | null | undefined>(undefined),
    },
  } as unknown as HarrierCore;
};

describe('renderer behavior', () => {
  it('reply survival: replyTo/threadRoot preserved + Reply renders target', () => {
    const item = messageItem({
      replyTo: '$reply:example.org',
      threadRoot: '$thread:example.org',
      eventId: '$e',
    });
    expect(item.kind).toBe('message');
    if (item.kind !== 'message') throw new Error('nope');
    expect(item.replyTo).toBe('$reply:example.org');
    expect(item.threadRoot).toBe('$thread:example.org');

    const html = renderToStaticMarkup(
      <CoreProvider value={makeCore()}>
        <Reply
          roomId="!room:example.org"
          replyEventId={item.replyTo ?? '$reply:example.org'}
          replyItem={messageItem({
            eventId: '$reply:example.org',
            content: {
              msgtype: 'm.text',
              body: 'original',
              raw: { msgtype: 'm.text', body: 'original' },
            },
          })}
          threadRootId={item.threadRoot}
        />
      </CoreProvider>
    );
    expect(html).toContain('original');
    expect(html).toContain('data-event-id="$reply:example.org"');
    expect(html).toContain('data-event-id="$thread:example.org"');
  });

  it('redaction reason rendered', () => {
    const html = renderToStaticMarkup(<RedactedContent reason="spam" />);
    expect(html).toContain('spam');
    expect(html).toContain('This message has been deleted');
  });

  it('unsupported content rendered', () => {
    const html = renderToStaticMarkup(<MessageUnsupportedContent />);
    expect(html).toContain('Unsupported message');
  });

  it('unsupported relation kind preserved', () => {
    const item: TimelineItem = {
      kind: 'unsupported',
      eventId: '$u',
      ...base,
      eventType: 'org.example.custom',
      content: { foo: 1 },
      relation: { relType: 'm.reference', eventId: '$target' },
    };
    expect(item.kind).toBe('unsupported');
    if (item.kind !== 'unsupported') throw new Error('nope');
    expect(item.content).toEqual({ foo: 1 });
    expect(item.relation?.relType).toBe('m.reference');
    expect(item.relation?.eventId).toBe('$target');
  });

  it('encrypted original/effective source labels', async () => {
    const { formatTimelineSource } = await import('../../../utils/timelineSource');
    const original = {
      event_id: '$e',
      sender: '@a',
      type: 'm.room.encrypted',
      content: { ciphertext: 'x' },
    };
    const effective = {
      event_id: '$e',
      sender: '@a',
      type: 'm.room.message',
      content: { msgtype: 'm.text', body: 'secret' },
    };
    const out = JSON.parse(formatTimelineSource({ event: { original, effective }, edits: [] }));
    expect(Object.keys(out)).toEqual(['<== DECRYPTED_EVENT ==>', '<== ORIGINAL_EVENT ==>']);
    expect(out['<== ORIGINAL_EVENT ==>']).toEqual(original);
    expect(out['<== DECRYPTED_EVENT ==>']).toEqual(effective);
  });
});
