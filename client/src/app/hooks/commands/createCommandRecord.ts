import type { HarrierCore, JsonObject, TimelineRangePage, TimelineRangeQuery } from '@harrier/core';
import type { TFunction } from 'i18next';

import type { RoomServerAclEventContent } from '../../../types/matrix/protocol';
import { StateEvent } from '../../../types/matrix/room';
import {
  isRoomAlias,
  isRoomId,
  isServerName,
  isUserId,
  rateLimitedActions,
} from '../../utils/matrix';
import { splitWithSpace } from '../../utils/common';
import {
  addRoomIdToMDirect,
  getIgnoredUsers,
  joinRoom,
  leaveRoom,
  removeRoomIdFromMDirect,
  setIgnoredUsers,
  unwrapCoreResult,
} from '../../utils/coreRoomActions';
import { getCoreDMRoomFor } from '../../utils/coreRoomDirect';
import { parseDsTaskPayload, sendBotCommand } from '../../features/ds-task-bot/helpers';
import { DSTASK_SLASH_COMMANDS } from '../../features/ds-task-bot/botCommandSuggestions';

export const SHRUG = '¯\\_(ツ)_/¯';
export const TABLEFLIP = '(╯°□°)╯︵ ┻━┻';
export const UNFLIP = '┬─┬ノ( º_ºノ)';

const FLAG_PAT = '(?:^|\\s)-(\\w+)\\b';
const FLAG_REG = new RegExp(FLAG_PAT);
const FLAG_REG_G = new RegExp(FLAG_PAT, 'g');

export const splitPayloadContentAndFlags = (payload: string): [string, string | undefined] => {
  const flagMatch = payload.match(FLAG_REG);

  if (!flagMatch) {
    return [payload, undefined];
  }
  const content = payload.slice(0, flagMatch.index);
  const flags = payload.slice(flagMatch.index);

  return [content, flags];
};

export const parseFlags = (flags: string | undefined): Record<string, string | undefined> => {
  const result: Record<string, string> = {};
  if (!flags) return result;

  const matches: { key: string; index: number; match: string }[] = [];

  for (let match = FLAG_REG_G.exec(flags); match !== null; match = FLAG_REG_G.exec(flags)) {
    matches.push({ key: match[1], index: match.index, match: match[0] });
  }

  for (let i = 0; i < matches.length; i += 1) {
    const { key, match } = matches[i];
    const start = matches[i].index + match.length;
    const end = i + 1 < matches.length ? matches[i + 1].index : flags.length;
    const value = flags.slice(start, end).trim();
    result[key] = value;
  }

  return result;
};

export const parseUsers = (payload: string): string[] => {
  const users: string[] = [];

  splitWithSpace(payload).forEach((item) => {
    if (isUserId(item)) {
      users.push(item);
    }
  });

  return users;
};

export const parseServers = (payload: string): string[] => {
  const servers: string[] = [];

  splitWithSpace(payload).forEach((item) => {
    if (isServerName(item)) {
      servers.push(item);
    }
  });

  return servers;
};

const getServerMemberIds = (
  core: HarrierCore,
  roomId: string,
  server: string,
  excludeBanned: boolean
): string[] =>
  core.rooms
    .members(roomId)
    .getSnapshot()
    .value.filter(
      (member) =>
        member.userId.endsWith(`:${server}`) && (!excludeBanned || member.membership !== 'ban')
    )
    .map((member) => member.userId);

const expandServerUsers = (
  core: HarrierCore,
  roomId: string,
  users: string[],
  servers: string[],
  excludeBanned = false
): string[] => {
  servers.forEach((server) => {
    getServerMemberIds(core, roomId, server, excludeBanned).forEach((userId) => {
      if (!users.includes(userId)) users.push(userId);
    });
  });
  return users;
};

export const parseTimestampFlag = (input: string): number | undefined => {
  const match = input.match(/^(\d+(?:\.\d+)?)([dhms])$/); // supports floats like 1.5d

  if (!match) {
    return undefined;
  }

  const value = parseFloat(match[1]); // supports decimal values
  const unit = match[2];

  const now = Date.now(); // in milliseconds
  let delta = 0;

  switch (unit) {
    case 'd':
      delta = value * 24 * 60 * 60 * 1000;
      break;
    case 'h':
      delta = value * 60 * 60 * 1000;
      break;
    case 'm':
      delta = value * 60 * 1000;
      break;
    case 's':
      delta = value * 1000;
      break;
    default:
      return undefined;
  }

  return now - delta;
};

export type CommandExe = (payload: string) => Promise<void>;

