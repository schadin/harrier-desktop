import type { TimelineItem } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { canEditItem } from './room';

const message = (over: Partial<Extract<TimelineItem, { kind: 'message' }>> = {}): TimelineItem => ({
  kind: 'message',
  eventId: '$e:example.org',
  roomId: '!r:example.org',
  sender: '@alice:example.org',
  timestamp: 1,
  eventType: 'm.room.message',
  preview: 'hello',
  content: { msgtype: 'm.text', body: 'hello', raw: { msgtype: 'm.text', body: 'hello' } },
  status: 'sent',
  ...over,
});

describe('canEditItem', () => {
  it('takes item + current user id', () => {
    expect(canEditItem(message(), '@alice:example.org')).toBe(true);
    expect(canEditItem(message(), '@bob:example.org')).toBe(false);
    expect(canEditItem(message(), null)).toBe(false);
  });

  it('rejects non-message kinds', () => {
    expect(
      canEditItem(
        {
          kind: 'sticker',
          eventId: '$s',
          roomId: '!r',
          sender: '@alice:example.org',
          timestamp: 1,
          eventType: 'm.sticker',
          preview: '',
          content: {},
        },
        '@alice:example.org'
      )
    ).toBe(false);
  });

  it('rejects unsupported msgtype', () => {
    expect(
      canEditItem(
        message({
          content: { msgtype: 'm.image', body: 'x', raw: { msgtype: 'm.image', body: 'x' } },
        }),
        '@alice:example.org'
      )
    ).toBe(false);
  });
});
