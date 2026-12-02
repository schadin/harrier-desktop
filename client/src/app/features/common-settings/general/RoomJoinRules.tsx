import React, { useCallback, useMemo } from 'react';
import { color, Text } from 'folds';
import { useAtomValue } from 'jotai';
import type { CoreError } from '@harrier/core';
import {
  ExtendedJoinRules,
  JoinRule,
  JoinRulesSwitcher,
  useJoinRuleIcons,
  useRoomJoinRuleLabel,
} from '../../../components/JoinRulesSwitcher';
import { SequenceCard } from '../../../components/sequence-card';
import { SequenceCardStyle } from '../../room-settings/styles.css';
import { SettingTile } from '../../../components/setting-tile';
import { useCore } from '../../../hooks/useCore';
import { getSafeSessionUserId, useCoreSession } from '../../../hooks/useCoreSession';
import { sendRoomState, useCoreRoomStateList } from '../../../hooks/useCoreRoomState';
import { useRequiredCoreRoomFromContext } from '../../../hooks/useRoom';
import { StateEvent } from '../../../../types/matrix/room';
import { useStateEvent } from '../../../hooks/useStateEvent';
import { useSpaceId } from '../../../hooks/useSpace';
import { AsyncStatus, useAsyncCallback } from '../../../hooks/useAsyncCallback';
import {
  useRecursiveChildSpaceScopeFactory,
  useSpaceChildren,
} from '../../../state/hooks/roomList';
import { allRoomsAtom } from '../../../state/room-list/roomList';
import { roomToParentsAtom } from '../../../state/room/roomToParents';
import {
  knockRestrictedSupported,
  knockSupported,
  restrictedSupported,
} from '../../../utils/matrix';
import { RoomPermissionsAPI } from '../../../hooks/useRoomPermissions';

enum RestrictedAllowType {
  RoomMembership = 'm.room_membership',
}

type RestrictedRoomAllowContent = {
  room_id: string;
  type: RestrictedAllowType;
};

export type RoomJoinRulesEventContent = {
  join_rule: JoinRule;
  allow?: RestrictedRoomAllowContent[];
};

type RoomJoinRulesProps = {
  permissions: RoomPermissionsAPI;
};
export function RoomJoinRules({ permissions }: RoomJoinRulesProps) {
  const core = useCore();
  const session = useCoreSession();
  const room = useRequiredCoreRoomFromContext();
  const roomVersion = room.roomVersion ?? '1';
  const allowKnockRestricted = knockRestrictedSupported(roomVersion);
  const allowRestricted = restrictedSupported(roomVersion);
  const allowKnock = knockSupported(roomVersion);

  const roomIdToParents = useAtomValue(roomToParentsAtom);
  const spaceId = useSpaceId();
  const subspacesScope = useRecursiveChildSpaceScopeFactory(roomIdToParents);
  const subspaces = useSpaceChildren(allRoomsAtom, spaceId ?? '', subspacesScope);

  const canEdit = permissions.stateEvent(
    StateEvent.RoomHistoryVisibility,
    getSafeSessionUserId(session)
  );

  const parentEvents = useCoreRoomStateList(room, StateEvent.SpaceParent);
  const joinRuleEvent = useStateEvent(room, StateEvent.RoomJoinRules);
  const content = joinRuleEvent?.content as RoomJoinRulesEventContent | undefined;
  const rule: JoinRule = content?.join_rule ?? JoinRule.Invite;

  const joinRules: Array<ExtendedJoinRules> = useMemo(() => {
    const r: ExtendedJoinRules[] = [JoinRule.Invite];
    if (allowKnock) {
      r.push(JoinRule.Knock);
    }
    if (allowRestricted && spaceId) {
      r.push(JoinRule.Restricted);
    }
    if (allowKnockRestricted && spaceId) {
      r.push('knock_restricted');
    }
    r.push(JoinRule.Public);

    return r;
  }, [allowKnockRestricted, allowRestricted, allowKnock, spaceId]);

  const icons = useJoinRuleIcons(room.roomType);
  const labels = useRoomJoinRuleLabel();

  const [submitState, submit] = useAsyncCallback(
    useCallback(
      async (joinRule: ExtendedJoinRules) => {
        const allow: RestrictedRoomAllowContent[] = [];
        if (joinRule === JoinRule.Restricted || joinRule === 'knock_restricted') {
          const roomParents = roomIdToParents.get(room.roomId);

          const parents = parentEvents
            .map((event) => event.stateKey)
            .filter((parentId) => roomParents?.has(parentId));

          if (parents.length === 0 && spaceId && roomParents) {
            // if no m.space.parent found
            // find parent in current space
            const selectedParents = subspaces.filter((rId) => roomParents.has(rId));
            if (roomParents.has(spaceId)) {
              selectedParents.push(spaceId);
            }
            selectedParents.forEach((pId) => parents.push(pId));
          }
          parents.forEach((parentRoomId) => {
            if (!parentRoomId) return;
            allow.push({
              type: RestrictedAllowType.RoomMembership,
              room_id: parentRoomId,
            });
          });
        }

        const c: RoomJoinRulesEventContent = {
          join_rule: joinRule as JoinRule,
        };
        if (allow.length > 0) c.allow = allow;
        await sendRoomState(core, room.roomId, StateEvent.RoomJoinRules, c);
      },
      [core, room, spaceId, subspaces, roomIdToParents, parentEvents]
    )
  );

  const submitting = submitState.status === AsyncStatus.Loading;

  return (
    <SequenceCard
      className={SequenceCardStyle}
      variant="SurfaceVariant"
      direction="Column"
      gap="400"
    >
      <SettingTile
        title={room.isSpace ? 'Space Access' : 'Room Access'}
        description={
          room.isSpace
            ? 'Change how people can join the space.'
            : 'Change how people can join the room.'
        }
        after={
          <JoinRulesSwitcher
            icons={icons}
            labels={labels}
            rules={joinRules}
            value={rule}
            onChange={submit}
            disabled={!canEdit || submitting}
            changing={submitting}
          />
        }
      >
        {submitState.status === AsyncStatus.Error && (
          <Text style={{ color: color.Critical.Main }} size="T200">
            {(submitState.error as CoreError).message}
          </Text>
        )}
      </SettingTile>
    </SequenceCard>
  );
}
