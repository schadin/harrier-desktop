import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createSnapshotStore,
  type HarrierCore,
  type MessageSearchEventView,
  type TimelineItem,
} from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CoreProvider } from '../../hooks/useCore';
import { ResultItem } from './useMessageSearch';
import {
  getSearchFallbackContent,
  getSearchMainEventId,
  resolveSearchRenderSource,
  useSearchRenderSource,
} from './searchResultModel';

const searchEvent = (over: Partial<MessageSearchEventView> = {}): MessageSearchEventView => ({
  event_id: '$e:ex.org',
  room_id: '!r:ex.org',
  sender: '@a:ex.org',
  type: 'm.room.message',
  content: { msgtype: 'm.text', body: 'hello' },
  origin_server_ts: 1,
  ...over,
});

const result = (event: MessageSearchEventView): ResultItem => ({
  rank: 1,
  event,
  context: {},
});

const messageItem = (
  over: Partial<Extract<TimelineItem, { kind: 'message' }>> = {}
): TimelineItem => ({
  kind: 'message',
  eventId: '$target:ex.org',
  roomId: '!r:ex.org',
  sender: '@a:ex.org',
  timestamp: 1,
  eventType: 'm.room.message',
  preview: 'edited',
  status: 'sent',
  edited: true,
  content: { msgtype: 'm.text', body: 'edited', raw: { msgtype: 'm.text', body: 'edited' } },
  ...over,
});

describe('searchResultModel', () => {
  it('edit-result fallback uses m.new_content and main target id', () => {
    const ev = searchEvent({
      event_id: '$edit:ex.org',
      content: {
        msgtype: 'm.text',
        body: 'old',
        'm.relates_to': { rel_type: 'm.replace', event_id: '$target:ex.org' },
        'm.new_content': { msgtype: 'm.text', body: 'edited' },
      },
    });
    expect(getSearchMainEventId(ev)).toBe('$target:ex.org');
    expect(getSearchFallbackContent(ev)).toEqual({ msgtype: 'm.text', body: 'edited' });
    const source = resolveSearchRenderSource(result(ev), null);
    expect(source.kind).toBe('event');
    if (source.kind === 'event') {
      expect(source.mainEventId).toBe('$target:ex.org');
      expect(source.content).toEqual({ msgtype: 'm.text', body: 'edited' });
    }
  });

  it('observable effective item wins over stale search body', () => {
    const ev = searchEvent({ content: { msgtype: 'm.text', body: 'stale' } });
    const source = resolveSearchRenderSource(result(ev), messageItem());
    expect(source.kind).toBe('timeline');
    if (source.kind === 'timeline') expect(source.item.kind).toBe('message');
  });

  it('observed undefined shows search fallback', () => {
    const source = resolveSearchRenderSource(result(searchEvent()), undefined);
    expect(source.kind).toBe('event');
  });

  it('observed null preserves search fallback without context', () => {
    const source = resolveSearchRenderSource(result(searchEvent()), null);
    expect(source.kind).toBe('event');
  });

  it('observable redacted wins; raw unsigned gives redacted reason', () => {
    const ev = searchEvent({ unsigned: { redacted_because: { content: { reason: 'spam' } } } });
    const raw = resolveSearchRenderSource(result(ev), null);
    expect(raw.kind).toBe('event');
    const item: TimelineItem = {
      kind: 'redacted',
      eventId: '$e:ex.org',
      roomId: '!r:ex.org',
      sender: '@a:ex.org',
      timestamp: 1,
      eventType: 'm.room.message',
      preview: 'Message deleted',
      redactionReason: 'spam',
    };
    const obs = resolveSearchRenderSource(result(ev), item);
    expect(obs.kind).toBe('timeline');
  });
});

describe('useSearchRenderSource', () => {
  function Probe({ r }: { r: ResultItem }) {
    const source = useSearchRenderSource(r);
    return <span>{source.kind === 'timeline' ? source.item.kind : 'event'}</span>;
  }

  it('observes main target id, not edit event id', () => {
    const store = createSnapshotStore<TimelineItem | null | undefined>(undefined);
    const observeEvent = vi.fn(() => store);
    const event = vi.fn();
    const core = { timeline: { observeEvent, event } } as unknown as HarrierCore;
    const ev = searchEvent({
      event_id: '$edit:ex.org',
      content: {
        'm.relates_to': { rel_type: 'm.replace', event_id: '$target:ex.org' },
        'm.new_content': { msgtype: 'm.text', body: 'edited' },
      },
    });
    const html = renderToStaticMarkup(
      <CoreProvider value={core}>
        <Probe r={result(ev)} />
      </CoreProvider>
    );
    expect(html).toBe('<span>event</span>');
    expect(observeEvent).toHaveBeenCalledWith('!r:ex.org', '$target:ex.org');
    expect(event).not.toHaveBeenCalled();
  });
});
