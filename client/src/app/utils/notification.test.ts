import { describe, expect, it } from 'vitest';
import { extractMessagePreview, type NotificationPreviewInput } from './notification';

describe('extractMessagePreview', () => {
  it('returns text body with whitespace normalization', () => {
    const input: NotificationPreviewInput = {
      content: { msgtype: 'm.text', body: '  hello\n world  ' },
    };
    expect(extractMessagePreview(input)).toBe('hello world');
  });

  it('returns notice body same as text', () => {
    const input: NotificationPreviewInput = {
      content: { msgtype: 'm.notice', body: 'notice body' },
    };
    expect(extractMessagePreview(input)).toBe('notice body');
  });

  it('returns emote with prefix and fallback', () => {
    expect(extractMessagePreview({ content: { msgtype: 'm.emote', body: 'waves' } })).toBe(
      '* waves'
    );
    expect(extractMessagePreview({ content: { msgtype: 'm.emote', body: '' } })).toBe(
      'Sent an emote'
    );
  });

  it('returns fixed strings for media types and ignores body', () => {
    expect(extractMessagePreview({ content: { msgtype: 'm.image', body: 'x' } })).toBe(
      'Sent an image'
    );
    expect(extractMessagePreview({ content: { msgtype: 'm.video', body: 'x' } })).toBe(
      'Sent a video'
    );
    expect(extractMessagePreview({ content: { msgtype: 'm.audio', body: 'x' } })).toBe(
      'Sent an audio'
    );
    expect(extractMessagePreview({ content: { msgtype: 'm.file', body: 'x' } })).toBe(
      'Sent a file'
    );
  });

  it('returns location string', () => {
    expect(extractMessagePreview({ content: { msgtype: 'm.location', body: 'x' } })).toBe(
      'Sent a location'
    );
  });

  it('returns bad encrypted string', () => {
    expect(extractMessagePreview({ content: { msgtype: 'm.bad.encrypted', body: 'x' } })).toBe(
      'Unable to decrypt message'
    );
  });

  it('redacted dominates any content/msgtype', () => {
    expect(
      extractMessagePreview({
        content: { msgtype: 'm.text', body: 'secret' },
        redacted: true,
      })
    ).toBe('Message deleted');
  });

  it('handles unknown msgtype with and without body', () => {
    expect(extractMessagePreview({ content: { msgtype: 'm.custom', body: 'hi' } })).toBe('hi');
    expect(extractMessagePreview({ content: { msgtype: 'm.custom' } })).toBe('Sent a message');
  });

  it('truncates at 100 chars with ellipsis and collapses whitespace', () => {
    const exact100 = 'a'.repeat(100);
    const over100 = 'a'.repeat(101);
    expect(extractMessagePreview({ content: { msgtype: 'm.text', body: exact100 } })).toBe(
      exact100
    );
    expect(extractMessagePreview({ content: { msgtype: 'm.text', body: over100 } })).toBe(
      `${'a'.repeat(100)}…`
    );
    expect(extractMessagePreview({ content: { msgtype: 'm.text', body: 'line1\n\nline2' } })).toBe(
      'line1 line2'
    );
  });

  it('includes emote prefix in truncation limit', () => {
    const body = 'a'.repeat(99);
    expect(extractMessagePreview({ content: { msgtype: 'm.emote', body } })).toBe(
      `* ${'a'.repeat(98)}…`
    );
  });

  it('does not throw on non-string msgtype/body', () => {
    expect(extractMessagePreview({ content: { msgtype: 1, body: 2 } as never })).toBe(
      'Sent a message'
    );
    expect(extractMessagePreview({ content: { msgtype: 'm.text', body: { x: 1 } } as never })).toBe(
      'Sent a message'
    );
  });
});
