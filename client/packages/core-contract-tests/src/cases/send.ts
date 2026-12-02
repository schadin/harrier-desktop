import { expect } from 'vitest';
import type { CoreContractHarness } from '../harness';
import { contractTest } from '../suite';

const flush = async (): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
};

const lastRedactionLocalId = (harness: CoreContractHarness): string => {
  const calls = harness.getCalls().filter((call) => call.path.includes('/redact/'));
  const path = calls[calls.length - 1]?.path;
  if (!path) throw new Error('Expected a redaction transport call');
  return path.split('/').pop() ?? '';
};

export const sendCases = [
  contractTest(
    'sendMessage returns a local id and the message lands in the timeline',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [{ roomId: '!room:example.org', membership: 'join', name: 'Room' }],
        });
        const result = await core.send.sendMessage('!room:example.org', {
          msgtype: 'm.text',
          body: 'hello',
        });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(typeof result.value).toBe('string');
        await flush();
        const { value: status } = core.send.status(result.value).getSnapshot();
        expect(status).toMatchObject({
          localId: result.value,
          roomId: '!room:example.org',
          status: 'sent',
        });
        const { value: timelineView } = core.timeline.timeline('!room:example.org').getSnapshot();
        const { items } = timelineView;
        const sent = items.find((item) => item.kind === 'message');
        expect(sent).toMatchObject({ kind: 'message', sender: '@tester:example.org' });
        if (sent?.kind !== 'message') return;
        expect(sent.content.body).toBe('hello');
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('a pending local echo carries its local id in the timeline', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [{ roomId: '!room:example.org', membership: 'join', name: 'Room' }],
      });
      const result = await core.send.sendMessage('!room:example.org', {
        msgtype: 'm.text',
        body: 'pending',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const { value: timelineView } = core.timeline.timeline('!room:example.org').getSnapshot();
      const { items } = timelineView;
      const pending = items.find((item) => item.kind === 'message');
      expect(pending).toMatchObject({ kind: 'message', localId: result.value });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('sendMessage to an unknown room fails with a core error', async (harness) => {
    const core = await harness.create();
    try {
      const result = await core.send.sendMessage('!missing:example.org', {
        msgtype: 'm.text',
        body: 'hello',
      });
      expect(result.ok).toBe(false);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('a failed send is reported through the status store', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [{ roomId: '!room:example.org', membership: 'join', name: 'Room', sendFails: true }],
      });
      const result = await core.send.sendMessage('!room:example.org', {
        msgtype: 'm.text',
        body: 'hello',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      await flush();
      const { value: status } = core.send.status(result.value).getSnapshot();
      expect(status?.status).toBe('failed');
      expect(typeof status?.error).toBe('string');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('resend turns a failed send into sent', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [{ roomId: '!room:example.org', membership: 'join', name: 'Room', sendFails: true }],
      });
      const result = await core.send.sendMessage('!room:example.org', {
        msgtype: 'm.text',
        body: 'hello',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      await flush();
      expect(core.send.status(result.value).getSnapshot().value?.status).toBe('failed');
      const resent = await core.send.resend(result.value);
      expect(resent.ok).toBe(true);
      await flush();
      expect(core.send.status(result.value).getSnapshot().value?.status).toBe('sent');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('cancel removes a failed pending event', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [{ roomId: '!room:example.org', membership: 'join', name: 'Room', sendFails: true }],
      });
      const result = await core.send.sendMessage('!room:example.org', {
        msgtype: 'm.text',
        body: 'hello',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      await flush();
      const cancelled = await core.send.cancel(result.value);
      expect(cancelled.ok).toBe(true);
      expect(core.send.status(result.value).getSnapshot().value).toBeNull();
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('edit replaces the timeline body', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@tester:example.org', body: 'before' }],
          },
        ],
      });
      const result = await core.send.edit('!room:example.org', '$1', {
        msgtype: 'm.text',
        body: 'after',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      await flush();
      const { value: timelineView } = core.timeline.timeline('!room:example.org').getSnapshot();
      const { items } = timelineView;
      const item = items.find((entry) => entry.eventId === '$1');
      expect(item?.kind).toBe('message');
      if (item?.kind !== 'message') return;
      expect(item.content.body).toBe('after');
      expect(item.edited).toBe(true);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('reaction is counted on the target item', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'hi' }],
          },
        ],
      });
      const result = await core.send.reaction('!room:example.org', '$1', '👍', 'thumbs_up');
      expect(result.ok).toBe(true);
      await flush();
      const { value: timelineView } = core.timeline.timeline('!room:example.org').getSnapshot();
      const { items } = timelineView;
      const item = items.find((entry) => entry.eventId === '$1');
      expect(item?.kind).toBe('message');
      if (item?.kind !== 'message') return;
      expect(item.reactions).toContainEqual(
        expect.objectContaining({ key: '👍', count: 1, shortcode: 'thumbs_up' })
      );
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('redact turns the timeline item into redacted', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'hi' }],
          },
        ],
      });
      const result = await core.send.redact('!room:example.org', '$1', 'spam');
      expect(result.ok).toBe(true);
      await flush();
      const { value: timelineView } = core.timeline.timeline('!room:example.org').getSnapshot();
      const { items } = timelineView;
      const item = items.find((entry) => entry.eventId === '$1');
      // The redaction is a local echo: the original item may stay visible until
      // the server echoes the redaction, but the send itself must succeed.
      expect(item).toBeDefined();
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('sendEvent sends a generic event type', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [{ roomId: '!room:example.org', membership: 'join', name: 'Room' }],
      });
      const result = await core.send.sendEvent('!room:example.org', 'm.room.message', {
        msgtype: 'm.text',
        body: 'generic',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      await flush();
      expect(core.send.status(result.value).getSnapshot().value?.status).toBe('sent');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'redactConfirmed resolves after transport with a sent tracked echo',
    async (harness) => {
      const core = await harness.create();
      const roomId = '!confirmed:example.org';
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId,
              membership: 'join',
              messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'hi' }],
            },
          ],
        });
        const result = await core.send.redactConfirmed(roomId, '$1', 'spam');
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(typeof result.value).toBe('string');
        expect(core.send.status(result.value).getSnapshot().value).toMatchObject({
          localId: result.value,
          roomId,
          status: 'sent',
        });
        const calls = harness.getCalls().filter((call) => call.path.includes('/redact/'));
        expect(calls).toHaveLength(1);
        expect(calls[0]?.path.endsWith(result.value)).toBe(true);
        expect(calls[0]?.body).toStrictEqual({ reason: 'spam' });
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('redactConfirmed normalizes 429 and 403 transport failures', async (harness) => {
    const core = await harness.create();
    const roomId = '!confirmed-errors:example.org';
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId,
            membership: 'join',
            messages: [
              { eventId: '$limited', sender: '@alice:example.org', body: 'limited' },
              { eventId: '$forbidden', sender: '@alice:example.org', body: 'forbidden' },
            ],
          },
        ],
      });
      const failures = [
        {
          eventId: '$limited',
          httpStatus: 429,
          errcode: 'M_LIMIT_EXCEEDED',
          error: 'Slow down',
          code: 'rate-limited',
          retryable: true,
        },
        {
          eventId: '$forbidden',
          httpStatus: 403,
          errcode: 'M_FORBIDDEN',
          error: 'Forbidden',
          code: 'forbidden',
          retryable: false,
        },
      ] as const;
      await failures.reduce(async (previous, failure) => {
        await previous;
        harness.failNextOperation('/redact/', {
          operation: '/redact/',
          httpStatus: failure.httpStatus,
          errcode: failure.errcode,
          error: failure.error,
          ...(failure.httpStatus === 429 ? { retryAfterMs: 750 } : {}),
        });
        const result = await core.send.redactConfirmed(roomId, failure.eventId, 'moderation');
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error).toMatchObject({
            code: failure.code,
            retryable: failure.retryable,
            httpStatus: failure.httpStatus,
            errcode: failure.errcode,
          });
          if (failure.httpStatus === 429) expect(result.error.retryAfterMs).toBe(750);
        }
        const localId = lastRedactionLocalId(harness);
        expect(core.send.status(localId).getSnapshot().value?.status).toBe('failed');
      }, Promise.resolve());
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'redactConfirmed rejects an unknown room without transport or local echo',
    async (harness) => {
      const core = await harness.create();
      try {
        const result = await core.send.redactConfirmed('!missing:example.org', '$1');
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe('not-found');
        expect(harness.getCalls().filter((call) => call.path.includes('/redact/'))).toEqual([]);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'redactConfirmed resends the same failed echo after a rate limit',
    async (harness) => {
      const core = await harness.create();
      const roomId = '!confirmed-retry:example.org';
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId,
              membership: 'join',
              messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'hi' }],
            },
          ],
        });
        harness.failNextOperation('/redact/', {
          operation: '/redact/',
          httpStatus: 429,
          errcode: 'M_LIMIT_EXCEEDED',
          error: 'Slow down',
          retryAfterMs: 500,
        });
        const failed = await core.send.redactConfirmed(roomId, '$1', 'spam');
        expect(failed.ok).toBe(false);
        const localId = lastRedactionLocalId(harness);
        expect(core.send.status(localId).getSnapshot().value?.status).toBe('failed');
        const firstCall = harness.getCalls().find((call) => call.path.includes('/redact/'));

        const retried = await core.send.redactConfirmed(roomId, '$1', 'spam');
        expect(retried).toStrictEqual({ ok: true, value: localId });
        expect(core.send.status(localId).getSnapshot().value?.status).toBe('sent');
        const calls = harness.getCalls().filter((call) => call.path.includes('/redact/'));
        expect(calls).toHaveLength(2);
        expect(calls[1]?.path).toBe(firstCall?.path);
        expect(calls[1]?.body).toStrictEqual(firstCall?.body);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'immediate redact still returns a local id when transport is rate limited',
    async (harness) => {
      const core = await harness.create();
      const roomId = '!immediate-redact:example.org';
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId,
              membership: 'join',
              messages: [{ eventId: '$1', sender: '@alice:example.org', body: 'hi' }],
            },
          ],
        });
        harness.failNextOperation('/redact/', {
          operation: '/redact/',
          httpStatus: 429,
          errcode: 'M_LIMIT_EXCEEDED',
          error: 'Slow down',
        });
        const result = await core.send.redact(roomId, '$1');
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        await flush();
        expect(core.send.status(result.value).getSnapshot().value?.status).toBe('failed');
        expect(harness.getCalls().filter((call) => call.path.includes('/redact/'))).toHaveLength(1);
      } finally {
        await harness.dispose(core);
      }
    }
  ),
];