export enum Command {
  Me = 'me',
  Notice = 'notice',
  Shrug = 'shrug',
  StartDm = 'startdm',
  Join = 'join',
  Leave = 'leave',
  Invite = 'invite',
  DisInvite = 'disinvite',
  Kick = 'kick',
  Ban = 'ban',
  UnBan = 'unban',
  Ignore = 'ignore',
  UnIgnore = 'unignore',
  MyRoomNick = 'myroomnick',
  MyRoomAvatar = 'myroomavatar',
  ConvertToDm = 'converttodm',
  ConvertToRoom = 'converttoroom',
  TableFlip = 'tableflip',
  UnFlip = 'unflip',
  Delete = 'delete',
  Acl = 'acl',
  DsTask = 'dstask',
}

export type CommandContent = {
  name: string;
  description: string;
  exe: CommandExe;
};

export type CommandRecord = Partial<Record<Command, CommandContent>> & {
  [commandName: string]: CommandContent | undefined;
};

export type CommandDependencies = {
  readonly core: HarrierCore;
  readonly roomId: string;
  readonly navigateRoom: (roomId: string) => void;
  readonly t: TFunction;
  readonly botMxid: string;
  readonly dsTaskBotEnabled: boolean;
  readonly dsTaskBotDm: boolean;
  readonly dsTaskBotCloseIds: string;
};

