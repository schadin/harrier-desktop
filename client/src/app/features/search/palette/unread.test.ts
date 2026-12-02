import type { MemberView, RoomView, TimelineItem, TimelineView } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { PaletteCategory, PaletteItem } from './types';
import {
  buildUnreadPaletteItems,
  matchUnreadItem,
  UNREAD_LIST_LIMIT,
  type UnreadPaletteRoomInput,
} from './unread';

const labels = {
  image: '[Photo]',
  video: '[Video]',
  audio: '[Audio]',
  file: '[File]',
  sticker: '[Sticker]',
  redacted: '[Deleted message]',
  encrypted: '[Encrypted message]',
};

const session = { userId: '@me:example.org', deviceId: 'DEVICE', ready: true } as const;

const makeRoom = (roomId: string, lastActiveTimestamp = 0): RoomView => ({
  roomId,
  name: 'Room',
  lastActiveTimestamp,
  membership: 'join',
  isDirect: false,
  isSpace: false,
  encrypted: false,
  viaServers: [],
  spaceChildren: [],
});

const message = (
  eventId: string,
  sender: string,
  body: string,
  msgtype = 'm.text'
): TimelineItem => ({
  kind: 'message',
  eventId,
  roomId: '!a:example.org',
  sender,
  timestamp: 10,
  eventType: 'm.room.message',
  preview: body,
  status: 'sent',
  content: { msgtype, body, raw: { msgtype, body } },
});

const makeTimeline = (
  items: readonly TimelineItem[],
  readUpTo?: string,
  roomId?: string,
  unreadStartIndex?: number
): TimelineView => {
  const resolvedRoomId = roomId ?? '!a:example.org';
  const readIndex = readUpTo ? items.findIndex((item) => item.eventId === readUpTo) : -1;
  let startIndex = unreadStartIndex;
  if (startIndex === undefined && readIndex >= 0) startIndex = readIndex + 1;
  return {
    roomId: resolvedRoomId,
    items: [...items],
    hasBackwardHistory: false,
    ...(readUpTo ? { readUpTo } : {}),
    ...(startIndex !== undefined ? { unreadStartIndex: startIndex } : {}),
  };
};

const makeMember = (userId: string, displayName: string): MemberView => ({
  userId,
  displayName,
  membership: 'join',
  powerLevel: 0,
});

const makeRoomItem = (roomId: string, title = roomId): PaletteItem => ({
  id: `room:${roomId}`,
  category: PaletteCategory.Rooms,
  title,
  keywords: [roomId],
  roomId,
  run: () => undefined,
});

const makeInput = (
  over: Partial<UnreadPaletteRoomInput> & { roomId?: string }
): UnreadPaletteRoomInput => {
  const roomId = over.roomId ?? '!a:example.org';
  return {
    item: over.item ?? makeRoomItem(roomId),
    room: over.room ?? makeRoom(roomId),
    timeline: over.timeline ?? makeTimeline([], undefined, roomId),
    members: over.members ?? [],
    profiles: over.profiles ?? {},
    unread: over.unread ?? { total: 1, highlight: 0 },
  };
};

