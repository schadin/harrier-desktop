import type { JsonObject, MessageSearchEventView, TimelineItem } from '@harrier/core';
import { useCoreEvent } from '../../hooks/useCoreTimeline';
import { ResultItem } from './useMessageSearch';

export type SearchRenderSource =
  | {
      readonly kind: 'timeline';
      readonly item: TimelineItem;
      readonly mainEventId: string;
    }
  | {
      readonly kind: 'event';
      readonly event: MessageSearchEventView;
      readonly content: JsonObject;
      readonly mainEventId: string;
      readonly replyEventId?: string;
      readonly threadRootId?: string;
    };

export const getSearchRelation = (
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

export const getSearchMainEventId = (event: MessageSearchEventView): string => {
  const relation = getSearchRelation(event.content);
  if (relation?.rel_type === 'm.replace') return relation.event_id ?? event.event_id;
  return event.event_id;
};

export const getSearchFallbackContent = (event: MessageSearchEventView): JsonObject => {
  const relation = getSearchRelation(event.content);
  if (relation?.rel_type === 'm.replace') {
    const newContent = event.content['m.new_content'];
    if (newContent && typeof newContent === 'object' && !Array.isArray(newContent)) {
      return newContent as JsonObject;
    }
  }
  return event.content;
};

export const getSearchRedactionReason = (event: MessageSearchEventView): string | undefined => {
  const reason = event.unsigned?.redacted_because?.content?.reason;
  return typeof reason === 'string' ? reason : undefined;
};

export const resolveSearchRenderSource = (
  result: ResultItem,
  observed: TimelineItem | null | undefined
): SearchRenderSource => {
  const { event } = result;
  const relation = getSearchRelation(event.content);
  const mainEventId = getSearchMainEventId(event);
  if (observed) {
    return { kind: 'timeline', item: observed, mainEventId };
  }
  return {
    kind: 'event',
    event,
    content: getSearchFallbackContent(event),
    mainEventId,
    replyEventId: relation?.['m.in_reply_to']?.event_id,
    threadRootId: relation?.rel_type === 'm.thread' ? relation.event_id : undefined,
  };
};

export const useSearchRenderSource = (result: ResultItem): SearchRenderSource => {
  const mainEventId = getSearchMainEventId(result.event);
  const observed = useCoreEvent(result.event.room_id, mainEventId);
  return resolveSearchRenderSource(result, observed);
};