export const createCommandRecord = ({
  core,
  roomId,
  navigateRoom,
  t,
  botMxid,
  dsTaskBotEnabled,
  dsTaskBotDm,
  dsTaskBotCloseIds,
}: CommandDependencies): CommandRecord => ({
  [Command.Me]: {
    name: Command.Me,
    description: 'Send action message',
    exe: async () => undefined,
  },
  [Command.Notice]: {
    name: Command.Notice,
    description: 'Send notice message',
    exe: async () => undefined,
  },
  [Command.Shrug]: {
    name: Command.Shrug,
    description: 'Send ¯\\_(ツ)_/¯ as message',
    exe: async () => undefined,
  },
  [Command.TableFlip]: {
    name: Command.TableFlip,
    description: `Send ${TABLEFLIP} as message`,
    exe: async () => undefined,
  },
  [Command.UnFlip]: {
    name: Command.UnFlip,
    description: `Send ${UNFLIP} as message`,
    exe: async () => undefined,
  },
  [Command.StartDm]: {
    name: Command.StartDm,
    description: 'Start direct message with user. Example: /startdm userId1',
    exe: async (payload) => {
      const myUserId = core.auth.session.getSnapshot().value?.userId ?? '';
      const userIds = splitWithSpace(payload).filter((id) => isUserId(id) && id !== myUserId);
      if (userIds.length === 0) return;
      if (userIds.length === 1) {
        const dmRoomId = getCoreDMRoomFor(core, userIds[0])?.roomId;
        if (dmRoomId) {
          navigateRoom(dmRoomId);
          return;
        }
      }
      const newRoomId = await unwrapCoreResult(core.rooms.createDm({ userIds, encrypted: true }));
      addRoomIdToMDirect(core, newRoomId, userIds[0]);
      navigateRoom(newRoomId);
    },
  },
  [Command.Join]: {
    name: Command.Join,
    description: 'Join room with address. Example: /join address1 address2',
    exe: async (payload) => {
      const roomIdOrAliases = splitWithSpace(payload).filter(
        (idOrAlias) => isRoomId(idOrAlias) || isRoomAlias(idOrAlias)
      );
      roomIdOrAliases.forEach(async (idOrAlias) => {
        await joinRoom(core, idOrAlias);
      });
    },
  },
  [Command.Leave]: {
    name: Command.Leave,
    description: 'Leave current room.',
    exe: async (payload) => {
      if (payload.trim() === '') {
        leaveRoom(core, roomId);
        return;
      }
      splitWithSpace(payload)
        .filter((id) => isRoomId(id))
        .forEach(async (id) => {
          await leaveRoom(core, id);
        });
    },
  },
  [Command.Invite]: {
    name: Command.Invite,
    description: 'Invite user to room. Example: /invite userId1 userId2 [-r reason]',
    exe: async (payload) => {
      const [content, flags] = splitPayloadContentAndFlags(payload);
      const users = parseUsers(content);
      const reason = parseFlags(flags).r;
      users.forEach(async (id) => {
        await unwrapCoreResult(core.rooms.invite(roomId, id, reason));
      });
    },
  },
  [Command.DisInvite]: {
    name: Command.DisInvite,
    description: 'Disinvite user to room. Example: /disinvite userId1 userId2 [-r reason]',
    exe: async (payload) => {
      const [content, flags] = splitPayloadContentAndFlags(payload);
      const users = parseUsers(content);
      const reason = parseFlags(flags).r;
      users.forEach(async (id) => {
        await unwrapCoreResult(core.rooms.kick(roomId, id, reason));
      });
    },
  },
  [Command.Kick]: {
    name: Command.Kick,
    description: 'Kick user from room. Example: /kick userId1 userId2 servername [-r reason]',
    exe: async (payload) => {
      const [content, flags] = splitPayloadContentAndFlags(payload);
      const users = parseUsers(content);
      const servers = parseServers(content);
      const reason = parseFlags(flags).r;

      expandServerUsers(core, roomId, users, servers, true);

      rateLimitedActions(users, (id) => unwrapCoreResult(core.rooms.kick(roomId, id, reason)));
    },
  },
  [Command.Ban]: {
    name: Command.Ban,
    description: 'Ban user from room. Example: /ban userId1 userId2 servername [-r reason]',
    exe: async (payload) => {
      const [content, flags] = splitPayloadContentAndFlags(payload);
      const users = parseUsers(content);
      const servers = parseServers(content);
      const reason = parseFlags(flags).r;

      expandServerUsers(core, roomId, users, servers);

      rateLimitedActions(users, (id) => unwrapCoreResult(core.rooms.ban(roomId, id, reason)));
    },
  },
  [Command.UnBan]: {
    name: Command.UnBan,
    description: 'Unban user from room. Example: /unban userId1 userId2',
    exe: async (payload) => {
      splitWithSpace(payload)
        .filter((id) => isUserId(id))
        .forEach(async (id) => {
          await unwrapCoreResult(core.rooms.unban(roomId, id));
        });
    },
  },
  [Command.Ignore]: {
    name: Command.Ignore,
    description: 'Ignore user. Example: /ignore userId1 userId2',
    exe: async (payload) => {
      const userIds = splitWithSpace(payload).filter((id) => isUserId(id));
      if (userIds.length === 0) return;
      const ignoredUsers = [...new Set(getIgnoredUsers(core).concat(userIds))];
      await setIgnoredUsers(core, ignoredUsers);
    },
  },
  [Command.UnIgnore]: {
    name: Command.UnIgnore,
    description: 'Unignore user. Example: /unignore userId1 userId2',
    exe: async (payload) => {
      const userIds = splitWithSpace(payload).filter((id) => isUserId(id));
      if (userIds.length === 0) return;
      const ignoredUsers = getIgnoredUsers(core).filter((id) => !userIds.includes(id));
      await setIgnoredUsers(core, ignoredUsers);
    },
  },
  [Command.MyRoomNick]: {
    name: Command.MyRoomNick,
    description: 'Change nick in current room.',
    exe: async (payload) => {
      const nick = payload.trim();
      if (nick === '') return;
      const myUserId = core.auth.session.getSnapshot().value?.userId ?? '';
      const content = core.rooms.state(roomId, StateEvent.RoomMember, myUserId).getSnapshot().value;
      if (!content) return;
      await unwrapCoreResult(
        core.rooms.sendState(
          roomId,
          StateEvent.RoomMember,
          { ...content, displayname: nick },
          myUserId
        )
      );
    },
  },
  [Command.MyRoomAvatar]: {
    name: Command.MyRoomAvatar,
    description: 'Change profile picture in current room. Example /myroomavatar mxc://xyzabc',
    exe: async (payload) => {
      if (!payload.match(/^mxc:\/\/\S+$/)) return;
      const myUserId = core.auth.session.getSnapshot().value?.userId ?? '';
      const content = core.rooms.state(roomId, StateEvent.RoomMember, myUserId).getSnapshot().value;
      if (!content) return;
      await unwrapCoreResult(
        core.rooms.sendState(
          roomId,
          StateEvent.RoomMember,
          { ...content, avatar_url: payload },
          myUserId
        )
      );
    },
  },
  [Command.ConvertToDm]: {
    name: Command.ConvertToDm,
    description: 'Convert room to direct message',
    exe: async () => {
      const myUserId = core.auth.session.getSnapshot().value?.userId ?? '';
      const dmUserId = core.rooms.room(roomId).getSnapshot().value?.dmUserId ?? myUserId;
      await addRoomIdToMDirect(core, roomId, dmUserId);
    },
  },
  [Command.ConvertToRoom]: {
    name: Command.ConvertToRoom,
    description: 'Convert direct message to room',
    exe: async () => {
      await removeRoomIdFromMDirect(core, roomId);
    },
  },
  [Command.Delete]: {
    name: Command.Delete,
    description:
      'Delete messages from users. Example: /delete userId1 servername -past 1d|2h|5m|30s [-t m.room.message] [-r spam]',
    exe: async (payload) => {
      const [content, flags] = splitPayloadContentAndFlags(payload);
      const users = parseUsers(content);
      const servers = parseServers(content);

      const flagToContent = parseFlags(flags);
      const reason = flagToContent.r;
      const msgTypeContent = flagToContent.t;
      const messageTypes: string[] = msgTypeContent ? splitWithSpace(msgTypeContent) : [];

      const ts = parseTimestampFlag(flagToContent.past ?? '');
      if (!ts) return;

      expandServerUsers(core, roomId, users, servers);

      let query: TimelineRangeQuery | undefined = { timestamp: ts };
      while (query) {
        // eslint-disable-next-line no-await-in-loop
        const page: TimelineRangePage = await unwrapCoreResult(
          core.timeline.eventsRange(roomId, query)
        );

        const eventIds = page.events
          .filter(
            (event) =>
              !event.redacted &&
              (messageTypes.length === 0 || messageTypes.includes(event.type)) &&
              users.includes(event.sender)
          )
          .map((event) => event.eventId);

        // eslint-disable-next-line no-await-in-loop
        await rateLimitedActions(eventIds, (eventId) =>
          unwrapCoreResult(core.send.redactConfirmed(roomId, eventId, reason))
        );

        query = page.nextToken ? { token: page.nextToken } : undefined;
      }
    },
  },
  [Command.Acl]: {
    name: Command.Acl,
    description:
      'Manage server access control list. Example /acl [-a servername1] [-d servername2] [-ra servername1] [-rd servername2]',
    exe: async (payload) => {
      const [, flags] = splitPayloadContentAndFlags(payload);
      const flagToContent = parseFlags(flags);

      const allowList = flagToContent.a ? splitWithSpace(flagToContent.a) : [];
      const denyList = flagToContent.d ? splitWithSpace(flagToContent.d) : [];
      const removeAllowList = flagToContent.ra ? splitWithSpace(flagToContent.ra) : [];
      const removeDenyList = flagToContent.rd ? splitWithSpace(flagToContent.rd) : [];

      const serverAcl = core.rooms.state(roomId, StateEvent.RoomServerAcl).getSnapshot()
        .value as RoomServerAclEventContent | null;

      const aclContent: RoomServerAclEventContent = {
        allow: serverAcl?.allow ? [...serverAcl.allow] : [],
        allow_ip_literals: serverAcl?.allow_ip_literals,
        deny: serverAcl?.deny ? [...serverAcl.deny] : [],
      };

      allowList.forEach((servername) => {
        if (!Array.isArray(aclContent.allow) || aclContent.allow.includes(servername)) return;
        aclContent.allow.push(servername);
      });
      denyList.forEach((servername) => {
        if (!Array.isArray(aclContent.deny) || aclContent.deny.includes(servername)) return;
        aclContent.deny.push(servername);
      });

      aclContent.allow = aclContent.allow?.filter(
        (servername) => !removeAllowList.includes(servername)
      );
      aclContent.deny = aclContent.deny?.filter(
        (servername) => !removeDenyList.includes(servername)
      );

      aclContent.allow?.sort();
      aclContent.deny?.sort();

      await unwrapCoreResult(
        core.rooms.sendState(roomId, StateEvent.RoomServerAcl, aclContent as JsonObject)
      );
    },
  },
  ...(dsTaskBotEnabled
    ? {
        [Command.DsTask]: {
          name: Command.DsTask,
          description: dsTaskBotCloseIds
            ? `${t('DsTaskBot.CommandDescription', {
                defaultValue:
                  'Send command to DsTaskBot: !help | !list | !all | !history | !close N | !file N | !verify',
              })} — ${t('DsTaskBot.CloseIds', { defaultValue: 'close' })} ${dsTaskBotCloseIds}`
            : t('DsTaskBot.CommandDescription', {
                defaultValue:
                  'Send command to DsTaskBot: !help | !list | !all | !history | !close N | !file N | !verify',
              }),
          exe: async (payload) => {
            const parsed = parseDsTaskPayload(payload);
            if (!parsed) return;

            await sendBotCommand(core, roomId, botMxid, dsTaskBotDm, parsed.action, parsed.params);
          },
        },
        ...Object.fromEntries(
          DSTASK_SLASH_COMMANDS.filter((command) => !command.dmOnly || dsTaskBotDm).map(
            ({ name, action, i18n }) => {
              const content: CommandContent = {
                name,
                description: t(i18n.key, { defaultValue: i18n.defaultValue }),
                exe: async (payload) => {
                  await sendBotCommand(core, roomId, botMxid, dsTaskBotDm, action, payload);
                },
              };
              return [name, content];
            }
          )
        ),
      }
    : {}),
});
