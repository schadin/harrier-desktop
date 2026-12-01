import type { MemberView } from '@harrier/core';

import type { MentionsData } from '../../components/editor/output';
import { getMxIdLocalPart } from '../../utils/matrix';
import { getMemberDisplayNameFromMembers } from '../../utils/room';

/** Preserves the legacy rule: add the reply author unless it is the sender. */
export const addReplyMention = (
  mentions: MentionsData,
  replyUserId: string | undefined,
  myUserId: string | null
): void => {
  if (replyUserId && replyUserId !== myUserId) mentions.users.add(replyUserId);
};

/** Preserves getMemberDisplayName: raw name, then localpart, then full MXID. */
export const resolveReplyDisplayName = (
  members: readonly MemberView[],
  replyUserId: string | undefined
): string =>
  getMemberDisplayNameFromMembers(members, replyUserId ?? '') ??
  getMxIdLocalPart(replyUserId ?? '') ??
  replyUserId ??
  '';
