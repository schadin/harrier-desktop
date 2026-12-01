import type { HarrierCore } from '@harrier/core';
import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';

import { dsTaskBotLastTasksAtom, useDsTaskBotSettings } from '../state/dsTaskBot';
import { isBotInRoom, isDirectRoomWithBot } from '../features/ds-task-bot/helpers';
import { useRoomMembers } from './useRoomMembers';
import { useRoomNavigate } from './useRoomNavigate';
import {
  Command,
  SHRUG,
  TABLEFLIP,
  UNFLIP,
  createCommandRecord,
  parseFlags,
  parseServers,
  parseTimestampFlag,
  parseUsers,
  splitPayloadContentAndFlags,
  type CommandContent,
  type CommandExe,
  type CommandRecord,
} from './commands/createCommandRecord';

export {
  Command,
  SHRUG,
  TABLEFLIP,
  UNFLIP,
  parseFlags,
  parseServers,
  parseTimestampFlag,
  parseUsers,
  splitPayloadContentAndFlags,
};
export type { CommandContent, CommandExe, CommandRecord };

export const useCommands = (core: HarrierCore, roomId: string): CommandRecord => {
  const { navigateRoom } = useRoomNavigate();
  const { t } = useTranslation();
  const dsTaskBotSettings = useDsTaskBotSettings();
  const { botMxid } = dsTaskBotSettings;
  const roomMembers = useRoomMembers(roomId);
  const botMember = roomMembers.find((member) => member.userId === botMxid);
  // Помощники команд доступны только в комнатах, где бот из настройки состоит
  // участником (`join`): без бота упоминание невозможно, а шорткаты бессмысленны.
  const dsTaskBotEnabled =
    dsTaskBotSettings.helpersEnabled && botMxid !== '' && isBotInRoom(botMember, botMxid);
  const dsTaskBotDm = isDirectRoomWithBot(roomMembers, botMxid);
  const dsTaskBotLastTasks = useAtomValue(dsTaskBotLastTasksAtom)[roomId] ?? [];
  const dsTaskBotCloseIds = dsTaskBotLastTasks
    .map((task) => task.id)
    .slice(0, 5)
    .join(', ');

  return useMemo(
    () =>
      createCommandRecord({
        core,
        roomId,
        navigateRoom,
        t,
        botMxid,
        dsTaskBotEnabled,
        dsTaskBotDm,
        dsTaskBotCloseIds,
      }),
    [core, roomId, navigateRoom, t, botMxid, dsTaskBotEnabled, dsTaskBotDm, dsTaskBotCloseIds]
  );
};
