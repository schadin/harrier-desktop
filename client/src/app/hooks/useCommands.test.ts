/* eslint-disable import/no-extraneous-dependencies */
import {
  CoreError,
  createSnapshotStore,
  type HarrierCore,
  type JsonObject,
  type MemberView,
  type RoomSummaryView,
  type RoomView,
  type SessionView,
  type TimelineRangeEventView,
  type TimelineRangePage,
} from '@harrier/core';
import type { TFunction } from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountDataEvent } from '../../types/matrix/accountData';
import { StateEvent } from '../../types/matrix/room';
import * as coreRoomActions from '../utils/coreRoomActions';
import { rateLimitedActions } from '../utils/matrix';
import { createCommandRecord, type CommandDependencies } from './commands/createCommandRecord';

const ROOM_ID = '!room:example.org';
const ME = '@me:example.org';

type RoomServerAclFixture = {
  allow?: string[];
  deny?: string[];
  allow_ip_literals?: boolean;
};

const ok = <T>(value: T) => ({ ok: true, value } as const);

const sessionView: SessionView = { userId: ME, deviceId: 'DEVICE', ready: true };

const member = (userId: string, membership: MemberView['membership'] = 'join'): MemberView => ({
  userId,
  displayName: userId,
  membership,
  powerLevel: 0,
});

const roomView = (overrides: Partial<RoomView> = {}): RoomView =>
  ({
    roomId: ROOM_ID,
    name: 'Test room',
    lastActiveTimestamp: 0,
    membership: 'join',
    isDirect: false,
    isSpace: false,
    encrypted: false,
    viaServers: [],
    spaceChildren: [],
    ...overrides,
  } as RoomView);

const summaryView = (roomId: string): RoomSummaryView =>
  ({
    roomId,
    name: 'DM',
    lastActiveTimestamp: 0,
    membership: 'join',
    isDirect: true,
    isSpace: false,
  } as RoomSummaryView);

const rangeEvent = (
  eventId: string,
  sender: string,
  type = 'm.room.message',
  redacted = false
): TimelineRangeEventView => ({
  eventId,
  roomId: ROOM_ID,
  sender,
  type,
  content: {},
  redacted,
});

type HarnessOptions = {
  session?: SessionView | null;
  members?: readonly MemberView[];
  room?: RoomView | null;
  summaries?: readonly RoomSummaryView[];
  state?: Record<string, JsonObject | null>;
  account?: Record<string, JsonObject | null>;
};

