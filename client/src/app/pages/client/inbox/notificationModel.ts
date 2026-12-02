import type { JsonObject, MatrixEventView, NotificationView, TimelineItem } from '@harrier/core';
import { useCoreEvent } from '../../../hooks/useCoreTimeline';

export type NotificationRenderSource =
  | { readonly kind: 'timeline'; readonly item: TimelineItem }
  | { readonly kind: 'event'; readonly event: NotificationView['event'] };

export type NotificationRenderInput = {
  readonly notification: NotificationView;
  /** undefined = resolving, null = not found */
  readonly observed: TimelineItem | null | undefined;
};

export const resolveNotificationRenderSource = (
  input: NotificationRenderInput
): NotificationRenderSource => {
  const item = input.observed === undefined ? input.notification.timelineItem : input.observed;
  return item ? { kind: 'timeline', item } : { kind: 'event', event: input.notification.event };
};

export const getRedactionReason = (
  event: MatrixEventView | NotificationView['event']
): string | undefined => {
  const unsigned = event.unsigned as
    | { redacted_because?: { content?: { reason?: unknown } } }
    | undefined;
  const reason = unsigned?.redacted_because?.content?.reason;
  return typeof reason === 'string' ? reason : undefined;
};

export const getRelationFromContent = (
  content: JsonObject
):
  | {
      rel_type?: string;
      event_id?: string;
      'm.in_reply_to'?: { event_id?: string };
    }
  | undefined => {
  const relation = content['m.relates_to'];
  if (!relation || typeof relation !== 'object' || Array.isArray(relation)) return undefined;
  return relation as {
    rel_type?: string;
    event_id?: string;
    'm.in_reply_to'?: { event_id?: string };
  };
};

export const useNotificationRenderSource = (
  notification: NotificationView
): NotificationRenderSource => {
  const observed = useCoreEvent(
    notification.roomId,
    notification.eventId ?? '',
    Boolean(notification.eventId)
  );
  return resolveNotificationRenderSource({ notification, observed });
};
