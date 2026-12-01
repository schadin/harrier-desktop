import { expect, vi } from 'vitest';
import { contractTest } from '../suite';

const waitFor = async (assertion: () => void) => {
  await vi.waitFor(assertion, { timeout: 2000, interval: 10 });
};

export const callsCases = [
  contractTest(
    'calls session maps real MatrixRTC memberships and active tracks non-empty sessions',
    async (harness) => {
      const core = await harness.create();
      try {
        expect(core.capabilities.calls).toBe(true);
        expect(core.calls?.active.getSnapshot().value).toEqual([]);
        expect(core.calls?.session('!unknown:example.org').getSnapshot().value).toBeNull();

        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              callMemberships: [],
            },
          ],
        });

        await waitFor(() => {
          expect(core.calls?.session('!room:example.org').getSnapshot().value).toEqual({
            roomId: '!room:example.org',
            participants: [],
          });
        });
        expect(core.calls?.active.getSnapshot().value).toEqual([]);

        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              callMemberships: [
                {
                  userId: '@alice:example.org',
                  deviceId: 'DEV1',
                  memberId: 'm1',
                  callIntent: 'audio',
                },
                { userId: '@bob:example.org', deviceId: 'DEV2' },
              ],
            },
          ],
        });

        await waitFor(() => {
          expect(core.calls?.session('!room:example.org').getSnapshot().value).toEqual({
            roomId: '!room:example.org',
            participants: [
              {
                userId: '@alice:example.org',
                deviceId: 'DEV1',
                memberId: 'm1',
                callIntent: 'audio',
              },
              { userId: '@bob:example.org', deviceId: 'DEV2' },
            ],
          });
        });
        expect(core.calls?.active.getSnapshot().value).toEqual([
          {
            roomId: '!room:example.org',
            participants: [
              {
                userId: '@alice:example.org',
                deviceId: 'DEV1',
                memberId: 'm1',
                callIntent: 'audio',
              },
              { userId: '@bob:example.org', deviceId: 'DEV2' },
            ],
          },
        ]);

        // update
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              callMemberships: [
                {
                  userId: '@alice:example.org',
                  deviceId: 'DEV1',
                  memberId: 'm1',
                  callIntent: 'video',
                },
                { userId: '@bob:example.org', deviceId: 'DEV2' },
              ],
            },
          ],
        });
        await waitFor(() => {
          expect(
            core.calls?.session('!room:example.org').getSnapshot().value?.participants[0]
              ?.callIntent
          ).toBe('video');
        });

        // leave/expiry to empty
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              callMemberships: [],
            },
          ],
        });
        await waitFor(() => {
          expect(core.calls?.session('!room:example.org').getSnapshot().value).toEqual({
            roomId: '!room:example.org',
            participants: [],
          });
        });
        expect(core.calls?.active.getSnapshot().value).toEqual([]);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'active/session snapshots use structural sharing on unchanged updates',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!a:example.org',
              membership: 'join',
              name: 'A',
              callMemberships: [{ userId: '@alice:example.org', deviceId: 'D1' }],
            },
            {
              roomId: '!b:example.org',
              membership: 'join',
              name: 'B',
              callMemberships: [{ userId: '@bob:example.org', deviceId: 'D2' }],
            },
          ],
        });

        await waitFor(() => {
          expect(core.calls?.active.getSnapshot().value.length).toBe(2);
        });
        const active1 = core.calls?.active.getSnapshot().value;
        const sessionA1 = core.calls?.session('!a:example.org').getSnapshot().value;
        const participantA1 = sessionA1?.participants[0];

        // equal update
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!a:example.org',
              membership: 'join',
              callMemberships: [{ userId: '@alice:example.org', deviceId: 'D1' }],
            },
          ],
        });
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 20);
        });
        const sessionA2 = core.calls?.session('!a:example.org').getSnapshot().value;
        expect(sessionA2).toBe(sessionA1);
        expect(sessionA2?.participants[0]).toBe(participantA1);

        // update only B
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!b:example.org',
              membership: 'join',
              callMemberships: [
                { userId: '@bob:example.org', deviceId: 'D2', callIntent: 'video' },
              ],
            },
          ],
        });
        await waitFor(() => {
          expect(
            core.calls?.session('!b:example.org').getSnapshot().value?.participants[0]?.callIntent
          ).toBe('video');
        });
        const active2 = core.calls?.active.getSnapshot().value;
        expect(active2).not.toBe(active1);
        // A view should keep identity if unchanged
        expect(active2?.[0]).toBe(active1?.[0]);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('stop/logout clears call snapshots and listeners', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            callMemberships: [{ userId: '@alice:example.org', deviceId: 'D1' }],
          },
        ],
      });
      await waitFor(() => {
        expect(core.calls?.active.getSnapshot().value.length).toBe(1);
      });
      const activeStore = core.calls!.active;
      const sessionStore = core.calls!.session('!room:example.org');
      const incomingStore = core.calls!.incoming;

      await core.auth.stop();

      expect(activeStore.getSnapshot().value).toEqual([]);
      expect(sessionStore.getSnapshot().value).toBeNull();
      expect(incomingStore.getSnapshot().value).toBeNull();

      // post-stop emissions must not change snapshots
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            callMemberships: [{ userId: '@alice:example.org', deviceId: 'D1' }],
          },
        ],
      });
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
      expect(activeStore.getSnapshot().value).toEqual([]);
      expect(sessionStore.getSnapshot().value).toBeNull();
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'incoming call accepts valid RTC notifications and preserves rules',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              powerLevels: {
                users: { '@tester:example.org': 100 },
                events: { 'org.matrix.msc3401.call.member': 0 },
                state_default: 50,
                events_default: 0,
                users_default: 0,
              },
              messages: [
                { eventId: '$ref1', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
              ],
            },
          ],
        });

        await harness.emitRTCNotification({
          roomId: '!room:example.org',
          eventId: '$notif1',
          sender: '@alice:example.org',
          refEventId: '$ref1',
          notificationType: 'ring',
          senderTs: Date.now(),
          lifetime: 30000,
          intent: 'audio',
          mentions: { room: true },
        });

        await waitFor(() => {
          const incoming = core.calls?.incoming.getSnapshot().value;
          expect(incoming?.roomId).toBe('!room:example.org');
          expect(incoming?.sender).toBe('@alice:example.org');
          expect(incoming?.notificationType).toBe('ring');
          expect(incoming?.refEventId).toBe('$ref1');
          expect(incoming?.intent).toBe('audio');
        });
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'incoming rejects invalid/stale/self/call-room/permission/mention cases',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              powerLevels: {
                users: { '@tester:example.org': 100 },
                events: { 'org.matrix.msc3401.call.member': 0 },
                state_default: 50,
                events_default: 0,
                users_default: 0,
              },
              messages: [
                { eventId: '$ref1', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
              ],
            },
          ],
        });

        // self sender
        await harness.emitRTCNotification({
          roomId: '!room:example.org',
          eventId: '$self1',
          sender: '@tester:example.org',
          refEventId: '$ref1',
          notificationType: 'ring',
          senderTs: Date.now(),
          lifetime: 30000,
          mentions: { room: true },
        });
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 30);
        });
        expect(core.calls?.incoming.getSnapshot().value).toBeNull();

        // no mention
        await harness.emitRTCNotification({
          roomId: '!room:example.org',
          eventId: '$nomention',
          sender: '@alice:example.org',
          refEventId: '$ref1',
          notificationType: 'ring',
          senderTs: Date.now(),
          lifetime: 30000,
          mentions: { userIds: ['@other:example.org'] },
        });
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 30);
        });
        expect(core.calls?.incoming.getSnapshot().value).toBeNull();

        // stale
        await harness.emitRTCNotification({
          roomId: '!room:example.org',
          eventId: '$stale',
          sender: '@alice:example.org',
          refEventId: '$ref1',
          notificationType: 'ring',
          senderTs: Date.now() - 200000,
          lifetime: 30000,
          mentions: { room: true },
        });
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 30);
        });
        expect(core.calls?.incoming.getSnapshot().value).toBeNull();
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('encrypted incoming pending/success/failure and dedupe', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            powerLevels: {
              users: { '@tester:example.org': 100 },
              events: { 'org.matrix.msc3401.call.member': 0 },
              state_default: 50,
              events_default: 0,
              users_default: 0,
            },
            messages: [
              { eventId: '$ref1', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
            ],
          },
        ],
      });

      await harness.emitRTCNotification({
        roomId: '!room:example.org',
        eventId: '$enc1',
        sender: '@alice:example.org',
        refEventId: '$ref1',
        notificationType: 'notification',
        senderTs: Date.now(),
        lifetime: 30000,
        mentions: { room: true },
        encrypted: true,
      });
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 30);
      });
      expect(core.calls?.incoming.getSnapshot().value).toBeNull();

      await harness.resolveRTCNotificationDecryption('$enc1', 'success');
      await waitFor(() => {
        expect(core.calls?.incoming.getSnapshot().value?.refEventId).toBe('$ref1');
      });

      // duplicate should not publish twice
      const snap1 = core.calls?.incoming.getSnapshot();
      await harness.emitRTCNotification({
        roomId: '!room:example.org',
        eventId: '$enc1',
        sender: '@alice:example.org',
        refEventId: '$ref1',
        notificationType: 'notification',
        senderTs: Date.now(),
        lifetime: 30000,
        mentions: { room: true },
        encrypted: true,
      });
      await harness.resolveRTCNotificationDecryption('$enc1', 'success');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 30);
      });
      expect(core.calls?.incoming.getSnapshot().value).toEqual(snap1?.value);
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('encrypted incoming failure ignored', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            powerLevels: {
              users: { '@tester:example.org': 100 },
              events: { 'org.matrix.msc3401.call.member': 0 },
              state_default: 50,
              events_default: 0,
              users_default: 0,
            },
            messages: [
              { eventId: '$ref1', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
            ],
          },
        ],
      });

      await harness.emitRTCNotification({
        roomId: '!room:example.org',
        eventId: '$encfail',
        sender: '@alice:example.org',
        refEventId: '$ref1',
        notificationType: 'ring',
        senderTs: Date.now(),
        lifetime: 30000,
        mentions: { room: true },
        encrypted: true,
      });
      await harness.resolveRTCNotificationDecryption('$encfail', 'failure');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 30);
      });
      expect(core.calls?.incoming.getSnapshot().value).toBeNull();
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'decline sends exact MSC4310 content and dismiss is compare-and-clear',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              powerLevels: {
                users: { '@tester:example.org': 100 },
                events: { 'org.matrix.msc3401.call.member': 0 },
                state_default: 50,
                events_default: 0,
                users_default: 0,
              },
              messages: [
                { eventId: '$refA', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
                { eventId: '$refB', sender: '@bob:example.org', body: 'call', timestamp: 1001 },
              ],
            },
          ],
        });

        await harness.emitRTCNotification({
          roomId: '!room:example.org',
          eventId: '$nA',
          sender: '@alice:example.org',
          refEventId: '$refA',
          notificationType: 'ring',
          senderTs: Date.now(),
          lifetime: 30000,
          mentions: { room: true },
        });
        await waitFor(() =>
          expect(core.calls?.incoming.getSnapshot().value?.refEventId).toBe('$refA')
        );

        const declineResult = await core.calls!.decline('!room:example.org', '$refA');
        expect(declineResult.ok).toBe(true);
        // decline must not clear incoming
        expect(core.calls?.incoming.getSnapshot().value?.refEventId).toBe('$refA');

        const sent = harness
          .sentEvents()
          .filter((e) => e.type === 'org.matrix.msc4310.rtc.decline');
        expect(sent).toHaveLength(1);
        expect(sent[0]).toEqual({
          roomId: '!room:example.org',
          type: 'org.matrix.msc4310.rtc.decline',
          content: {
            'm.relates_to': {
              rel_type: 'm.reference',
              event_id: '$refA',
            },
          },
        });

        // newer notification B arrives
        await harness.emitRTCNotification({
          roomId: '!room:example.org',
          eventId: '$nB',
          sender: '@bob:example.org',
          refEventId: '$refB',
          notificationType: 'ring',
          senderTs: Date.now(),
          lifetime: 30000,
          mentions: { room: true },
        });
        await waitFor(() =>
          expect(core.calls?.incoming.getSnapshot().value?.refEventId).toBe('$refB')
        );

        // stale dismiss A must not clear B
        const dismissA = await core.calls!.dismissIncoming('$refA');
        expect(dismissA.ok).toBe(true);
        expect(core.calls?.incoming.getSnapshot().value?.refEventId).toBe('$refB');

        // current dismiss B clears
        const dismissB = await core.calls!.dismissIncoming('$refB');
        expect(dismissB.ok).toBe(true);
        expect(core.calls?.incoming.getSnapshot().value).toBeNull();
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'incoming enforces known ref, permission, non-live and wrong type/relation',
    async (harness) => {
      const core = await harness.create();
      try {
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!room:example.org',
              membership: 'join',
              name: 'Room',
              powerLevels: {
                users_default: 0,
                events_default: 0,
                state_default: 50,
                events: { 'org.matrix.msc3401.call.member': 50 },
              },
              messages: [
                { eventId: '$ref1', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
              ],
            },
          ],
        });

        const base = {
          roomId: '!room:example.org',
          sender: '@alice:example.org',
          refEventId: '$ref1',
          notificationType: 'ring' as const,
          senderTs: Date.now(),
          lifetime: 30000,
          mentions: { room: true },
        };

        await harness.emitRTCNotification({ ...base, eventId: '$badref', refEventId: '$missing' });
        await harness.emitRTCNotification({ ...base, eventId: '$nonlive', live: false });
        await harness.emitRTCNotification({
          ...base,
          eventId: '$badtype',
          eventType: 'm.room.message',
        });
        await harness.emitRTCNotification({
          ...base,
          eventId: '$badrel',
          relationType: 'm.replace',
        });
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 40);
        });
        expect(core.calls?.incoming.getSnapshot().value).toBeNull();

        // permission required - no permission for current user
        await harness.applySyncFixture({
          rooms: [
            {
              roomId: '!noperm:example.org',
              membership: 'join',
              name: 'NoPerm',
              powerLevels: {
                users_default: 0,
                events_default: 0,
                state_default: 50,
                events: { 'org.matrix.msc3401.call.member': 100 },
              },
              messages: [
                { eventId: '$ref2', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
              ],
            },
          ],
        });
        await harness.emitRTCNotification({
          roomId: '!noperm:example.org',
          eventId: '$noperm',
          sender: '@alice:example.org',
          refEventId: '$ref2',
          notificationType: 'ring',
          senderTs: Date.now(),
          lifetime: 30000,
          mentions: { room: true },
        });
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 40);
        });
        expect(core.calls?.incoming.getSnapshot().value).toBeNull();
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('incoming preserves senderTs fallback and lifetime clamp', async (harness) => {
    const core = await harness.create();
    try {
      const now = Date.now();
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            powerLevels: {
              users: { '@tester:example.org': 100 },
              events: { 'org.matrix.msc3401.call.member': 0 },
              state_default: 50,
              events_default: 0,
              users_default: 0,
            },
            messages: [
              { eventId: '$ref1', sender: '@alice:example.org', body: 'call', timestamp: now },
            ],
          },
        ],
      });

      // senderTs is far in future relative to event ts -> fallback to event ts
      await harness.emitRTCNotification({
        roomId: '!room:example.org',
        eventId: '$n1',
        sender: '@alice:example.org',
        refEventId: '$ref1',
        notificationType: 'ring',
        senderTs: now + 60000,
        lifetime: 300000, // clamp to 120000
        mentions: { room: true },
        timestamp: now,
      });

      await waitFor(() => {
        const incoming = core.calls?.incoming.getSnapshot().value;
        expect(incoming?.refEventId).toBe('$ref1');
        expect(incoming?.senderTs).toBe(now);
        expect(incoming?.lifetime).toBe(120000);
      });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('leave/removal clears matching incoming', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            powerLevels: {
              users: { '@tester:example.org': 100 },
              events: { 'org.matrix.msc3401.call.member': 0 },
              state_default: 50,
              events_default: 0,
              users_default: 0,
            },
            messages: [
              { eventId: '$ref1', sender: '@alice:example.org', body: 'call', timestamp: 1000 },
            ],
          },
        ],
      });
      await harness.emitRTCNotification({
        roomId: '!room:example.org',
        eventId: '$n1',
        sender: '@alice:example.org',
        refEventId: '$ref1',
        notificationType: 'ring',
        senderTs: Date.now(),
        lifetime: 60000,
        mentions: { room: true },
      });
      await waitFor(() =>
        expect(core.calls?.incoming.getSnapshot().value?.refEventId).toBe('$ref1')
      );

      await harness.applySyncFixture({
        rooms: [{ roomId: '!room:example.org', membership: 'leave', name: 'Room' }],
      });
      await waitFor(() => expect(core.calls?.incoming.getSnapshot().value).toBeNull());
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('logout clears call snapshots', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            callMemberships: [{ userId: '@alice:example.org', deviceId: 'D1' }],
          },
        ],
      });
      await waitFor(() => expect(core.calls?.active.getSnapshot().value.length).toBe(1));
      const activeStore = core.calls!.active;
      const sessionStore = core.calls!.session('!room:example.org');
      const incomingStore = core.calls!.incoming;
      await core.auth.logout();
      expect(activeStore.getSnapshot().value).toEqual([]);
      expect(sessionStore.getSnapshot().value).toBeNull();
      expect(incomingStore.getSnapshot().value).toBeNull();
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('openWidget builds widget URL with preserved semantics', async (harness) => {
    const core = await harness.create();
    try {
      await harness.applySyncFixture({
        rooms: [
          {
            roomId: '!room:example.org',
            membership: 'join',
            name: 'Room',
            direct: true,
            callMemberships: [],
          },
        ],
      });
      await waitFor(() => {
        expect(core.calls?.session('!room:example.org').getSnapshot().value).not.toBeNull();
      });

      const result = core.calls!.openWidget({
        roomId: '!room:example.org',
        video: true,
        theme: 'dark',
        entryUrl: 'https://app.example/call/',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const session = result.value;
      expect(session.widget.id).toBe('call-embed');
      expect(session.widget.name).toBe('Call');
      expect(session.widget.type).toBe('m.call');
      expect(session.widget.waitForIframeLoad).toBe(false);
      const url = new URL(session.widget.url);
      expect(url.searchParams.get('widgetId')).toBe('call-embed');
      expect(url.searchParams.get('roomId')).toBe('!room:example.org');
      expect(url.searchParams.get('intent')).toBe('start_call_dm');
      expect(url.searchParams.get('theme')).toBe('dark');
      expect(url.searchParams.get('sendNotificationType')).toBe('ring');
      expect(url.searchParams.get('skipLobby')).toBe('true');
      expect(url.searchParams.get('confineToRoom')).toBe('true');
      expect(url.searchParams.get('appPrompt')).toBe('false');
      expect(url.searchParams.get('lang')).toBe('en-EN');
      expect(url.searchParams.get('header')).toBe('none');
      session.dispose();
    } finally {
      await harness.dispose(core);
    }
  }),
];
