import React from 'react';
import { Chip, Icon, Icons, Text } from 'folds';
import { useAtomValue } from 'jotai';
import { RoomIcon } from '../../components/room-avatar';
import { roomToParentsAtom } from '../../state/room/roomToParents';
import { getAllParents } from '../../utils/room';
import { guessPerfectParent } from '../../utils/coreRoomNavigation';
import { useOrphanSpaces } from '../../state/hooks/roomList';
import { useCore } from '../../hooks/useCore';
import { allRoomsAtom } from '../../state/room-list/roomList';
import { mDirectAtom } from '../../state/mDirectList';
import { useAllJoinedRoomsSet } from '../../hooks/useAllJoinedRoomsSet';
import { useGetCoreRoom } from '../../hooks/useGetCoreRoom';
import { useRoomNavigate } from '../../hooks/useRoomNavigate';
import { useCoreRoom } from '../../hooks/useCoreRoom';

type CallRoomNameProps = {
  roomId: string;
};
export function CallRoomName({ roomId }: CallRoomNameProps) {
  const core = useCore();
  const room = useCoreRoom(roomId);
  const roomToParents = useAtomValue(roomToParentsAtom);
  const orphanSpaces = useOrphanSpaces(allRoomsAtom, roomToParents);
  const mDirects = useAtomValue(mDirectAtom);
  const dm = mDirects.has(roomId);

  const allRoomsSet = useAllJoinedRoomsSet();
  const getRoom = useGetCoreRoom(allRoomsSet);

  const allParents = getAllParents(roomToParents, roomId);
  const orphanParents = allParents && orphanSpaces.filter((o) => allParents.has(o));
  const perfectOrphanParent = orphanParents && guessPerfectParent(core, roomId, orphanParents);

  const { navigateRoom } = useRoomNavigate();

  return (
    <Chip
      variant="Background"
      radii="Pill"
      before={
        dm ? (
          <Icon size="200" src={Icons.VolumeHigh} filled />
        ) : (
          <RoomIcon size="200" joinRule={room?.joinRule} roomType={room?.roomType} filled />
        )
      }
      onClick={() => navigateRoom(roomId)}
    >
      <Text size="L400" truncate>
        {room?.name ?? roomId}
        {!dm && perfectOrphanParent && (
          <Text as="span" size="T200" priority="300">
            {' •'} <b>{getRoom(perfectOrphanParent)?.name ?? perfectOrphanParent}</b>
          </Text>
        )}
      </Text>
    </Chip>
  );
}
