import type { CoreResult } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import type { TauriCore } from './core';
import { createTauriCore } from './core';
import { createMockTransport } from './testing/mockTransport';

const roomId = '!room:example.org';
const eventId = '$event:example.org';

const profileCalls: Array<readonly [string, (core: TauriCore) => Promise<CoreResult<unknown>>]> = [
  ['send.sendMessage', (core) => core.send.sendMessage(roomId, { body: 'hello' })],
  ['send.edit', (core) => core.send.edit(roomId, eventId, { body: 'edited' })],
  ['send.reaction', (core) => core.send.reaction(roomId, eventId, '👍')],
  ['timeline.markRead', (core) => core.timeline.markRead(roomId, eventId)],
  ['timeline.focusEvent', (core) => core.timeline.focusEvent(roomId, eventId)],
  ['presence.setTyping', (core) => core.presence.setTyping(roomId, true)],
  ['presence.setOwnPresence', (core) => core.presence.setOwnPresence({ status: 'online' })],
  ['rooms.join', (core) => core.rooms.join(roomId)],
  ['rooms.leave', (core) => core.rooms.leave(roomId)],
  ['rooms.searchMessages', (core) => core.rooms.searchMessages({ term: 'hello' })],
  ['media.resolve', (core) => core.media.resolve({ mxcUrl: 'mxc://example.org/file' })],
  ['notifications.list', (core) => core.notifications.list()],
  ['notifications.setPusher', (core) => core.notifications.setPusher({})],
  ['crypto.refreshDevices', (core) => core.crypto.refreshDevices()],
  ['presence.getOwnPresence', (core) => core.presence.getOwnPresence()],
  ['auth.clearCache', (core) => core.auth.clearCache()],
];

describe('read-only profile', () => {
  it.each(profileCalls)('%s returns unsupported without IPC', async (_name, call) => {
    const transport = createMockTransport();
    const core = createTauriCore(transport);

    const result = await call(core);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error(`expected unsupported for ${_name}`);
    expect(result.error.code).toBe('unsupported');
    expect(transport.invocations).toHaveLength(0);
  });

  it('uploads.start returns unsupported without IPC', () => {
    const transport = createMockTransport();
    const core = createTauriCore(transport);

    const result = core.uploads.start({ filename: 'file.txt', data: new ArrayBuffer(0) });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected unsupported');
    expect(result.error.code).toBe('unsupported');
    expect(transport.invocations).toHaveLength(0);
  });

  it('keeps unsupported reads free of IPC traffic', () => {
    const transport = createMockTransport();
    const core = createTauriCore(transport);

    expect(core.rooms.viaServers(roomId)).toEqual([]);
    expect(transport.invocations).toHaveLength(0);
  });
});
