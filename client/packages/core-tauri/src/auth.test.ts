import { CoreError, type AuthOperations, type CoreResult } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { createTauriAuthOperations } from './auth';
import { createMockTransport } from './testing/mockTransport';

const baseUrl = 'https://matrix.example.org';

const discovery = { 'm.homeserver': { base_url: baseUrl } };

const loginResponse = {
  accessToken: 'access-token',
  deviceId: 'DEVICE',
  userId: '@alice:example.org',
};

const loginFlows = {
  flows: [{ type: 'm.login.password' }, { type: 'm.login.token' }],
};

describe('createTauriAuthOperations', () => {
  it('discovers a homeserver through core_discover', async () => {
    const transport = createMockTransport();
    transport.onInvoke('core_discover', () => discovery);

    const result = await createTauriAuthOperations(transport).discover('example.org');

    expect(result).toEqual({ ok: true, value: discovery });
    expect(transport.invocations).toEqual([
      { command: 'core_discover', args: { server: 'example.org' } },
    ]);
  });

  it('logs in with password through core_login', async () => {
    const transport = createMockTransport();
    transport.onInvoke('core_login', () => loginResponse);
    const request = {
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user: 'alice' },
      password: 'secret',
    };

    const result = await createTauriAuthOperations(transport).login(baseUrl, request);

    expect(result).toEqual({ ok: true, value: loginResponse });
    expect(transport.invocations).toEqual([{ command: 'core_login', args: { baseUrl, request } }]);
  });

  it('logs in with a token through core_login', async () => {
    const transport = createMockTransport();
    transport.onInvoke('core_login', () => loginResponse);
    const request = { type: 'm.login.token', token: 'login-token' };

    const result = await createTauriAuthOperations(transport).login(baseUrl, request);

    expect(result).toEqual({ ok: true, value: loginResponse });
    expect(transport.invocations[0]?.args).toEqual({ baseUrl, request });
  });

  it('reads login flows through core_login_flows', async () => {
    const transport = createMockTransport();
    transport.onInvoke('core_login_flows', () => loginFlows);

    const result = await createTauriAuthOperations(transport).loginFlows(baseUrl);

    expect(result).toEqual({ ok: true, value: loginFlows });
    expect(transport.invocations).toEqual([{ command: 'core_login_flows', args: { baseUrl } }]);
  });

  it.each([
    ['unauthorized', 401, 'M_UNKNOWN_TOKEN', false],
    ['rate-limited', 429, 'M_LIMIT_EXCEEDED', true],
  ] as const)(
    'turns a %s error DTO from core_login into CoreError',
    async (code, httpStatus, errcode, retryable) => {
      const transport = createMockTransport();
      transport.failInvoke('core_login', {
        code,
        message: 'Login rejected',
        retryable,
        httpStatus,
        errcode,
        retryAfterMs: retryable ? 1500 : undefined,
      });

      const result = await createTauriAuthOperations(transport).login(baseUrl, {
        type: 'm.login.password',
      });

      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('expected a failed login');
      expect(result.error).toBeInstanceOf(CoreError);
      expect(result.error.code).toBe(code);
      expect(result.error).toMatchObject({
        code,
        message: 'Login rejected',
        retryable,
        httpStatus,
        errcode,
      });
      if (retryable) expect(result.error.retryAfterMs).toBe(1500);
    }
  );

  const unsupportedCalls: Array<
    readonly [string, (auth: AuthOperations) => Promise<CoreResult<unknown>>]
  > = [
    ['register', (auth) => auth.register(baseUrl, { type: 'm.login.dummy' })],
    [
      'requestEmailToken',
      (auth) => auth.requestEmailToken(baseUrl, 'alice@example.org', 'client-secret', 1),
    ],
    [
      'requestRegisterEmailToken',
      (auth) => auth.requestRegisterEmailToken(baseUrl, 'alice@example.org', 'client-secret', 1),
    ],
    ['setPassword', (auth) => auth.setPassword(baseUrl, {}, 'secret', false)],
  ];

  it.each(unsupportedCalls)('%s returns unsupported without IPC', async (_name, call) => {
    const transport = createMockTransport();

    const result = await call(createTauriAuthOperations(transport));

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error(`expected unsupported for ${_name}`);
    expect(result.error.code).toBe('unsupported');
    expect(transport.invocations).toHaveLength(0);
  });

  it('returns no SSO or media URL outside the read-only profile', () => {
    const auth = createTauriAuthOperations(createMockTransport());

    expect(auth.ssoUrl(baseUrl, 'https://client.example.org')).toBeNull();
    expect(auth.mediaUrl(baseUrl, 'mxc://example.org/avatar')).toBeNull();
  });
});
