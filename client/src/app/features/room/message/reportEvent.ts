import type { HarrierCore } from '@harrier/core';
import { unwrapCoreResult } from '../../../utils/coreRoomActions';

export const reportEvent = (
  core: HarrierCore,
  roomId: string,
  eventId: string,
  score: number,
  reason: string
): Promise<void> => unwrapCoreResult(core.rooms.reportEvent(roomId, eventId, score, reason));