const makeHarness = (options: HarnessOptions = {}) => {
  const session = createSnapshotStore<SessionView | null>(
    options.session === undefined ? sessionView : options.session
  );
  const members = createSnapshotStore<readonly MemberView[]>(options.members ?? []);
  const room = createSnapshotStore<RoomView | null>(
    options.room === undefined ? roomView() : options.room
  );
  const summaries = createSnapshotStore<readonly RoomSummaryView[]>(options.summaries ?? []);

  const stateStores = new Map<string, ReturnType<typeof createSnapshotStore<JsonObject | null>>>();
  const state = (eventType: string, stateKey = '') => {
    const key = `${eventType}|${stateKey}`;
    let store = stateStores.get(key);
    if (!store) {
      store = createSnapshotStore<JsonObject | null>(options.state?.[key] ?? null);
      stateStores.set(key, store);
    }
    return store;
  };

  const accountStores = new Map<
    string,
    ReturnType<typeof createSnapshotStore<JsonObject | null>>
  >();
  const accountData = (type: string) => {
    let store = accountStores.get(type);
    if (!store) {
      store = createSnapshotStore<JsonObject | null>(options.account?.[type] ?? null);
      accountStores.set(type, store);
    }
    return store;
  };

  const mocks = {
    kick: vi.fn<HarrierCore['rooms']['kick']>().mockResolvedValue(ok(undefined)),
    ban: vi.fn<HarrierCore['rooms']['ban']>().mockResolvedValue(ok(undefined)),
    unban: vi.fn<HarrierCore['rooms']['unban']>().mockResolvedValue(ok(undefined)),
    invite: vi.fn<HarrierCore['rooms']['invite']>().mockResolvedValue(ok(undefined)),
    createDm: vi
      .fn<HarrierCore['rooms']['createDm']>()
      .mockResolvedValue(ok('!new-dm:example.org')),
    sendState: vi.fn<HarrierCore['rooms']['sendState']>().mockResolvedValue(ok(undefined)),
    leave: vi.fn<HarrierCore['rooms']['leave']>().mockResolvedValue(ok(undefined)),
    join: vi.fn<HarrierCore['rooms']['join']>().mockResolvedValue(ok('!joined:example.org')),
    setAccountData: vi.fn<HarrierCore['auth']['setAccountData']>().mockResolvedValue(ok(undefined)),
    eventsRange: vi
      .fn<HarrierCore['timeline']['eventsRange']>()
      .mockResolvedValue(ok({ events: [] } as TimelineRangePage)),
    redactConfirmed: vi
      .fn<HarrierCore['send']['redactConfirmed']>()
      .mockResolvedValue(ok('$local')),
    sendMessage: vi.fn<HarrierCore['send']['sendMessage']>().mockResolvedValue(ok('$bot')),
  };

  mocks.setAccountData.mockImplementation(async (type, content) => {
    accountData(type).publish(content);
    return ok(undefined);
  });

  const core = {
    auth: {
      session,
      accountData,
      setAccountData: mocks.setAccountData,
    },
    rooms: {
      all: summaries,
      room: () => room,
      members: () => members,
      state: (_roomId: string, eventType: string, stateKey?: string) =>
        state(eventType, stateKey ?? ''),
      kick: mocks.kick,
      ban: mocks.ban,
      unban: mocks.unban,
      invite: mocks.invite,
      createDm: mocks.createDm,
      sendState: mocks.sendState,
      leave: mocks.leave,
      join: mocks.join,
    },
    timeline: { eventsRange: mocks.eventsRange },
    send: { redactConfirmed: mocks.redactConfirmed, sendMessage: mocks.sendMessage },
  } as unknown as HarrierCore;

  return { core, mocks, session, members, room, summaries, state, accountData };
};

