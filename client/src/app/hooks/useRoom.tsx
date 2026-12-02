import React, { createContext, ReactNode, useContext, useSyncExternalStore } from 'react';
import type { RoomView } from '@harrier/core';
import { useCore } from './useCore';
import { useCoreRoom } from './useCoreRoom';

const RoomIdContext = createContext<string | null>(null);

type RoomProviderProps = {
  value: string;
  children: ReactNode;
};
export function RoomProvider({ value, children }: RoomProviderProps) {
  return <RoomIdContext.Provider value={value}>{children}</RoomIdContext.Provider>;
}

export function useRoomId(): string {
  const roomId = useContext(RoomIdContext);
  if (!roomId) throw new Error('Room not provided!');
  return roomId;
}

export function useCoreRoomFromContext(): RoomView | null {
  const core = useCore();
  const roomId = useRoomId();
  const store = core.rooms.room(roomId);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot).value;
}

export function useRequiredCoreRoomFromContext(): RoomView {
  const roomId = useRoomId();
  const room = useCoreRoom(roomId);
  if (!room) throw new Error(`Room ${roomId} not found!`);
  return room;
}

const IsDirectRoomContext = createContext<boolean>(false);

export const IsDirectRoomProvider = IsDirectRoomContext.Provider;

export const useIsDirectRoom = () => {
  const direct = useContext(IsDirectRoomContext);

  return direct;
};
