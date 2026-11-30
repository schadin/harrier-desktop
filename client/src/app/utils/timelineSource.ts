import type { TimelineEventSourceView, TimelineSourceView } from '@harrier/core';

const ENCRYPTED_EVENT_TYPE = 'm.room.encrypted';
const DECRYPTED_EVENT_LABEL = '<== DECRYPTED_EVENT ==>';
const ORIGINAL_EVENT_LABEL = '<== ORIGINAL_EVENT ==>';
const MAIN_EVENT_LABEL = '<== MAIN_EVENT ==>';
const REPLACEMENT_EVENT_PREFIX = '<== REPLACEMENT_EVENT_';
const REPLACEMENT_EVENT_SUFFIX = ' ==>';

const formatEventSource = (source: TimelineEventSourceView): unknown => {
  const { original, effective } = source;
  if (original.type === ENCRYPTED_EVENT_TYPE) {
    return {
      [DECRYPTED_EVENT_LABEL]: effective,
      [ORIGINAL_EVENT_LABEL]: original,
    };
  }
  return original;
};

/**
 * Pure formatter preserving the exact View Source output:
 * existing JSON labels, order and two-space indentation.
 */
export const formatTimelineSource = (source: TimelineSourceView | null): string => {
  if (!source) return 'null';

  const main = formatEventSource(source.event);
  if (source.edits.length === 0) {
    return JSON.stringify(main, null, 2);
  }

  const content: Record<string, unknown> = { [MAIN_EVENT_LABEL]: main };
  source.edits.forEach((edit, index) => {
    content[`${REPLACEMENT_EVENT_PREFIX}${index + 1}${REPLACEMENT_EVENT_SUFFIX}`] =
      formatEventSource(edit);
  });

  return JSON.stringify(content, null, 2);
};