const makeDeps = (
  core: HarrierCore,
  overrides: Partial<CommandDependencies> = {}
): CommandDependencies => {
  const navigateRoom = vi.fn();
  return {
    core,
    roomId: ROOM_ID,
    navigateRoom,
    t: ((key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key) as unknown as TFunction,
    botMxid: '@bot:example.org',
    dsTaskBotEnabled: false,
    dsTaskBotDm: false,
    dsTaskBotCloseIds: '',
    ...overrides,
  };
};

const kickedIds = (mocks: ReturnType<typeof makeHarness>['mocks']) =>
  mocks.kick.mock.calls.map((call) => call[1]);

afterEach(() => {
  vi.useRealTimers();
});

describe('moderation commands on core', () => {
  it('expands /kick server members, excludes banned users, preserves order and reason', async () => {
    const h = makeHarness({
      members: [
        member('@explicit:example.org'),
        member('@banned:example.org', 'ban'),
        member('@other:example.org'),
        member('@derived:example.org'),
        member('@someone:notexample.org'),
        member('@port:example.org:8448'),
      ],
    });
    const deps = makeDeps(h.core);
    const commands = createCommandRecord(deps);

    await commands.kick!.exe(
      '@explicit:example.org @explicit:example.org example.org example.org:8448 -r spam'
    );
    await vi.waitFor(() => expect(h.mocks.kick).toHaveBeenCalledTimes(5));

    expect(kickedIds(h.mocks)).toEqual([
      '@explicit:example.org',
      '@explicit:example.org',
      '@other:example.org',
      '@derived:example.org',
      '@port:example.org:8448',
    ]);
    h.mocks.kick.mock.calls.forEach((call) => {
      expect(call[0]).toBe(ROOM_ID);
      expect(call[2]).toBe('spam');
    });
  });

  it('includes banned members in /ban server expansion', async () => {
    const h = makeHarness({
      members: [member('@banned:example.org', 'ban'), member('@joined:example.org')],
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.ban!.exe('example.org -r go away');
    await vi.waitFor(() => expect(h.mocks.ban).toHaveBeenCalledTimes(2));

    expect(h.mocks.ban.mock.calls.map((call) => call[1])).toEqual([
      '@banned:example.org',
      '@joined:example.org',
    ]);
    expect(h.mocks.ban.mock.calls[0][2]).toBe('go away');
  });

  it('deduplicates only server-derived users for /kick', async () => {
    const h = makeHarness({
      members: [member('@dup:example.org'), member('@dup:example.org')],
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.kick!.exe('@dup:example.org @dup:example.org example.org');
    await vi.waitFor(() => expect(h.mocks.kick).toHaveBeenCalledTimes(2));

    expect(kickedIds(h.mocks)).toEqual(['@dup:example.org', '@dup:example.org']);
  });

  it('retries the same user after a 429 and then continues the batch', async () => {
    vi.useFakeTimers();
    const h = makeHarness({ members: [member('@a:example.org'), member('@b:example.org')] });
    h.mocks.kick.mockResolvedValueOnce({
      ok: false,
      error: new CoreError('rate-limited', 'slow', undefined, 429, undefined, undefined, 5),
    } as never);
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.kick!.exe('@a:example.org @b:example.org');
    await vi.waitFor(() => expect(h.mocks.kick).toHaveBeenCalledTimes(3));

    expect(kickedIds(h.mocks)).toEqual(['@a:example.org', '@a:example.org', '@b:example.org']);
  });

  it('keeps the shared rate-limit policy: non-429 stops the batch', async () => {
    const calls: string[] = [];
    await expect(
      rateLimitedActions(['a', 'b'], async (id) => {
        calls.push(id);
        if (id === 'a') throw new CoreError('forbidden', 'denied');
      })
    ).rejects.toBeInstanceOf(CoreError);
    expect(calls).toEqual(['a']);
  });

  it('routes /disinvite through kick and /unban through unban without a reason', async () => {
    const h = makeHarness();
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.disinvite!.exe('@bob:example.org -r bye');
    await commands.unban!.exe('@bob:example.org');
    await vi.waitFor(() => expect(h.mocks.kick).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(h.mocks.unban).toHaveBeenCalledTimes(1));

    expect(h.mocks.kick).toHaveBeenCalledWith(ROOM_ID, '@bob:example.org', 'bye');
    expect(h.mocks.unban).toHaveBeenCalledWith(ROOM_ID, '@bob:example.org');
  });

  it('starts /join and /leave calls without awaiting them', async () => {
    const h = makeHarness();
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.join!.exe('!one:example.org #alias:example.org nope');
    await vi.waitFor(() => expect(h.mocks.join).toHaveBeenCalledTimes(2));
    expect(h.mocks.join.mock.calls.map((call) => call[0])).toEqual([
      '!one:example.org',
      '#alias:example.org',
    ]);

    await commands.leave!.exe('');
    await vi.waitFor(() => expect(h.mocks.leave).toHaveBeenCalledTimes(1));
    expect(h.mocks.leave).toHaveBeenCalledWith(ROOM_ID);

    await commands.leave!.exe('!two:example.org !three:example.org');
    await vi.waitFor(() => expect(h.mocks.leave).toHaveBeenCalledTimes(3));
    expect(h.mocks.leave.mock.calls.map((call) => call[0])).toEqual([
      ROOM_ID,
      '!two:example.org',
      '!three:example.org',
    ]);
  });

  it('starts /invite calls with the parsed reason without awaiting them', async () => {
    const h = makeHarness();
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.invite!.exe('@alice:example.org @bob:example.org -r come in');
    await vi.waitFor(() => expect(h.mocks.invite).toHaveBeenCalledTimes(2));

    expect(h.mocks.invite.mock.calls.map((call) => call[1])).toEqual([
      '@alice:example.org',
      '@bob:example.org',
    ]);
    h.mocks.invite.mock.calls.forEach((call) => {
      expect(call[0]).toBe(ROOM_ID);
      expect(call[2]).toBe('come in');
    });
  });

  it('exposes DsTaskBot shortcuts only when enabled and awaits their core sends', async () => {
    const h = makeHarness();
    const disabled = createCommandRecord(makeDeps(h.core));
    expect(disabled.dstask).toBeUndefined();
    expect(disabled.dstask_help).toBeUndefined();

    const enabled = createCommandRecord(
      makeDeps(h.core, {
        dsTaskBotEnabled: true,
        dsTaskBotDm: true,
        dsTaskBotCloseIds: '1, 2',
      })
    );
    expect(enabled.dstask).toBeDefined();
    expect(enabled.dstask_help).toBeDefined();
    expect(enabled.dstask_add).toBeDefined();

    await enabled.dstask_help!.exe('');
    expect(h.mocks.sendMessage).toHaveBeenCalledTimes(1);
  });
});

describe('account data and state commands on core', () => {
  it('/ignore deduplicates and /unignore preserves order in the ignored list', async () => {
    const h = makeHarness({
      account: {
        [AccountDataEvent.IgnoredUserList]: { ignored_users: { '@old:example.org': {} } },
      },
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.ignore!.exe('@new:example.org @new:example.org');
    expect(h.mocks.setAccountData).toHaveBeenCalledWith(AccountDataEvent.IgnoredUserList, {
      ignored_users: { '@old:example.org': {}, '@new:example.org': {} },
    });

    await commands.unignore!.exe('@old:example.org');
    expect(h.mocks.setAccountData).toHaveBeenLastCalledWith(AccountDataEvent.IgnoredUserList, {
      ignored_users: { '@new:example.org': {} },
    });
  });

  it('/myroomnick trims the nick and merges the self member state', async () => {
    const h = makeHarness({
      state: {
        [`${StateEvent.RoomMember}|${ME}`]: {
          membership: 'join',
          displayname: 'Old',
          reason: 'joined',
        },
      },
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.myroomnick!.exe('  New Nick  ');
    expect(h.mocks.sendState).toHaveBeenCalledWith(
      ROOM_ID,
      StateEvent.RoomMember,
      { membership: 'join', displayname: 'New Nick', reason: 'joined' },
      ME
    );

    await commands.myroomnick!.exe('   ');
    expect(h.mocks.sendState).toHaveBeenCalledTimes(1);
  });

  it('/myroomavatar accepts only mxc URLs and preserves member state fields', async () => {
    const h = makeHarness({
      state: {
        [`${StateEvent.RoomMember}|${ME}`]: { membership: 'join', displayname: 'Old' },
      },
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.myroomavatar!.exe('https://example.org/avatar.png');
    expect(h.mocks.sendState).not.toHaveBeenCalled();

    await commands.myroomavatar!.exe('mxc://example.org/abcd');
    expect(h.mocks.sendState).toHaveBeenCalledWith(
      ROOM_ID,
      StateEvent.RoomMember,
      { membership: 'join', displayname: 'Old', avatar_url: 'mxc://example.org/abcd' },
      ME
    );
  });

  it('/acl clones, deduplicates, removes, sorts and preserves allow_ip_literals', async () => {
    const current: RoomServerAclFixture = {
      allow: ['b', 'a'],
      deny: ['z'],
      allow_ip_literals: true,
    };
    const h = makeHarness({
      state: { [`${StateEvent.RoomServerAcl}|`]: current },
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.acl!.exe('-a c -a c -d y -ra a -rd nope');

    expect(h.mocks.sendState).toHaveBeenCalledWith(ROOM_ID, StateEvent.RoomServerAcl, {
      allow: ['b', 'c'],
      deny: ['y', 'z'],
      allow_ip_literals: true,
    });
    expect(current).toEqual({ allow: ['b', 'a'], deny: ['z'], allow_ip_literals: true });
  });

  it('/acl keeps the legacy empty-state shape', async () => {
    const h = makeHarness();
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.acl!.exe('');
    const content = h.mocks.sendState.mock.calls[0][2];
    expect(Object.keys(content)).toEqual(['allow', 'allow_ip_literals', 'deny']);
    expect(content.allow).toEqual([]);
    expect(content.deny).toEqual([]);
    expect('allow_ip_literals' in content).toBe(true);
  });

  it('/converttodm uses the core room dmUserId', async () => {
    const h = makeHarness({ room: roomView({ dmUserId: '@bob:example.org' }) });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.converttodm!.exe('');
    expect(h.mocks.setAccountData).toHaveBeenCalledWith(AccountDataEvent.Direct, {
      '@bob:example.org': [ROOM_ID],
    });
  });

  it('/converttoroom removes every occurrence but keeps user keys', async () => {
    const h = makeHarness({
      account: {
        [AccountDataEvent.Direct]: {
          '@alice:example.org': [ROOM_ID, '!other:example.org'],
          '@bob:example.org': [ROOM_ID, ROOM_ID],
          '@carol:example.org': [],
        },
      },
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.converttoroom!.exe('');
    expect(h.mocks.setAccountData).toHaveBeenCalledWith(AccountDataEvent.Direct, {
      '@alice:example.org': ['!other:example.org'],
      '@bob:example.org': [],
      '@carol:example.org': [],
    });
  });

  it('/startdm creates one DM and writes m.direct only for the first user', async () => {
    const h = makeHarness();
    const deps = makeDeps(h.core);
    const commands = createCommandRecord(deps);

    await commands.startdm!.exe('@alice:example.org @bob:example.org');

    expect(h.mocks.createDm).toHaveBeenCalledWith({
      userIds: ['@alice:example.org', '@bob:example.org'],
      encrypted: true,
    });
    expect(h.mocks.setAccountData).toHaveBeenCalledWith(AccountDataEvent.Direct, {
      '@alice:example.org': ['!new-dm:example.org'],
    });
    expect(deps.navigateRoom).toHaveBeenCalledWith('!new-dm:example.org');
  });

  it('/startdm navigates to an existing DM without creating a room', async () => {
    const h = makeHarness({
      summaries: [summaryView('!dm:example.org')],
      room: roomView({ roomId: '!dm:example.org', encrypted: true }),
      members: [member(ME), member('@alice:example.org')],
    });
    const deps = makeDeps(h.core);
    const commands = createCommandRecord(deps);

    await commands.startdm!.exe('@alice:example.org');

    expect(deps.navigateRoom).toHaveBeenCalledWith('!dm:example.org');
    expect(h.mocks.createDm).not.toHaveBeenCalled();
  });

  it('/startdm keeps the direct write fire-and-forget and filters self', async () => {
    const h = makeHarness();
    let releaseDirectWrite: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseDirectWrite = resolve;
    });
    h.mocks.setAccountData.mockImplementation(async () => {
      await gate;
      return ok(undefined);
    });
    const deps = makeDeps(h.core);
    const commands = createCommandRecord(deps);

    await commands.startdm!.exe(`${ME} @alice:example.org`);

    expect(h.mocks.createDm).toHaveBeenCalledWith({
      userIds: ['@alice:example.org'],
      encrypted: true,
    });
    expect(deps.navigateRoom).toHaveBeenCalledWith('!new-dm:example.org');
    expect(h.mocks.setAccountData).toHaveBeenCalledTimes(1);
    releaseDirectWrite();
  });

  it('/startdm keeps exe settled when the m.direct write rejects later', async () => {
    const h = makeHarness();
    const error = new CoreError('network', 'offline');
    let releaseDirectWrite: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseDirectWrite = resolve;
    });
    const rejectedWrite = gate.then(() => {
      throw error;
    });
    const writeSpy = vi
      .spyOn(coreRoomActions, 'addRoomIdToMDirect')
      .mockImplementationOnce(() => rejectedWrite);
    const deps = makeDeps(h.core);
    const commands = createCommandRecord(deps);

    try {
      await expect(commands.startdm!.exe('@alice:example.org')).resolves.toBeUndefined();
      expect(deps.navigateRoom).toHaveBeenCalledWith('!new-dm:example.org');
      expect(writeSpy).toHaveBeenCalledTimes(1);

      releaseDirectWrite();
      await expect(rejectedWrite).rejects.toBe(error);
      expect(deps.navigateRoom).toHaveBeenCalledTimes(1);
    } finally {
      writeSpy.mockRestore();
    }
  });

  it('/startdm does not write m.direct or navigate when creation fails', async () => {
    const h = makeHarness();
    h.mocks.createDm.mockResolvedValueOnce({
      ok: false,
      error: new CoreError('forbidden', 'denied'),
    } as never);
    const deps = makeDeps(h.core);
    const commands = createCommandRecord(deps);

    await expect(commands.startdm!.exe('@alice:example.org')).rejects.toBeInstanceOf(CoreError);

    expect(h.mocks.setAccountData).not.toHaveBeenCalled();
    expect(deps.navigateRoom).not.toHaveBeenCalled();
  });
});

describe('/delete on core range DTOs', () => {
  it('filters events by type, sender and redaction while preserving order', async () => {
    const h = makeHarness();
    h.mocks.eventsRange.mockResolvedValueOnce({
      ok: true,
      value: {
        events: [
          rangeEvent('$keep1', '@bob:example.org'),
          rangeEvent('$reaction', '@bob:example.org', 'm.reaction'),
          rangeEvent('$other', '@mallory:example.org'),
          rangeEvent('$redacted', '@bob:example.org', 'm.room.message', true),
          rangeEvent('$keep2', '@bob:example.org'),
        ],
      },
    } as never);
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.delete!.exe('@bob:example.org -past 1h -t m.room.message');

    expect(h.mocks.redactConfirmed.mock.calls.map((call) => call[1])).toEqual(['$keep1', '$keep2']);
  });

  it('walks one page at a time and stops at the terminal page', async () => {
    const order: string[] = [];
    const h = makeHarness();
    h.mocks.eventsRange.mockImplementation(async (...args) => {
      const query = args[1];
      order.push(`range:${'token' in query ? query.token : 'timestamp'}`);
      if ('token' in query) {
        return {
          ok: true,
          value: { events: [rangeEvent('$p2', '@bob:example.org')] },
        } as never;
      }
      return {
        ok: true,
        value: {
          events: [rangeEvent('$p1', '@bob:example.org')],
          nextToken: 'p2',
        },
      } as never;
    });
    h.mocks.redactConfirmed.mockImplementation(async (...args) => {
      order.push(`redact:${args[1]}`);
      return ok('$local');
    });
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.delete!.exe('@bob:example.org -past 1d');

    expect(order).toEqual(['range:timestamp', 'redact:$p1', 'range:p2', 'redact:$p2']);
    expect(h.mocks.eventsRange).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a valid -past flag', async () => {
    const h = makeHarness();
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.delete!.exe('@bob:example.org');
    await commands.delete!.exe('@bob:example.org -past nonsense');

    expect(h.mocks.eventsRange).not.toHaveBeenCalled();
    expect(h.mocks.redactConfirmed).not.toHaveBeenCalled();
  });

  it('propagates a range error without redacting or asking for another page', async () => {
    const h = makeHarness();
    const error = new CoreError('network', 'offline');
    h.mocks.eventsRange.mockResolvedValueOnce({ ok: false, error } as never);
    const commands = createCommandRecord(makeDeps(h.core));

    await expect(commands.delete!.exe('@bob:example.org -past 1h')).rejects.toBe(error);
    expect(h.mocks.redactConfirmed).not.toHaveBeenCalled();
    expect(h.mocks.eventsRange).toHaveBeenCalledTimes(1);
  });

  it('propagates a non-rate redaction error and stops pagination', async () => {
    const h = makeHarness();
    const error = new CoreError('forbidden', 'denied');
    h.mocks.eventsRange.mockResolvedValueOnce({
      ok: true,
      value: { events: [rangeEvent('$1', '@bob:example.org')], nextToken: 'p2' },
    } as never);
    h.mocks.redactConfirmed.mockResolvedValueOnce({ ok: false, error } as never);
    const commands = createCommandRecord(makeDeps(h.core));

    await expect(commands.delete!.exe('@bob:example.org -past 1h')).rejects.toBe(error);
    expect(h.mocks.eventsRange).toHaveBeenCalledTimes(1);
  });

  it('retries a rate-limited redaction with the default 3000 ms policy', async () => {
    vi.useFakeTimers();
    const h = makeHarness();
    h.mocks.eventsRange.mockResolvedValueOnce({
      ok: true,
      value: { events: [rangeEvent('$1', '@bob:example.org')] },
    } as never);
    h.mocks.redactConfirmed
      .mockResolvedValueOnce({
        ok: false,
        error: new CoreError('rate-limited', 'slow', undefined, 429),
      } as never)
      .mockResolvedValueOnce(ok('$local'));
    const commands = createCommandRecord(makeDeps(h.core));

    const running = commands.delete!.exe('@bob:example.org -past 1h');
    await vi.advanceTimersByTimeAsync(3000);
    await vi.advanceTimersByTimeAsync(5000);
    await running;

    expect(h.mocks.redactConfirmed.mock.calls.map((call) => call[1])).toEqual(['$1', '$1']);
    expect(h.mocks.eventsRange).toHaveBeenCalledTimes(1);
  });

  it('continues pagination after an empty page that still has a nextToken', async () => {
    const h = makeHarness();
    h.mocks.eventsRange
      .mockResolvedValueOnce({
        ok: true,
        value: { events: [], nextToken: 'p2' },
      } as never)
      .mockResolvedValueOnce({
        ok: true,
        value: { events: [rangeEvent('$p2', '@bob:example.org')] },
      } as never);
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.delete!.exe('@bob:example.org -past 1h');

    expect(h.mocks.eventsRange).toHaveBeenCalledTimes(2);
    expect(h.mocks.eventsRange.mock.calls[1][1]).toEqual({ token: 'p2' });
    expect(h.mocks.redactConfirmed.mock.calls.map((call) => call[1])).toEqual(['$p2']);
  });

  it('passes the -r reason to every confirmed redaction', async () => {
    const h = makeHarness();
    h.mocks.eventsRange.mockResolvedValueOnce({
      ok: true,
      value: { events: [rangeEvent('$1', '@bob:example.org')] },
    } as never);
    const commands = createCommandRecord(makeDeps(h.core));

    await commands.delete!.exe('@bob:example.org -past 1h -r spam');

    expect(h.mocks.redactConfirmed).toHaveBeenCalledWith(ROOM_ID, '$1', 'spam');
  });

  it('uses retryAfterMs instead of the default retry delay', async () => {
    vi.useFakeTimers();
    const h = makeHarness();
    h.mocks.eventsRange.mockResolvedValueOnce({
      ok: true,
      value: { events: [rangeEvent('$1', '@bob:example.org')] },
    } as never);
    h.mocks.redactConfirmed
      .mockResolvedValueOnce({
        ok: false,
        error: new CoreError('rate-limited', 'slow', undefined, 429, undefined, undefined, 50),
      } as never)
      .mockResolvedValueOnce(ok('$local'));
    const commands = createCommandRecord(makeDeps(h.core));

    const running = commands.delete!.exe('@bob:example.org -past 1h');
    await vi.advanceTimersByTimeAsync(49);
    expect(h.mocks.redactConfirmed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(100);
    await running;

    expect(h.mocks.redactConfirmed.mock.calls.map((call) => call[1])).toEqual(['$1', '$1']);
  });
});
