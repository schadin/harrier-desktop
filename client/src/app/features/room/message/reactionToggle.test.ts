import type { HarrierCore, ReactionCountView } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { toggleReaction } from './reactionToggle';

const myUserId = '@me:example.org';

const reactions = (events: ReactionCountView['events']): ReactionCountView[] => [
  { key: '👍', count: events.length, senders: events.map((e) => e.sender), events },
];

const makeCore = (over: { redact?: unknown; reaction?: unknown } = {}) => {
  const redact = vi.fn(() => Promise.resolve({ ok: true, value: {} }));
  const reaction = vi.fn(() => Promise.resolve({ ok: true, value: 'event' }));
  if (over.redact !== undefined) redact.mockImplementation(over.redact as never);
  if (over.reaction !== undefined) reaction.mockImplementation(over.reaction as never);
  return { core: { send: { redact, reaction } } as unknown as HarrierCore, redact, reaction };
};

describe('toggleReaction', () => {
  it('finds own reaction event id from ReactionCountView.events and redacts it', async () => {
    const { core, redact, reaction } = makeCore();
    const events = [
      { eventId: '$other', sender: '@other:example.org', key: '👍' },
      { eventId: '$mine', sender: myUserId, key: '👍' },
    ];

    await toggleReaction(
      core,
      '!room',
      '$target',
      '👍',
      undefined,
      reactions(events),
      myUserId,
      vi.fn()
    );

    expect(redact).toHaveBeenCalledWith('!room', '$mine');
    expect(reaction).not.toHaveBeenCalled();
  });

  it('sends reaction once without duplicate when no own reaction', async () => {
    const { core, redact, reaction } = makeCore();
    const events = [{ eventId: '$other', sender: '@other:example.org', key: '👍' }];

    await toggleReaction(
      core,
      '!room',
      '$target',
      '👍',
      undefined,
      reactions(events),
      myUserId,
      vi.fn()
    );

    expect(redact).not.toHaveBeenCalled();
    expect(reaction).toHaveBeenCalledTimes(1);
    expect(reaction).toHaveBeenCalledWith('!room', '$target', '👍', undefined);
  });

  it('passes shortcode to core.send.reaction', async () => {
    const { core, reaction } = makeCore();
    await toggleReaction(core, '!room', '$target', 'mxc://x', 'foo', [], myUserId, vi.fn());
    expect(reaction).toHaveBeenCalledWith('!room', '$target', 'mxc://x', 'foo');
  });

  it('uses event shortcode when no explicit shortcode', async () => {
    const { core, reaction } = makeCore();
    const events = [{ eventId: '$o', sender: '@o', key: 'mxc://x', shortcode: 'bar' }];
    const reactionCounts: ReactionCountView[] = [
      { key: 'mxc://x', count: 1, senders: ['@o'], events },
    ];
    await toggleReaction(
      core,
      '!room',
      '$target',
      'mxc://x',
      undefined,
      reactionCounts,
      myUserId,
      vi.fn()
    );
    expect(reaction).toHaveBeenCalledWith('!room', '$target', 'mxc://x', 'bar');
  });

  it('notifies notifySendError on !result.ok', async () => {
    const { core, redact } = makeCore({
      redact: () => Promise.resolve({ ok: false, error: new Error('nope') }),
    });
    const notify = vi.fn();
    const events = [{ eventId: '$mine', sender: myUserId, key: '👍' }];
    await toggleReaction(
      core,
      '!room',
      '$target',
      '👍',
      undefined,
      reactions(events),
      myUserId,
      notify
    );
    expect(redact).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as Error).message).toBe('nope');
  });

  it('catches redact rejection -> notifySendError, no unhandled rejection', async () => {
    const { core, redact } = makeCore({ redact: () => Promise.reject(new Error('redact failed')) });
    const notify = vi.fn();
    const events = [{ eventId: '$mine', sender: myUserId, key: '👍' }];
    await expect(
      toggleReaction(core, '!room', '$target', '👍', undefined, reactions(events), myUserId, notify)
    ).resolves.toBeUndefined();
    expect(redact).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as Error).message).toBe('redact failed');
  });

  it('catches reaction rejection -> notifySendError, no unhandled rejection', async () => {
    const { core, reaction } = makeCore({
      reaction: () => Promise.reject(new Error('reaction failed')),
    });
    const notify = vi.fn();
    await expect(
      toggleReaction(core, '!room', '$target', '👍', undefined, [], myUserId, notify)
    ).resolves.toBeUndefined();
    expect(reaction).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as Error).message).toBe('reaction failed');
  });

  it('notifies on !result.ok for reaction', async () => {
    const { core } = makeCore({ reaction: () => Promise.resolve({ ok: false, error: 'x' }) });
    const notify = vi.fn();
    await toggleReaction(core, '!room', '$target', '👍', undefined, [], myUserId, notify);
    expect(notify).toHaveBeenCalledWith('x');
  });
});
