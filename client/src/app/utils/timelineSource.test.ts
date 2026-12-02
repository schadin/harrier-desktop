import type { MatrixEventView, TimelineEventSourceView, TimelineSourceView } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { formatTimelineSource } from './timelineSource';

const ORIGINAL: MatrixEventView = {
  event_id: '$event:example.org',
  sender: '@alice:example.org',
  type: 'm.room.message',
  content: { msgtype: 'm.text', body: 'hello' },
  origin_server_ts: 1700000000000,
  room_id: '!room:example.org',
};

const messageSource = (original: MatrixEventView = ORIGINAL): TimelineEventSourceView => ({
  original,
  effective: original,
});

describe('formatTimelineSource', () => {
  it('formats a plain event as two-space JSON', () => {
    const source: TimelineSourceView = { event: messageSource(), edits: [] };

    expect(formatTimelineSource(source)).toBe(JSON.stringify(ORIGINAL, null, 2));
  });

  it('keeps exact existing labels and order for edits', () => {
    const edit: TimelineEventSourceView = {
      original: {
        ...ORIGINAL,
        event_id: '$edit:example.org',
        type: 'm.room.message',
        content: {
          msgtype: 'm.text',
          body: 'edited',
          'm.new_content': { msgtype: 'm.text', body: 'edited' },
        },
      },
      effective: { ...ORIGINAL, content: { msgtype: 'm.text', body: 'edited' } },
    };
    const source: TimelineSourceView = { event: messageSource(), edits: [edit] };

    const parsed = JSON.parse(formatTimelineSource(source));

    expect(Object.keys(parsed)).toEqual(['<== MAIN_EVENT ==>', '<== REPLACEMENT_EVENT_1 ==>']);
    expect(parsed['<== MAIN_EVENT ==>']).toEqual(ORIGINAL);
  });

  it('emits encrypted original/effective pairs with exact labels', () => {
    const original = {
      ...ORIGINAL,
      type: 'm.room.encrypted',
      content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: '...' },
    };
    const effective = {
      ...ORIGINAL,
      type: 'm.room.message',
      content: { msgtype: 'm.text', body: 'secret' },
    };
    const source: TimelineSourceView = { event: { original, effective }, edits: [] };

    const parsed = JSON.parse(formatTimelineSource(source));

    expect(Object.keys(parsed)).toEqual(['<== DECRYPTED_EVENT ==>', '<== ORIGINAL_EVENT ==>']);
    expect(parsed['<== DECRYPTED_EVENT ==>']).toEqual(effective);
    expect(parsed['<== ORIGINAL_EVENT ==>']).toEqual(original);
  });

  it('returns null source as empty', () => {
    expect(formatTimelineSource(null)).toBe('null');
  });
});
