import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./Message.tsx', import.meta.url)), 'utf8');
const roomTimeline = readFileSync(
  fileURLToPath(new URL('../RoomTimeline.tsx', import.meta.url)),
  'utf8'
);

describe('message/timeline boundary', () => {
  it('MessageReportItem uses core.rooms.reportEvent + unwrapCoreResult', () => {
    const start = source.indexOf('export const MessageReportItem');
    const body = source.slice(start, source.indexOf('export type MessageProps', start));
    expect(body).toContain('core.rooms.reportEvent');
    expect(body).toContain('unwrapCoreResult');
    expect(body).not.toContain('mx.reportEvent');
    expect(body).toContain('reportState.status');
    expect(source).toContain('reason ? -100 : -50');
    expect(source).toContain('No reason provided');
    expect(source).toContain('Message has been reported to server.');
    expect(source).toContain('Failed to report message! Please try again.');
  });

  it('MessageSourceCodeItem uses core.timeline.source + formatTimelineSource', () => {
    const start = source.indexOf('export const MessageSourceCodeItem');
    const body = source.slice(start, source.indexOf('export const MessageCopyLinkItem', start));
    expect(body).toContain('useTimelineSource');
    expect(body).toContain('formatTimelineSource');
    expect(body).not.toContain('getEventEdits');
    expect(body).not.toContain('findEventById');
    expect(body).not.toContain('getTimelineForEvent');
    const useTimelineSource = readFileSync(
      fileURLToPath(new URL('./useTimelineSource.ts', import.meta.url)),
      'utf8'
    );
    expect(useTimelineSource).toContain('core.timeline.source');
  });

  it('canEditItem takes item + current user id, not raw client/event', () => {
    expect(source).toContain('canEditItem(timelineItem, mx.getUserId())');
    expect(source).not.toMatch(/canEditItem\(\s*mx\s*,/);
  });

  it('RoomTimeline uses roomId and no raw SDK handles', () => {
    expect(roomTimeline).not.toMatch(/\bRoomLike\b/);
    expect(roomTimeline).not.toContain('findEventById');
    expect(roomTimeline).not.toContain('getUnfilteredTimelineSet');
    expect(roomTimeline).not.toContain('EventTimelineSetLike');
    expect(roomTimeline).not.toMatch(/\bMatrixEventLike\b/);
    expect(roomTimeline).not.toMatch(/from\s+['"]matrix-js-sdk(?:\/[^'"]*)?['"]/);
    expect(roomTimeline).toContain('roomId');
  });

  it('RoomTimeline removes RoomTimeline raw room prop', () => {
    expect(roomTimeline).not.toMatch(/room:\s*RoomLike/);
    expect(roomTimeline).toContain('roomId: string');
  });

  it('reaction toggle uses ReactionCountView.events + core send/redact', () => {
    const start = roomTimeline.indexOf('const handleReactionToggle');
    const body = roomTimeline.slice(start, roomTimeline.indexOf('const handleEdit', start));
    expect(body).toContain('toggleReaction');
    expect(body).toContain('reactions');
    expect(body).not.toContain('getEventReactions');
    expect(body).not.toContain('factoryEventSentBy');
    expect(body).not.toContain('eventWithShortcode');
    const reactionToggle = readFileSync(
      fileURLToPath(new URL('./reactionToggle.ts', import.meta.url)),
      'utf8'
    );
    expect(reactionToggle).toContain('events');
    expect(reactionToggle).toContain('event.sender');
    expect(reactionToggle).toContain('myReaction.eventId');
    expect(reactionToggle).toContain('core.send.redact');
    expect(reactionToggle).toContain('core.send.reaction');
    expect(reactionToggle).toContain('notify');
  });

  it('useMatrixEventRenderer and EncryptedContent are not used by RoomTimeline', () => {
    expect(roomTimeline).not.toContain('useMatrixEventRenderer');
    expect(roomTimeline).not.toMatch(/<EncryptedContent\b/);
  });

  it('canEditItem signature in utils/room', () => {
    const roomUtil = readFileSync(
      fileURLToPath(new URL('../../../utils/room.ts', import.meta.url)),
      'utf8'
    );
    const start = roomUtil.indexOf('export const canEditItem');
    const body = roomUtil.slice(start, start + 400);
    expect(body).toContain('currentUserId');
    expect(body).not.toMatch(/mx:\s*MatrixClientLike/);
  });
});
