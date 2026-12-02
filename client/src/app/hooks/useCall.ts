import {
  createSnapshotStore,
  type CallParticipantView,
  type CallView,
  type HarrierCore,
  type IncomingCallView,
} from '@harrier/core';
import { useMemo, useSyncExternalStore } from 'react';
import { useCore } from './useCore';

const emptyCallStore = createSnapshotStore<CallView | null>(null);
const emptyIncomingStore = createSnapshotStore<IncomingCallView | null>(null);

export const hasCallSupport = (core: HarrierCore): boolean =>
  core.capabilities.calls && core.calls !== undefined;

export const useCoreCallSession = (roomId: string): CallView | null => {
  const core = useCore();
  const store = useMemo(() => core.calls?.session(roomId) ?? emptyCallStore, [core, roomId]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot).value;
};

export const useCoreCallMembers = (roomId: string): readonly CallParticipantView[] =>
  useCoreCallSession(roomId)?.participants ?? [];

export const useCoreIncomingCall = (): IncomingCallView | null => {
  const core = useCore();
  const store = useMemo(() => core.calls?.incoming ?? emptyIncomingStore, [core]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot).value;
};
