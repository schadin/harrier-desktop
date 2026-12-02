import { IconName, IconSrc } from 'folds';

import type { HarrierCore, MemberView, RoomView, TimelineItem } from '@harrier/core';
import { toMediaRef } from './coreMedia';
import { MsgType } from '../../types/matrix/protocol';
import { RoomToParents, RoomType } from '../../types/matrix/room';

export const getAllParents = (roomToParents: RoomToParents, roomId: string): Set<string> => {
  const allParents = new Set<string>();

  const addAllParentIds = (rId: string) => {
    if (allParents.has(rId)) return;
    allParents.add(rId);

    const parents = roomToParents.get(rId);
    parents?.forEach((id) => addAllParentIds(id));
  };
  addAllParentIds(roomId);
  allParents.delete(roomId);
  return allParents;
};

export const mapParentWithChildren = (
  roomToParents: RoomToParents,
  roomId: string,
  children: string[]
) => {
  const allParents = getAllParents(roomToParents, roomId);
  children.forEach((childId) => {
    if (allParents.has(childId)) {
      // Space cycle detected.
      return;
    }
    const parents = roomToParents.get(childId) ?? new Set<string>();
    parents.add(roomId);
    roomToParents.set(childId, parents);
  });
};

export const getOrphanParents = (roomToParents: RoomToParents, roomId: string): string[] => {
  const parents = getAllParents(roomToParents, roomId);
  const orphanParents = Array.from(parents).filter(
    (parentRoomId) => !roomToParents.has(parentRoomId)
  );

  return orphanParents;
};

export const getRoomIconSrc = (
  icons: Record<IconName, IconSrc>,
  roomType?: string,
  joinRule?: string
): IconSrc => {
  if (roomType === RoomType.Space) {
    if (joinRule === 'public') return icons.SpaceGlobe;
    if (joinRule === 'invite' || joinRule === 'knock' || joinRule === 'private') {
      return icons.SpaceLock;
    }
    return icons.Space;
  }

  if (roomType === RoomType.Call) {
    if (joinRule === 'public') return icons.VolumeHighGlobe;
    if (joinRule === 'invite' || joinRule === 'knock' || joinRule === 'private') {
      return icons.VolumeHighLock;
    }
    return icons.VolumeHigh;
  }

  if (joinRule === 'public') return icons.HashGlobe;
  if (joinRule === 'invite' || joinRule === 'knock' || joinRule === 'private') {
    return icons.HashLock;
  }
  return icons.Hash;
};

export const getRoomAvatarUrl = (
  core: HarrierCore,
  room: RoomView,
  size: 32 | 96 = 32,
  useAuthentication = false
): string | undefined => {
  const mxcUrl = room.avatarMxc;
  return mxcUrl
    ? core.media.url(toMediaRef(mxcUrl, { width: size, height: size, resizeMethod: 'crop' }), {
        useAuthentication,
        allowDirectLinks: false,
        allowRedirects: false,
      }) ?? undefined
    : undefined;
};

export const getDirectRoomAvatarUrl = (
  core: HarrierCore,
  room: RoomView,
  size: 32 | 96 = 32,
  useAuthentication = false
): string | undefined => {
  const mxcUrl = room.dmAvatarMxc;

  if (!mxcUrl) {
    return getRoomAvatarUrl(core, room, size, useAuthentication);
  }

  return (
    core.media.url(toMediaRef(mxcUrl, { width: size, height: size, resizeMethod: 'crop' }), {
      useAuthentication,
      allowDirectLinks: false,
      allowRedirects: false,
    }) ?? undefined
  );
};

export const trimReplyFromBody = (body: string): string => {
  const match = body.match(/^> <.+?> .+\n(>.*\n)*?\n/m);
  if (!match) return body;
  return body.slice(match[0].length);
};

export const trimReplyFromFormattedBody = (formattedBody: string): string => {
  const suffix = '</mx-reply>';
  const i = formattedBody.lastIndexOf(suffix);
  if (i < 0) {
    return formattedBody;
  }
  return formattedBody.slice(i + suffix.length);
};

export const parseReplyBody = (userId: string, body: string) =>
  `> <${userId}> ${body.replace(/\n/g, '\n> ')}\n\n`;

export const parseReplyFormattedBody = (
  roomId: string,
  userId: string,
  eventId: string,
  formattedBody: string
): string => {
  const replyToLink = `<a href="https://matrix.to/#/${encodeURIComponent(
    roomId
  )}/${encodeURIComponent(eventId)}">In reply to</a>`;
  const userLink = `<a href="https://matrix.to/#/${encodeURIComponent(userId)}">${userId}</a>`;

  return `<mx-reply><blockquote>${replyToLink}${userLink}<br />${formattedBody}</blockquote></mx-reply>`;
};

export const getMemberDisplayNameFromMembers = (
  members: readonly MemberView[],
  userId: string
): string | undefined => {
  const member = members.find((entry) => entry.userId === userId);
  const name = member?.rawDisplayName;
  if (name === userId) return undefined;
  return name;
};

export const getMemberAvatarMxcFromMembers = (
  members: readonly MemberView[],
  userId: string
): string | undefined => members.find((entry) => entry.userId === userId)?.avatarMxc;

export const isMembershipContentChanged = (
  content: { membership?: unknown; reason?: unknown },
  prevContent: { membership?: unknown; reason?: unknown }
): boolean =>
  content.membership !== prevContent.membership || content.reason !== prevContent.reason;

export const getReactionContent = (eventId: string, key: string, shortcode?: string) => ({
  'm.relates_to': {
    event_id: eventId,
    key,
    rel_type: 'm.annotation',
  },
  shortcode,
});

export const canEditItem = (
  item: TimelineItem,
  currentUserId: string | null | undefined
): boolean =>
  item.kind === 'message' &&
  item.sender === currentUserId &&
  (item.replyTo === undefined || item.threadRoot !== undefined) &&
  (item.content.msgtype === MsgType.Text ||
    item.content.msgtype === MsgType.Emote ||
    item.content.msgtype === MsgType.Notice);

export const getMentionContent = (userIds: string[], room: boolean) => {
  const mMentions: { user_ids?: string[]; room?: boolean } = {};
  if (userIds.length > 0) {
    mMentions.user_ids = userIds;
  }
  if (room) {
    mMentions.room = true;
  }

  return mMentions;
};