describe('buildUnreadPaletteItems', () => {
  it('показывает первое непрочитанное сообщение с отправителем', () => {
    const roomId = '!a:example.org';
    const result = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline(
            [message('e1', '@bob:example.org', 'Hi'), message('e2', '@al:example.org', 'Yo')],
            'e1'
          ),
          members: [makeMember('@al:example.org', 'Al')],
        }),
      ],
      labels
    );
    expect(result).toHaveLength(1);
    expect(result[0].item.preview).toBe('Al: Yo');
  });

  it('использует receipt-границу после отфильтрованного edit/reaction события', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline(
            [
              message('old', '@bob:example.org', 'Already read'),
              message('new', '@al:example.org', 'Yo'),
            ],
            '$reaction',
            roomId,
            1
          ),
          members: [makeMember('@al:example.org', 'Al')],
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('Al: Yo');
  });

  it('возвращается к началу только когда receipt вне загруженного диапазона', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline(
            [message('old', '@bob:example.org', 'Loaded message')],
            '$outside'
          ),
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('bob: Loaded message');
  });

  it('читает live timeline, а не focused historical display timeline', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([message('live', '@al:example.org', 'Live unread')]),
          members: [makeMember('@al:example.org', 'Al')],
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('Al: Live unread');
  });

  it('медиа показывает плейсхолдер вместо тела', () => {
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          timeline: makeTimeline([message('e1', '@bob:example.org', 'image.png', 'm.image')]),
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('bob: [Photo]');
  });

  it('без read receipt показывает с начала core timeline', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([
            {
              kind: 'state',
              eventId: 'e0',
              roomId,
              sender: '@bob:example.org',
              timestamp: 1,
              preview: 'm.room.member',
              eventType: 'm.room.member',
              stateKey: '@bob:example.org',
              content: {},
            },
            message('e1', '@bob:example.org', 'First'),
          ]),
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('bob: First');
  });

  it('пропускает свои сообщения и берёт первое входящее', () => {
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          timeline: makeTimeline(
            [message('e1', '@me:example.org', 'My own'), message('e2', '@al:example.org', 'Reply')],
            'e0'
          ),
          members: [makeMember('@al:example.org', 'Al')],
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('Al: Reply');
  });

  it('только свои сообщения после receipt — без превью', () => {
    const [entry] = buildUnreadPaletteItems(
      session,
      [makeInput({ timeline: makeTimeline([message('e2', '@me:example.org', 'Mine')], 'e1') })],
      labels
    );
    expect(entry.item.preview).toBeUndefined();
  });

  it('расшифрованное сообщение показывает тело core message view', () => {
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          timeline: makeTimeline([message('e1', '@al:example.org', 'Secret')]),
          members: [makeMember('@al:example.org', 'Al')],
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('Al: Secret');
  });

  it('нерашифрованное сообщение показывает плейсхолдер', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([
            {
              kind: 'encrypted',
              eventId: 'e1',
              roomId,
              sender: '@al:example.org',
              timestamp: 10,
              eventType: 'm.room.encrypted',
              content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'fixture' },
              preview: 'Unable to decrypt message',
              failure: 'missing-keys',
            },
          ]),
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('al: [Encrypted message]');
  });

  it('redacted message показывает плейсхолдер', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([
            {
              kind: 'redacted',
              eventId: 'e1',
              roomId,
              sender: '@al:example.org',
              timestamp: 10,
              preview: 'Message deleted',
              eventType: 'm.room.message',
            },
          ]),
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('al: [Deleted message]');
  });

  it('пропускает redacted state event и берёт следующее сообщение', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([
            {
              kind: 'redacted',
              eventId: 'e1',
              roomId,
              sender: '@bob:example.org',
              timestamp: 10,
              preview: 'Message deleted',
              eventType: 'm.room.member',
            },
            message('e2', '@al:example.org', 'Yo'),
          ]),
          members: [makeMember('@al:example.org', 'Al')],
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('Al: Yo');
  });

  it('использует core profile, если участник комнаты неизвестен', () => {
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          timeline: makeTimeline([message('e1', '@al:example.org', 'Yo')]),
          profiles: { '@al:example.org': { userId: '@al:example.org', displayName: 'Al Profile' } },
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('Al Profile: Yo');
  });

  it('отбрасывает комнаты без непрочитанных', () => {
    expect(
      buildUnreadPaletteItems(session, [makeInput({ unread: { total: 0, highlight: 0 } })], labels)
    ).toHaveLength(0);
  });

  it('сортирует по highlight, затем total и активности, и ограничивает список', () => {
    const rooms: UnreadPaletteRoomInput[] = [];
    for (let i = 0; i < UNREAD_LIST_LIMIT + 5; i += 1) {
      const roomId = `!r${i}:example.org`;
      rooms.push(
        makeInput({
          roomId,
          item: makeRoomItem(roomId),
          room: makeRoom(roomId, i),
          unread: { total: i + 1, highlight: 0 },
        })
      );
    }
    rooms[0] = { ...rooms[0], unread: { total: 1, highlight: 5 } };
    const result = buildUnreadPaletteItems(session, rooms, labels);
    expect(result).toHaveLength(UNREAD_LIST_LIMIT);
    expect(result[0].item.roomId).toBe('!r0:example.org');
  });

  it('не включает пространства', () => {
    const spaceItem: PaletteItem = {
      id: 'space:!s:example.org',
      category: PaletteCategory.Spaces,
      title: 'Space',
      keywords: [],
      roomId: '!s:example.org',
      run: () => undefined,
    };
    expect(
      buildUnreadPaletteItems(
        session,
        [makeInput({ item: spaceItem, unread: { total: 3, highlight: 0 } })],
        labels
      )
    ).toHaveLength(0);
  });

  it('пропускает unsupported и берёт следующее сообщение', () => {
    const roomId = '!a:example.org';
    const [entry] = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([
            {
              kind: 'unsupported',
              eventId: 'u1',
              roomId,
              sender: '@bob:example.org',
              timestamp: 1,
              eventType: 'm.unknown',
              preview: 'Unsupported',
              content: {},
            },
            message('e2', '@al:example.org', 'Yo'),
          ]),
          members: [makeMember('@al:example.org', 'Al')],
        }),
      ],
      labels
    );
    expect(entry.item.preview).toBe('Al: Yo');
  });

  it('redacted encrypted/sticker считаются message-like, redacted unknown/state — нет', () => {
    const roomId = '!a:example.org';
    const enc = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([
            {
              kind: 'redacted',
              eventId: 'e1',
              roomId,
              sender: '@al:example.org',
              timestamp: 1,
              preview: 'x',
              eventType: 'm.room.encrypted',
            },
          ]),
        }),
      ],
      labels
    );
    expect(enc[0].item.preview).toBe('al: [Deleted message]');
    const state = buildUnreadPaletteItems(
      session,
      [
        makeInput({
          roomId,
          timeline: makeTimeline([
            {
              kind: 'redacted',
              eventId: 'e1',
              roomId,
              sender: '@al:example.org',
              timestamp: 1,
              preview: 'x',
              eventType: 'm.room.topic',
            },
          ]),
        }),
      ],
      labels
    );
    expect(state[0].item.preview).toBeUndefined();
  });

  it('обрезает body по границе 120/121', () => {
    const body120 = 'a'.repeat(120);
    const body121 = 'a'.repeat(121);
    const [e120] = buildUnreadPaletteItems(
      session,
      [makeInput({ timeline: makeTimeline([message('e1', '@a:ex.org', body120)]) })],
      labels
    );
    const [e121] = buildUnreadPaletteItems(
      session,
      [makeInput({ timeline: makeTimeline([message('e1', '@a:ex.org', body121)]) })],
      labels
    );
    expect(e120.item.preview).toBe(`a: ${body120}`);
    expect(e121.item.preview).toBe(`a: ${'a'.repeat(120)}…`);
  });

  it('message без body показывает encrypted label', () => {
    const [entry] = buildUnreadPaletteItems(
      session,
      [makeInput({ timeline: makeTimeline([message('e1', '@a:ex.org', '')]) })],
      labels
    );
    expect(entry.item.preview).toBe('a: [Encrypted message]');
  });

  it('сохраняет stable tie по активности и missing room не роняет item', () => {
    const a = makeInput({
      roomId: '!a:ex.org',
      item: makeRoomItem('!a:ex.org', 'A'),
      room: makeRoom('!a:ex.org', 10),
    });
    const b = makeInput({
      roomId: '!b:ex.org',
      item: makeRoomItem('!b:ex.org', 'B'),
      room: null,
      unread: { total: 1, highlight: 0 },
    });
    const c = makeInput({
      roomId: '!c:ex.org',
      item: makeRoomItem('!c:ex.org', 'C'),
      room: makeRoom('!c:ex.org', 10),
    });
    const result = buildUnreadPaletteItems(session, [a, b, c], labels);
    expect(result.map((r) => r.item.roomId)).toEqual(['!a:ex.org', '!c:ex.org', '!b:ex.org']);
  });

  it('score highlight * 1000 + total, total > 1000 может перевесить highlight', () => {
    const high = makeInput({
      roomId: '!h:ex.org',
      item: makeRoomItem('!h:ex.org'),
      room: makeRoom('!h:ex.org', 1),
      unread: { total: 1, highlight: 1 },
    });
    const many = makeInput({
      roomId: '!m:ex.org',
      item: makeRoomItem('!m:ex.org'),
      room: makeRoom('!m:ex.org', 2),
      unread: { total: 1005, highlight: 0 },
    });
    const result = buildUnreadPaletteItems(session, [high, many], labels);
    expect(result[0].item.roomId).toBe('!m:ex.org');
  });
});

describe('matchUnreadItem', () => {
  const item: PaletteItem = {
    ...makeRoomItem('!a:example.org', 'General'),
    subtitle: '@bob:example.org',
    preview: 'Al: Yo',
  };

  it('матчит по заголовку, описанию и превью', () => {
    expect(matchUnreadItem(item, 'gen')).toBe(true);
    expect(matchUnreadItem(item, 'bob')).toBe(true);
    expect(matchUnreadItem(item, 'Yo')).toBe(true);
  });

  it('не матчит при отсутствии совпадения', () => {
    expect(matchUnreadItem(item, 'zzz')).toBe(false);
  });

  it('пустой запрос матчит всё', () => {
    expect(matchUnreadItem(item, '  ')).toBe(true);
  });
});
