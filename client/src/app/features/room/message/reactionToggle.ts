import type { HarrierCore, ReactionCountView } from '@harrier/core';
import { notifySendError } from '../../../utils/send';

export type NotifySendError = (error: unknown) => void;

/**
 * Reaction toggle preserving current UI semantics:
 * find own reaction event id from ReactionCountView.events,
 * redact own reaction, otherwise send once. Errors -> notifySendError.
 */
export const toggleReaction = async (
  core: HarrierCore,
  roomId: string,
  targetEventId: string,
  key: string,
  shortcode: string | undefined,
  reactions: readonly ReactionCountView[] | undefined,
  userId: string | null | undefined,
  notify: NotifySendError = notifySendError
): Promise<void> => {
  const reaction = (reactions ?? []).find((entry) => entry.key === key);
  const myReaction = reaction?.events.find((event) => event.sender === userId);

  try {
    if (myReaction) {
      const result = await core.send.redact(roomId, myReaction.eventId);
      if (!result.ok) notify(result.error);
      return;
    }
    const rShortcode = shortcode || reaction?.events.find((event) => event.shortcode)?.shortcode;
    const result = await core.send.reaction(roomId, targetEventId, key, rShortcode);
    if (!result.ok) notify(result.error);
  } catch (error) {
    notify(error);
  }
};
