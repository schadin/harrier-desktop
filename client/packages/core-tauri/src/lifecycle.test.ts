import { CoreError } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { restoreTauriSession, type TauriSession } from './auth';
import { createTauriCore } from './core';
import { createMockTransport } from './testing/mockTransport';

const session: TauriSession = {
  baseUrl: 'https://matrix.example.org',
  accessToken: 'access-token',
  userId: '@alice:example.org',
  deviceId: 'DEVICE',
};

describe('session lifecycle', () => {
  it('sends start, retrySync, stop and logout through core commands', async () => {
    const transport = createMockTransport();
    transport.onInvoke('core_start', () => undefined);
    transport.onInvoke('core_retry_sync', () => undefined);
    transport.onInvoke('core_stop', () => undefined);
    transport.onInvoke('core_logout', () => undefined);
    const core = createTauriCore(transport);

    await expect(core.auth.start()).resolves.toEqual({ ok: true, value: undefined });
    await expect(core.auth.retrySync()).resolves.toEqual({ ok: true, value: undefined });
    await core.auth.stop();
    await expect(core.auth.logout()).resolves.toEqual({ ok: true, value: undefined });

    expect(transport.commandedCommands()).toEqual([
      'core_start',
      'core_retry_sync',
      'core_stop',
      'core_logout',
    ]);
  });

  it('restores a saved session through core_restore', async () => {
    const transport = createMockTransport();
    transport.onInvoke('core_restore', () => undefined);

    const result = await restoreTauriSession(transport, session);

    expect(result).toEqual({ ok: true, value: undefined });
    expect(transport.invocations).toEqual([{ command: 'core_restore', args: { session } }]);
  });

  it('maps a rejected restore into CoreError', async () => {
    const transport = createMockTransport();
    transport.failInvoke('core_restore', {
      code: 'unauthorized',
      message: 'Token expired',
      httpStatus: 401,
      errcode: 'M_UNKNOWN_TOKEN',
    });

    const result = await restoreTauriSession(transport, session);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a failed restore');
    expect(result.error).toBeInstanceOf(CoreError);
    expect(result.error).toMatchObject({
      code: 'unauthorized',
      message: 'Token expired',
      httpStatus: 401,
      errcode: 'M_UNKNOWN_TOKEN',
    });
  });
});
