import { useEffect, useState } from 'react';
import type { HarrierCore, TimelineSourceView } from '@harrier/core';

export type TimelineSourceState = {
  source: TimelineSourceView | null;
  error: boolean;
};

export const useTimelineSource = (
  core: HarrierCore,
  roomId: string,
  eventId: string,
  open: boolean
): TimelineSourceState => {
  const [source, setSource] = useState<TimelineSourceView | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) {
      setSource(null);
      setError(false);
      return undefined;
    }

    let cancelled = false;
    setSource(null);
    setError(false);

    const sourcePromise = core.timeline.source(roomId, eventId);
    sourcePromise
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setSource(result.value);
        } else {
          setSource(null);
          setError(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSource(null);
        setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [core, roomId, eventId, open]);

  return { source, error };
};
