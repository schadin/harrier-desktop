import { useMemo } from 'react';
import { AccountDataEvent, MDirectContent } from '../../types/matrix/accountData';
import { useAccountData } from './useAccountData';
import { useAllJoinedRoomsSet } from './useAllJoinedRoomsSet';
import { useGetCoreRoom } from './useGetCoreRoom';

export const useDirectUsers = (): string[] => {
  const directEvent = useAccountData(AccountDataEvent.Direct);
  const content = directEvent as MDirectContent | null;

  const allJoinedRooms = useAllJoinedRoomsSet();
  const getRoom = useGetCoreRoom(allJoinedRooms);

  const users = useMemo(() => {
    if (!content || typeof content !== 'object') return [];

    const u = Object.keys(content).filter((userId) => {
      const rooms = content[userId];
      if (!Array.isArray(rooms)) return false;
      const hasDM = rooms.some((roomId) => typeof roomId === 'string' && !!getRoom(roomId));
      return hasDM;
    });

    return u;
  }, [content, getRoom]);

  return users;
};
