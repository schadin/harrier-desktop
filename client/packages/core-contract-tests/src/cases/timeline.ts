import { expect } from 'vitest';
import { contractTest } from '../suite';

export const timelineCases = [
  contractTest('live messages are listed in order with sender and body', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'first' },
              { eventId: '$2', sender: '@bob:example.org', body: 'second' },
            ],
          },
        ],
      });
      const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
      expect(
        timeline.items.map((item) => [
          item.eventId,
          item.sender,
          item.kind === 'message' && item.content.body,
        ])
      ).toEqual([
        ['$1', '@alice:example.org', 'first'],
        ['$2', '@bob:example.org', 'second'],
      ]);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('message content exposes formatted body and format', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              {
                eventId: '$1',
                sender: '@alice:example.org',
                body: 'bold',
                formattedBody: '<b>bold</b>',
              },
            ],
          },
        ],
      });
      const [item] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(item?.kind === 'message' && item.content).toMatchObject({
        msgtype: 'm.text',
        body: 'bold',
        formattedBody: '<b>bold</b>',
        format: 'org.matrix.custom.html',
      });
      expect(item?.kind === 'message' && item.content.raw).toMatchObject({
        msgtype: 'm.text',
        body: 'bold',
        formatted_body: '<b>bold</b>',
        format: 'org.matrix.custom.html',
      });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('an edit replaces the formatted body too', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              {
                eventId: '$1',
                sender: '@alice:example.org',
                body: 'plain',
                formattedBody: '<i>plain</i>',
              },
              {
                eventId: '$2',
                sender: '@alice:example.org',
                body: 'fixed',
                formattedBody: '<i>fixed</i>',
                replaces: '$1',
              },
            ],
          },
        ],
      });
      const [item] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(item?.kind === 'message' && item.content).toMatchObject({
        msgtype: 'm.text',
        body: 'fixed',
        formattedBody: '<i>fixed</i>',
        format: 'org.matrix.custom.html',
      });
      expect(item?.kind === 'message' && item.content.raw).toMatchObject({
        msgtype: 'm.text',
        body: 'fixed',
        formatted_body: '<i>fixed</i>',
        format: 'org.matrix.custom.html',
      });
      expect(item?.kind === 'message' && item.edited).toBe(true);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('media messages expose attachment metadata', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              {
                eventId: '$1',
                sender: '@alice:example.org',
                body: 'cat.png',
                msgtype: 'm.image',
                url: 'mxc://example.org/cat',
                filename: 'cat.png',
                info: { mimetype: 'image/png', size: 1024, w: 320, h: 240 },
              },
              {
                eventId: '$2',
                sender: '@alice:example.org',
                body: 'Berlin',
                msgtype: 'm.location',
                info: { thumbnail_url: 'mxc://example.org/thumb' },
                url: 'mxc://example.org/geo',
              },
            ],
          },
        ],
      });
      const [image, location] = core.timeline.timeline('!room:example.org').getSnapshot()
        .value.items;
      expect(image?.kind === 'message' && image.content.attachment).toEqual({
        kind: 'image',
        mxcUrl: 'mxc://example.org/cat',
        filename: 'cat.png',
        mimetype: 'image/png',
        size: 1024,
        width: 320,
        height: 240,
      });
      expect(location?.kind === 'message' && location.content.attachment).toEqual({
        kind: 'location',
        mxcUrl: 'mxc://example.org/geo',
      });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('state events expose state key and previous content', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            timelineStateEvents: [
              {
                eventId: '$member1',
                sender: '@alice:example.org',
                type: 'm.room.member',
                stateKey: '@bob:example.org',
                content: { membership: 'join', displayname: 'Bob' },
                prevContent: { membership: 'invite', displayname: 'Bob' },
              },
            ],
          },
        ],
      });
      const [item] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(item?.kind).toBe('state');
      if (item?.kind !== 'state') return;
      expect(item.eventType).toBe('m.room.member');
      expect(item.stateKey).toBe('@bob:example.org');
      expect(item.content).toMatchObject({ membership: 'join', displayname: 'Bob' });
      expect(item.prevContent).toMatchObject({ membership: 'invite', displayname: 'Bob' });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('an edit replaces the body and is not listed as its own item', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'typo' },
              { eventId: '$2', sender: '@alice:example.org', body: 'fixed', replaces: '$1' },
            ],
          },
        ],
      });
      const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
      expect(timeline.items.map((item) => item.eventId)).toEqual(['$1']);
      const [item] = timeline.items;
      expect(item?.kind === 'message' && item.content.body).toBe('fixed');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('a redacted message is listed as redacted without its body', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'secret', redacted: true },
            ],
          },
        ],
      });
      const [item] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(item?.kind).toBe('redacted');
      expect(item && 'content' in item).toBe(false);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('a reply keeps the id of the event it answers', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'question' },
              { eventId: '$2', sender: '@bob:example.org', body: 'answer', replyTo: '$1' },
            ],
          },
        ],
      });
      const [, reply] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(reply?.kind === 'message' && reply.replyTo).toBe('$1');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('reactions are counted per key on the reacted message', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'hi' }],
            reactions: [
              { eventId: '$r1', target: '$1', sender: '@bob:example.org', key: '👍' },
              { eventId: '$r2', target: '$1', sender: '@carol:example.org', key: '👍' },
              {
                eventId: '$r3',
                target: '$1',
                sender: '@bob:example.org',
                key: '🎉',
                shortcode: 'tada',
              },
            ],
          },
        ],
      });
      const [item] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(item?.kind === 'message' && item.reactions).toEqual([
        {
          key: '👍',
          count: 2,
          senders: ['@bob:example.org', '@carol:example.org'],
          events: [
            { eventId: '$r1', sender: '@bob:example.org', key: '👍' },
            { eventId: '$r2', sender: '@carol:example.org', key: '👍' },
          ],
        },
        {
          key: '🎉',
          count: 1,
          senders: ['@bob:example.org'],
          shortcode: 'tada',
          events: [{ eventId: '$r3', sender: '@bob:example.org', key: '🎉', shortcode: 'tada' }],
        },
      ]);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('remote read receipts list the readers of the event', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'first' },
              { eventId: '$2', sender: '@alice:example.org', body: 'second' },
            ],
            receipts: [{ eventId: '$1', userId: '@bob:example.org' }],
          },
        ],
      });
      const [first, second] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(first?.kind === 'message' && first.readBy).toEqual(['@bob:example.org']);
      expect(second?.kind === 'message' && second.readBy).toBeUndefined();
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'timeline reports backward history when a pagination token is known',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'recent' }],
              backwardToken: 't1',
            },
          ],
        });
        expect(
          core.timeline.timeline('!room:example.org').getSnapshot().value.hasBackwardHistory
        ).toBe(true);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('timeline reports no backward history for a fully loaded room', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'only' }],
          },
        ],
      });
      expect(
        core.timeline.timeline('!room:example.org').getSnapshot().value.hasBackwardHistory
      ).toBe(false);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('own read receipt is exposed as the room read position', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'first' },
              { eventId: '$2', sender: '@alice:example.org', body: 'second' },
            ],
            receipts: [{ eventId: '$1', userId: '@tester:example.org' }],
          },
        ],
      });
      expect(core.timeline.timeline('!room:example.org').getSnapshot().value.readUpTo).toBe('$1');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'unreadStartIndex counts displayed items before a filtered edit receipt target',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              messages: [
                { eventId: '$old', sender: '@alice:example.org', body: 'old' },
                {
                  eventId: '$edit',
                  sender: '@alice:example.org',
                  body: 'edited',
                  replaces: '$old',
                },
                { eventId: '$new', sender: '@alice:example.org', body: 'new' },
              ],
              receipts: [{ eventId: '$edit', userId: '@tester:example.org' }],
            },
          ],
        });
        const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
        expect(timeline.items.map((item) => item.eventId)).toEqual(['$old', '$new']);
        expect(timeline.readUpTo).toBe('$edit');
        expect(timeline.unreadStartIndex).toBe(1);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'unreadStartIndex is absent when the SDK cannot resolve the receipt target',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'first' }],
              receipts: [{ eventId: '$outside', userId: '@tester:example.org' }],
            },
          ],
        });
        const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
        expect(timeline.readUpTo).toBeUndefined();
        expect(timeline.unreadStartIndex).toBeUndefined();
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('sending and failed messages keep their send status', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@tester:example.org', body: 'pending', status: 'sending' },
              { eventId: '$2', sender: '@tester:example.org', body: 'broken', status: 'failed' },
            ],
          },
        ],
      });
      const { items } = core.timeline.timeline('!room:example.org').getSnapshot().value;
      expect(items.map((item) => (item.kind === 'message' ? item.status : null))).toEqual([
        'sending',
        'failed',
      ]);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('encrypted messages expose decryption failure and preview', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              {
                eventId: '$1',
                sender: '@alice:example.org',
                body: 'ciphertext',
                encrypted: true,
                failure: 'missing-keys',
              },
            ],
          },
        ],
      });
      const [item] = core.timeline.timeline('!room:example.org').getSnapshot().value.items;
      expect(item?.kind).toBe('encrypted');
      expect(item?.kind === 'encrypted' && item.failure).toBe('missing-keys');
      expect(item?.preview).toBe('Unable to decrypt message');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('text preview is normalized and redaction has its own preview', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'hello   world\nagain' },
              { eventId: '$2', sender: '@alice:example.org', body: 'secret', redacted: true },
            ],
          },
        ],
      });
      const [text, redacted] = core.timeline.timeline('!room:example.org').getSnapshot()
        .value.items;
      expect(text?.preview).toBe('hello world again');
      expect(redacted?.preview).toBe('Message deleted');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('thread replies keep the root event id', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$root', sender: '@alice:example.org', body: 'root' },
              {
                eventId: '$reply',
                sender: '@bob:example.org',
                body: 'reply',
                threadRoot: '$root',
              },
            ],
          },
        ],
      });
      expect(
        core.timeline
          .timeline('!room:example.org')
          .getSnapshot()
          .value.items.map((item) => item.eventId)
      ).toEqual(['$root']);
      const result = await core.timeline.event('!room:example.org', '$reply');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toMatchObject({ kind: 'message', threadRoot: '$root' });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'paginateBackward prepends history and clears the token at the end',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              backwardToken: 't1',
              messages: [{ eventId: '$recent', sender: '@alice:example.org', body: 'recent' }],
              history: {
                messages: [{ eventId: '$older', sender: '@alice:example.org', body: 'older' }],
              },
            },
          ],
        });
        const result = await core.timeline.paginateBackward('!room:example.org', 10);
        expect(result.ok).toBe(true);
        const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
        expect(timeline.items.map((item) => item.eventId)).toEqual(['$older', '$recent']);
        expect(timeline.hasBackwardHistory).toBe(false);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'focusEvent returns absolute index and exposes the focused chain',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              messages: [
                { eventId: '$1', sender: '@alice:example.org', body: 'first' },
                { eventId: '$2', sender: '@alice:example.org', body: 'second' },
                { eventId: '$3', sender: '@alice:example.org', body: 'third' },
              ],
            },
          ],
        });
        const result = await core.timeline.focusEvent('!room:example.org', '$2');
        expect(result).toEqual({ ok: true, value: 1 });
        const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
        expect(timeline.focusedEventId).toBe('$2');
        expect(timeline.items.map((item) => item.eventId)).toEqual(['$1', '$2', '$3']);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'focusEvent loads a missing event through the context transport',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              backwardToken: 't1',
              messages: [{ eventId: '$recent', sender: '@alice:example.org', body: 'recent' }],
              history: {
                messages: [{ eventId: '$older', sender: '@alice:example.org', body: 'older' }],
              },
            },
          ],
        });
        const result = await core.timeline.focusEvent('!room:example.org', '$older');
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.value).toBe(0);
        const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
        expect(timeline.focusedEventId).toBe('$older');
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'liveTimeline keeps the live chain while display timeline is focused',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              backwardToken: 't1',
              messages: [{ eventId: '$live', sender: '@alice:example.org', body: 'live' }],
              history: {
                messages: [{ eventId: '$older', sender: '@alice:example.org', body: 'older' }],
              },
            },
          ],
        });
        const displayStore = core.timeline.timeline('!room:example.org');
        const liveStore = core.timeline.liveTimeline('!room:example.org');
        const liveBefore = liveStore.getSnapshot();
        const result = await core.timeline.focusEvent('!room:example.org', '$older');
        expect(result.ok).toBe(true);

        const display = displayStore.getSnapshot().value;
        const live = liveStore.getSnapshot().value;
        expect(liveStore.getSnapshot()).toBe(liveBefore);
        expect(display.focusedEventId).toBe('$older');
        expect(display.items.map((item) => item.eventId)).toEqual(['$older']);
        expect(live.focusedEventId).toBeUndefined();
        expect(live.items.map((item) => item.eventId)).toEqual(['$live']);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('clearFocus returns the timeline to the live chain', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [
              { eventId: '$1', sender: '@alice:example.org', body: 'first' },
              { eventId: '$2', sender: '@alice:example.org', body: 'second' },
            ],
          },
        ],
      });
      const liveStore = core.timeline.liveTimeline('!room:example.org');
      const liveBefore = liveStore.getSnapshot();
      await core.timeline.focusEvent('!room:example.org', '$1');
      core.timeline.clearFocus('!room:example.org');
      const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
      expect(liveStore.getSnapshot()).toBe(liveBefore);
      expect(timeline.focusedEventId).toBeUndefined();
      expect(timeline.items.map((item) => item.eventId)).toEqual(['$1', '$2']);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('paginateForward is a no-op on the live chain', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'only' }],
          },
        ],
      });
      const result = await core.timeline.paginateForward('!room:example.org', 10);
      expect(result.ok).toBe(true);
      const timeline = core.timeline.timeline('!room:example.org').getSnapshot().value;
      expect(timeline.items.map((item) => item.eventId)).toEqual(['$1']);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('event resolves a loaded message as a TimelineItem', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'hello' }],
          },
        ],
      });
      const result = await core.timeline.event('!room:example.org', '$1');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toMatchObject({
        kind: 'message',
        eventId: '$1',
        sender: '@alice:example.org',
      });
      if (result.value?.kind !== 'message') return;
      expect(result.value.content.body).toBe('hello');
      expect(result.value.content.raw).toMatchObject({ body: 'hello' });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('event resolves an event that is only reachable via context', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$recent', sender: '@alice:example.org', body: 'recent' }],
            history: {
              messages: [{ eventId: '$older', sender: '@alice:example.org', body: 'older' }],
            },
          },
        ],
      });
      const result = await core.timeline.event('!room:example.org', '$older');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toMatchObject({ kind: 'message', eventId: '$older' });
      if (result.value?.kind !== 'message') return;
      expect(result.value.content.body).toBe('older');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('event returns null for an unknown event', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'only' }],
          },
        ],
      });
      const result = await core.timeline.event('!room:example.org', '$unknown');
      expect(result).toEqual({ ok: true, value: null });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('event fails for an unknown room', async (harness) => {
    const core = await harness.create();
    try {
      const result = await core.timeline.event('!missing:example.org', '$1');
      expect(result.ok).toBe(false);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('focusEvent fails for an unknown event', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'only' }],
          },
        ],
      });
      const result = await core.timeline.focusEvent('!room:example.org', '$unknown');
      expect(result.ok).toBe(false);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('eventsRange maps a timestamp anchor to one raw forward page', async (harness) => {
    const core = await harness.create();
    const roomId = '!range:example.org';
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId,
            membership: 'join',
            range: {
              timestamp: 1_700_000_000_123,
              eventId: '$anchor',
              startToken: 'range-start',
              pages: [
                {
                  from: 'range-start',
                  messages: [
                    {
                      eventId: '$message',
                      sender: '@alice:example.org',
                      body: 'one',
                      timestamp: 124,
                    },
                    {
                      eventId: '$state',
                      sender: '@bob:example.org',
                      body: '',
                      eventType: 'm.room.topic',
                      stateKey: '',
                      content: { topic: 'Rules' },
                      timestamp: 125,
                    },
                  ],
                  nextToken: 'range-next',
                },
              ],
            },
          },
        ],
      });
      const timeline = core.timeline.timeline(roomId);
      const before = timeline.getSnapshot();
      const result = await core.timeline.eventsRange(roomId, {
        timestamp: 1_700_000_000_123,
      });
      expect(result).toStrictEqual({
        ok: true,
        value: {
          events: [
            {
              eventId: '$message',
              roomId,
              sender: '@alice:example.org',
              type: 'm.room.message',
              content: { msgtype: 'm.text', body: 'one' },
              timestamp: 124,
              redacted: false,
            },
            {
              eventId: '$state',
              roomId,
              sender: '@bob:example.org',
              type: 'm.room.topic',
              content: { topic: 'Rules' },
              timestamp: 125,
              stateKey: '',
              redacted: false,
            },
          ],
          nextToken: 'range-next',
        },
      });
      expect(timeline.getSnapshot()).toBe(before);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'eventsRange token pagination preserves order without anchor or context events',
    async (harness) => {
      const core = await harness.create();
      const roomId = '!range-pages:example.org';
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId,
              membership: 'join',
              range: {
                timestamp: 100,
                eventId: '$anchor',
                startToken: 'range-start',
                pages: [
                  {
                    from: 'range-start',
                    messages: [{ eventId: '$one', sender: '@alice:example.org', body: 'one' }],
                    nextToken: 'range-next',
                  },
                  {
                    from: 'range-next',
                    messages: [
                      { eventId: '$two', sender: '@bob:example.org', body: 'two', timestamp: 102 },
                      {
                        eventId: '$three',
                        sender: '@carol:example.org',
                        body: 'three',
                        timestamp: 103,
                      },
                    ],
                  },
                ],
              },
            },
          ],
        });
        const callCountBefore = harness.getCalls().length;
        const result = await core.timeline.eventsRange(roomId, { token: 'range-next', limit: 2 });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.events.map((event) => event.eventId)).toEqual(['$two', '$three']);
        expect(result.value).not.toHaveProperty('nextToken');
        const relevantCalls = harness
          .getCalls()
          .slice(callCountBefore)
          .filter((call) => {
            const { path } = call;
            return (
              path.endsWith('/timestamp_to_event') ||
              path.includes('/context/') ||
              path.endsWith('/messages')
            );
          });
        expect(relevantCalls).toStrictEqual([
          {
            method: 'GET',
            path: `/rooms/${encodeURIComponent(roomId)}/messages`,
            query: { limit: '2', dir: 'f', from: 'range-next' },
          },
        ]);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'eventsRange returns an empty page without messages when context start is missing',
    async (harness) => {
      const core = await harness.create();
      const roomId = '!range-empty:example.org';
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId,
              membership: 'join',
              range: {
                timestamp: 100,
                eventId: '$anchor',
                pages: [
                  {
                    from: 'range-start',
                    messages: [
                      { eventId: '$unreachable', sender: '@alice:example.org', body: 'no' },
                    ],
                  },
                ],
              },
            },
          ],
        });
        expect(await core.timeline.eventsRange(roomId, { timestamp: 100 })).toStrictEqual({
          ok: true,
          value: { events: [] },
        });
        expect(harness.getCalls().some((call) => call.path.endsWith('/messages'))).toBe(false);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'eventsRange retains non-message and redacted wire type and content',
    async (harness) => {
      const core = await harness.create();
      const roomId = '!range-wire:example.org';
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId,
              membership: 'join',
              range: {
                timestamp: 100,
                eventId: '$anchor',
                startToken: 'range-start',
                pages: [
                  {
                    from: 'range-start',
                    messages: [
                      {
                        eventId: '$member',
                        sender: '@bob:example.org',
                        body: '',
                        eventType: 'm.room.member',
                        stateKey: '@bob:example.org',
                        content: { membership: 'join' },
                        timestamp: 101,
                      },
                      {
                        eventId: '$reaction',
                        sender: '@carol:example.org',
                        body: '',
                        eventType: 'm.reaction',
                        content: {
                          'm.relates_to': {
                            rel_type: 'm.annotation',
                            event_id: '$message',
                            key: '👍',
                          },
                        },
                        timestamp: 102,
                      },
                      {
                        eventId: '$redacted',
                        sender: '@alice:example.org',
                        body: 'ignored',
                        eventType: 'm.room.message',
                        content: { msgtype: 'm.bad.encrypted', body: 'wire ciphertext' },
                        redacted: true,
                        timestamp: 103,
                      },
                    ],
                  },
                ],
              },
            },
          ],
        });
        const result = await core.timeline.eventsRange(roomId, { timestamp: 100 });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.events).toStrictEqual([
          {
            eventId: '$member',
            roomId,
            sender: '@bob:example.org',
            type: 'm.room.member',
            content: { membership: 'join' },
            timestamp: 101,
            stateKey: '@bob:example.org',
            redacted: false,
          },
          {
            eventId: '$reaction',
            roomId,
            sender: '@carol:example.org',
            type: 'm.reaction',
            content: {
              'm.relates_to': { rel_type: 'm.annotation', event_id: '$message', key: '👍' },
            },
            timestamp: 102,
            redacted: false,
          },
          {
            eventId: '$redacted',
            roomId,
            sender: '@alice:example.org',
            type: 'm.room.message',
            content: { msgtype: 'm.bad.encrypted', body: 'wire ciphertext' },
            timestamp: 103,
            redacted: true,
          },
        ]);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'eventsRange keeps an empty chunk paginable when the server returns a token',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!range-empty-chunk:example.org',
              membership: 'join',
              range: {
                timestamp: 100,
                eventId: '$anchor',
                startToken: 'range-start',
                pages: [{ from: 'range-start', messages: [], nextToken: 'range-next' }],
              },
            },
          ],
        });
        expect(
          await core.timeline.eventsRange('!range-empty-chunk:example.org', { timestamp: 100 })
        ).toStrictEqual({
          ok: true,
          value: { events: [], nextToken: 'range-next' },
        });
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('eventsRange rejects invalid queries before transport', async (harness) => {
    const core = await harness.create();
    const queries = [
      null,
      {},
      { timestamp: Number.NaN },
      { timestamp: Number.POSITIVE_INFINITY },
      { timestamp: Number.NEGATIVE_INFINITY },
      { timestamp: 1, limit: 0 },
      { timestamp: 1, limit: -1 },
      { timestamp: 1, limit: 1.5 },
      { timestamp: 1, limit: Number.NaN },
      { timestamp: 1, limit: Number.POSITIVE_INFINITY },
      { timestamp: 1, limit: null },
      { token: '' },
      { timestamp: 1, token: 'range-next' },
    ];
    try {
      await queries.reduce(async (previous, query) => {
        await previous;
        const result = await core.timeline.eventsRange('!range:example.org', query as never);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe('invalid-request');
      }, Promise.resolve());
      expect(
        harness.getCalls().filter((call) => {
          const { path } = call;
          return (
            path.endsWith('/timestamp_to_event') ||
            path.includes('/context/') ||
            path.endsWith('/messages')
          );
        })
      ).toEqual([]);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('eventsRange normalizes 404 and 429 with retry metadata', async (harness) => {
    const core = await harness.create();
    const roomId = '!range-errors:example.org';
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId,
            membership: 'join',
            range: {
              timestamp: 100,
              eventId: '$anchor',
              startToken: 'range-start',
              pages: [
                {
                  from: 'range-start',
                  messages: [{ eventId: '$one', sender: '@alice:example.org', body: 'one' }],
                },
              ],
            },
          },
        ],
      });
      harness.failNextOperation('/timestamp_to_event', {
        operation: '/timestamp_to_event',
        httpStatus: 404,
        errcode: 'M_NOT_FOUND',
        error: 'Anchor not found',
      });
      const missing = await core.timeline.eventsRange(roomId, { timestamp: 100 });
      expect(missing.ok).toBe(false);
      if (!missing.ok) {
        expect(missing.error).toMatchObject({
          code: 'not-found',
          retryable: false,
          httpStatus: 404,
          errcode: 'M_NOT_FOUND',
        });
      }

      harness.failNextOperation('/messages', {
        operation: '/messages',
        httpStatus: 429,
        errcode: 'M_LIMIT_EXCEEDED',
        error: 'Slow down',
        retryAfterMs: 1250,
        data: { retry_after_ms: 1250 },
      });
      const limited = await core.timeline.eventsRange(roomId, { timestamp: 100 });
      expect(limited.ok).toBe(false);
      if (!limited.ok) {
        expect(limited.error).toMatchObject({
          code: 'rate-limited',
          retryable: true,
          httpStatus: 429,
          errcode: 'M_LIMIT_EXCEEDED',
          retryAfterMs: 1250,
          data: { retry_after_ms: 1250, errcode: 'M_LIMIT_EXCEEDED', error: 'Slow down' },
        });
      }
      expect(await core.timeline.eventsRange(roomId, { timestamp: 100 })).toMatchObject({
        ok: true,
      });
    } finally {
      await harness.dispose(core);
    }
  }),
];
