import type {
  MemberView,
  RoomView,
  SessionView,
  TimelineItem,
  TimelineView,
  UnreadCountView,
  UserProfileView,
} from '@harrier/core';
import { factoryRoomIdByActivity } from '@harrier/core';
import { getMxIdLocalPart } from '../../../utils/matrix';
import { PaletteCategory, PaletteItem, ScoredPaletteItem } from './types';

export type UnreadPreview = {
  sender: string;
  body: string;
};

export type UnreadPreviewLabels = {
  image: string;
  video: string;
  audio: string;
  file: string;
  sticker: string;
  redacted: string;
  encrypted: string;
};

const PREVIEW_BODY_LIMIT = 120;
export const UNREAD_LIST_LIMIT = 30;

const msgTypeToLabelKey = (msgtype: string): keyof UnreadPreviewLabels | undefined => {
  switch (msgtype) {
    case 'm.image':
      return 'image';
    case 'm.video':
      return 'video';
    case 'm.audio':
      return 'audio';
    case 'm.file':
      return 'file';
    default:
      return undefined;
  }
};

type UnreadTimelineItem = Extract<
  TimelineItem,
  { kind: 'message' | 'encrypted' | 'sticker' | 'redacted' }
>;

const MESSAGE_EVENT_TYPES = ['m.room.message', 'm.room.encrypted', 'm.sticker'];

const isMessageItem = (item: TimelineItem): item is UnreadTimelineItem =>
  item.kind === 'message' ||
  item.kind === 'encrypted' ||
  item.kind === 'sticker' ||
  (item.kind === 'redacted' && MESSAGE_EVENT_TYPES.includes(item.eventType));

const getMessagePreviewBody = (item: UnreadTimelineItem, labels: UnreadPreviewLabels): string => {
  if (item.kind === 'redacted') return labels.redacted;
  if (item.kind === 'encrypted') return labels.encrypted;
  if (item.kind === 'sticker') return labels.sticker;

  const labelKey = msgTypeToLabelKey(item.content.msgtype);
  if (labelKey) return labels[labelKey];

  const { body } = item.content;
  if (!body) return labels.encrypted;
  return body.length > PREVIEW_BODY_LIMIT ? `${body.slice(0, PREVIEW_BODY_LIMIT)}…` : body;
};

const getEventSenderName = (
  members: readonly MemberView[],
  profiles: Readonly<Record<string, UserProfileView>>,
  senderId: string
): string => {
  const member = members.find(({ userId }) => userId === senderId);
  if (member?.displayName) return member.displayName;
  const profile = profiles[senderId];
  if (profile?.displayName) return profile.displayName;
  return getMxIdLocalPart(senderId) ?? senderId;
};

export type UnreadPreviewInput = {
  readonly session: SessionView | null;
  readonly timeline: TimelineView;
  readonly members: readonly MemberView[];
  readonly profiles: Readonly<Record<string, UserProfileView>>;
};

const getFirstUnreadEvent = (
  session: SessionView | null,
  timeline: TimelineView
): UnreadTimelineItem | undefined => {
  const myUserId = session?.userId;
  if (!myUserId) return undefined;
  const startIndex = timeline.unreadStartIndex ?? 0;
  return timeline.items
    .slice(startIndex)
    .find((item): item is UnreadTimelineItem => item.sender !== myUserId && isMessageItem(item));
};

export const getUnreadPreview = (
  input: UnreadPreviewInput,
  labels: UnreadPreviewLabels
): UnreadPreview | undefined => {
  const firstUnread = getFirstUnreadEvent(input.session, input.timeline);
  if (!firstUnread) return undefined;
  return {
    sender: getEventSenderName(input.members, input.profiles, firstUnread.sender),
    body: getMessagePreviewBody(firstUnread, labels),
  };
};

export type UnreadPaletteRoomInput = {
  readonly item: PaletteItem;
  readonly room: RoomView | null;
  readonly timeline: TimelineView;
  readonly members: readonly MemberView[];
  readonly profiles: Readonly<Record<string, UserProfileView>>;
  readonly unread: UnreadCountView;
};

export const buildUnreadPaletteItems = (
  session: SessionView | null,
  rooms: readonly UnreadPaletteRoomInput[],
  labels: UnreadPreviewLabels
): ScoredPaletteItem[] => {
  const unreadItems: ScoredPaletteItem[] = [];

  rooms.forEach(({ item, timeline, members, profiles, unread }) => {
    if (item.category !== PaletteCategory.Rooms) return;
    const { roomId } = item;
    if (!roomId) return;
    if (unread.total === 0 && unread.highlight === 0) return;

    const preview = getUnreadPreview({ session, timeline, members, profiles }, labels);
    const itemWithPreview: PaletteItem = preview
      ? { ...item, preview: `${preview.sender}: ${preview.body}` }
      : item;

    unreadItems.push({
      item: itemWithPreview,
      score: unread.highlight * 1000 + unread.total,
    });
  });

  const byActivity = factoryRoomIdByActivity((roomId) => {
    const room = rooms.find((entry) => entry.item.roomId === roomId)?.room;
    return room ? { name: room.name, lastActiveTimestamp: room.lastActiveTimestamp } : undefined;
  });

  unreadItems.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return byActivity(a.item.roomId ?? '', b.item.roomId ?? '');
  });

  return unreadItems.slice(0, UNREAD_LIST_LIMIT);
};

export const matchUnreadItem = (item: PaletteItem, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [item.title, item.subtitle ?? '', item.preview ?? '', ...item.keywords]
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
};
