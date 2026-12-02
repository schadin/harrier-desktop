import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createSnapshotStore,
  type HarrierCore,
  type NotificationView,
  type TimelineItem,
} from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CoreProvider } from '../../../hooks/useCore';
import { resolveNotificationRenderSource, useNotificationRenderSource } from './notificationModel';

const baseEvent = (over: Partial<NotificationView['event']> = {}): NotificationView['event'] => ({
  event_id: '$e:example.org',
  room_id: '!r:example.org',
  sender: '@a:example.org',
  type: 'm.room.encrypted',
  content: { algorithm: 'm.megolm.v1.aes-sha2' },
  origin_server_ts: 1,
  ...over,
});

const notification = (over: Partial<NotificationView> = {}): NotificationView => ({
  id: 'n1',
  roomId: '!r:example.org',
  eventId: '$e:example.org',
  senderId: '@a:example.org',
  type: 'm.room.encrypted',
  content: { algorithm: 'm.megolm.v1.aes-sha2' },
  event: baseEvent(),
  timelineItem: null,
  timestamp: 1,
  read: false,
  ...over,
});

const messageItem = (
  over: Partial<Extract<TimelineItem, { kind: 'message' }>> = {}
): TimelineItem => ({
  kind: 'message',
  eventId: '$e:example.org',
  roomId: '!r:example.org',
  sender: '@a:example.org',
  timestamp: 1,
  eventType: 'm.room.encrypted',
  preview: 'hello',
  status: 'sent',
  edited: true,
  content: { msgtype: 'm.text', body: 'edited', raw: { msgtype: 'm.text', body: 'edited' } },
  ...over,
});

const redactedItem = (eventType = 'm.room.message'): TimelineItem => ({
  kind: 'redacted',
  eventId: '$e:example.org',
  roomId: '!r:example.org',
  sender: '@a:example.org',
  timestamp: 1,
  eventType,
  preview: 'Message deleted',
  redactionReason: 'spam',
});

describe('resolveNotificationRenderSource', () => {
  it('local redacted timelineItem wins over stale unredacted server event before resolving', () => {
    const source = resolveNotificationRenderSource({
      notification: notification({
        timelineItem: redactedItem(),
        event: baseEvent({ type: 'm.room.message', content: { msgtype: 'm.text', body: 'stale' } }),
      }),
      observed: undefined,
    });
    expect(source.kind).toBe('timeline');
    if (source.kind === 'timeline') expect(source.item.kind).toBe('redacted');
  });

  it('encrypted server event + local effective edit uses observed message item', () => {
    const source = resolveNotificationRenderSource({
      notification: notification({ type: 'm.room.encrypted', timelineItem: null }),
      observed: messageItem(),
    });
    expect(source.kind).toBe('timeline');
    if (source.kind === 'timeline') {
      expect(source.item.kind).toBe('message');
      if (source.item.kind === 'message') expect(source.item.edited).toBe(true);
    }
  });

  it('observed null falls back to raw event, not stale initial item', () => {
    const source = resolveNotificationRenderSource({
      notification: notification({ timelineItem: messageItem() }),
      observed: null,
    });
    expect(source.kind).toBe('event');
  });

  it('missing local timelineItem falls back to raw event', () => {
    const source = resolveNotificationRenderSource({
      notification: notification({ timelineItem: null }),
      observed: null,
    });
    expect(source.kind).toBe('event');
    if (source.kind === 'event') expect(source.event.type).toBe('m.room.encrypted');
  });
});

describe('useNotificationRenderSource', () => {
  const render = (core: HarrierCore, n: NotificationView) =>
    renderToStaticMarkup(
      <CoreProvider value={core}>
        <Probe notification={n} />
      </CoreProvider>
    );

  function Probe({ notification: n }: { notification: NotificationView }) {
    const source = useNotificationRenderSource(n);
    const label =
      source.kind === 'timeline' ? `timeline:${source.item.kind}` : `event:${source.event.type}`;
    return <span>{label}</span>;
  }

  it('subscribes to all notification events and reflects late decryption/redaction', () => {
    const store = createSnapshotStore<TimelineItem | null | undefined>(undefined);
    const observeEvent = vi.fn(() => store);
    const core = { timeline: { observeEvent } } as unknown as HarrierCore;
    const n = notification();

    expect(render(core, n)).toBe('<span>event:m.room.encrypted</span>');
    expect(observeEvent).toHaveBeenCalledWith('!r:example.org', '$e:example.org');

    store.publish(messageItem());
    expect(render(core, n)).toBe('<span>timeline:message</span>');

    store.publish(redactedItem());
    expect(render(core, n)).toBe('<span>timeline:redacted</span>');
  });

  it('missing local event resolves to null without context fetch', () => {
    const store = createSnapshotStore<TimelineItem | null | undefined>(undefined);
    const observeEvent = vi.fn(() => store);
    const event = vi.fn();
    const core = { timeline: { observeEvent, event } } as unknown as HarrierCore;

    expect(render(core, notification({ timelineItem: null }))).toBe(
      '<span>event:m.room.encrypted</span>'
    );
    store.publish(null);
    expect(render(core, notification({ timelineItem: null }))).toBe(
      '<span>event:m.room.encrypted</span>'
    );
    expect(event).not.toHaveBeenCalled();
  });
});
