import { expect } from 'vitest';
import type { CoreResult, UIAChallengeView } from '@harrier/core';
import { contractTest } from '../suite';

const RECOVERY_KEY = 'recovery-key-secret-sentinel';
const PRIVATE_KEY_TEXT = 'raw-private-key-secret-sentinel';
const PASSPHRASE = 'setup-passphrase-secret-sentinel';
const PASSWORD = 'uia-password-secret-sentinel';

const passwordChallenge = (session = 'uia-session'): UIAChallengeView => ({
  session,
  completed: [],
  flows: [{ stages: ['m.login.password'] }],
  params: { 'm.login.password': { type: 'm.id.user' } },
});

const unwrap = <T>(result: CoreResult<T>): T => {
  expect(result.ok).toBe(true);
  if (!result.ok) throw result.error;
  return result.value;
};

const expectNotFound = (result: CoreResult<unknown>) => {
  expect(result).toMatchObject({
    ok: false,
    error: { code: 'not-found', retryable: false },
  });
};

export const verificationSetupCases = [
  ...(['enable', 'reset'] as const).map((mode) =>
    contractTest(
      `verification setup ${mode} completes in SDK order without UIA`,
      async (harness) => {
        const core = await harness.create();
        try {
          const start = harness.operationLog().length;
          const operation = unwrap(await core.crypto.setupVerification({ mode }));
          expect(operation).toEqual({
            id: expect.any(String),
            phase: 'complete',
            recoveryKey: RECOVERY_KEY,
          });
          expect(harness.operationLog().slice(start)).toEqual([
            'crypto.createRecoveryKey',
            'secretStorage.clear',
            'crypto.bootstrapSecretStorage',
            'crypto.bootstrapCrossSigning',
            'crypto.uia.request',
            'crypto.backup.reset',
            'devices.refresh',
            'crypto.backup.getActiveSessionBackupVersion',
            'crypto.backup.getKeyBackupInfo',
            'crypto.backup.isKeyBackupTrusted',
          ]);
          expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
          expectNotFound(await core.crypto.cancelSetup(operation.id));
        } finally {
          await harness.dispose(core);
        }
      }
    )
  ),

  contractTest(
    'initial UIA returns a readonly challenge without resetting backup',
    async (harness) => {
      const core = await harness.create();
      const challenge: UIAChallengeView = {
        ...passwordChallenge('uia session+/=&?'),
        completed: ['m.login.dummy'],
        flows: [{ stages: ['m.login.dummy', 'm.login.password'] }],
        params: {
          'm.login.password': {
            type: 'm.id.user',
            nested: { label: 'Account password' },
          },
        },
        errcode: 'M_UNAUTHORIZED',
        error: 'Authentication required',
      };
      try {
        const start = harness.operationLog().length;
        harness.queueUIAChallenges([challenge]);
        const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
        expect(operation).toEqual({ id: expect.any(String), phase: 'uia', challenge });
        expect(operation).not.toHaveProperty('recoveryKey');
        if (operation.phase === 'uia') {
          expect(operation.challenge).not.toBe(challenge);
          expect(operation.challenge.flows).not.toBe(challenge.flows);
          expect(operation.challenge.completed).not.toBe(challenge.completed);
          expect(operation.challenge.params).not.toBe(challenge.params);
        }
        expect(harness.operationLog().slice(start)).not.toContain('crypto.backup.reset');
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'password authentication retries the saved request through repeated challenges',
    async (harness) => {
      const core = await harness.create();
      try {
        const start = harness.operationLog().length;
        harness.queueUIAChallenges([passwordChallenge('first'), passwordChallenge('second')]);
        const initial = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
        expect(initial.phase).toBe('uia');
        if (initial.phase !== 'uia') throw new Error('Expected UIA');

        const repeated = unwrap(
          await core.crypto.submitSetupAuth(initial.id, {
            type: 'm.login.password',
            identifier: { type: 'm.id.user', user: '@tester:example.org' },
            password: PASSWORD,
            session: 'first',
          })
        );
        expect(repeated).toEqual({
          id: initial.id,
          phase: 'uia',
          challenge: passwordChallenge('second'),
        });

        const complete = unwrap(
          await core.crypto.submitSetupAuth(initial.id, {
            type: 'm.login.password',
            identifier: { type: 'm.id.user', user: '@tester:example.org' },
            password: PASSWORD,
            session: 'second',
          })
        );
        expect(complete).toEqual({
          id: initial.id,
          phase: 'complete',
          recoveryKey: RECOVERY_KEY,
        });
        const log = harness.operationLog().slice(start);
        expect(log.filter((entry) => entry === 'crypto.createRecoveryKey')).toHaveLength(1);
        expect(log.filter((entry) => entry === 'secretStorage.clear')).toHaveLength(1);
        expect(log.filter((entry) => entry === 'crypto.bootstrapSecretStorage')).toHaveLength(1);
        expect(log.filter((entry) => entry === 'crypto.bootstrapCrossSigning')).toHaveLength(1);
        expect(log.filter((entry) => entry === 'crypto.uia.request')).toHaveLength(3);
        expect(log.filter((entry) => entry === 'crypto.backup.reset')).toHaveLength(1);
        const requests = harness.uiaRequests();
        expect(requests).toHaveLength(3);
        expect(requests[0].auth).toBeNull();
        expect(requests[1].auth).toEqual({
          type: 'm.login.password',
          identifier: { type: 'm.id.user', user: '@tester:example.org' },
          password: PASSWORD,
          session: 'first',
        });
        expect(requests[2].auth).toEqual({
          type: 'm.login.password',
          identifier: { type: 'm.id.user', user: '@tester:example.org' },
          password: PASSWORD,
          session: 'second',
        });
        expect(requests[0].request).toBe(requests[1].request);
        expect(requests[1].request).toBe(requests[2].request);
        expect(log.join('\n')).not.toContain(PASSWORD);
        expect(log.join('\n')).not.toContain(RECOVERY_KEY);
        expect(log.join('\n')).not.toContain(PRIVATE_KEY_TEXT);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'SSO submits the unchanged fallback session and completes setup',
    async (harness) => {
      const core = await harness.create();
      const session = 'uia session+/=&?';
      try {
        harness.queueUIAChallenges([
          { session, flows: [{ stages: ['m.login.sso'] }], completed: [] },
        ]);
        const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
        expect(operation.phase).toBe('uia');
        if (operation.phase !== 'uia') throw new Error('Expected UIA');
        const fallback = core.auth.fallbackAuthUrl('m.login.sso', session);
        expect(fallback).not.toBeNull();
        const url = new URL(fallback!);
        expect(url.pathname).toContain('/auth/m.login.sso/fallback');
        expect(url.searchParams.get('session')).toBe(session);

        expect(unwrap(await core.crypto.submitSetupAuth(operation.id, { session }))).toMatchObject({
          id: operation.id,
          phase: 'complete',
          recoveryKey: RECOVERY_KEY,
        });
        expect(harness.uiaRequests().map((request) => request.auth)).toEqual([null, { session }]);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'unknown, stale and concurrent setup operations have stable errors',
    async (harness) => {
      const core = await harness.create();
      try {
        expectNotFound(await core.crypto.submitSetupAuth('unknown', {}));
        expectNotFound(await core.crypto.cancelSetup('unknown'));

        const first = core.crypto.setupVerification({ mode: 'enable' });
        const conflict = await core.crypto.setupVerification({ mode: 'reset' });
        expect(conflict).toMatchObject({
          ok: false,
          error: { code: 'conflict', retryable: false },
        });
        const completed = unwrap(await first);
        expectNotFound(await core.crypto.cancelSetup(completed.id));

        harness.queueUIAChallenges([passwordChallenge()]);
        const pending = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
        expect(pending.phase).toBe('uia');
        expect(await core.crypto.setupVerification({ mode: 'enable' })).toMatchObject({
          ok: false,
          error: { code: 'conflict', retryable: false },
        });
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'cancel settles UIA without another clear or backup reset and frees the slot',
    async (harness) => {
      const core = await harness.create();
      try {
        const start = harness.operationLog().length;
        harness.queueUIAChallenges([passwordChallenge()]);
        const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
        if (operation.phase !== 'uia') throw new Error('Expected UIA');

        expect(await core.crypto.cancelSetup(operation.id)).toEqual({ ok: true, value: undefined });
        expectNotFound(await core.crypto.cancelSetup(operation.id));
        expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
        expect(harness.operationLog().slice(start)).not.toContain('crypto.backup.reset');
        expect(
          harness
            .operationLog()
            .slice(start)
            .filter((entry) => entry === 'secretStorage.clear')
        ).toHaveLength(1);

        expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
          phase: 'complete',
          recoveryKey: RECOVERY_KEY,
        });
        expect(
          harness
            .operationLog()
            .slice(start)
            .filter((entry) => entry === 'secretStorage.clear')
        ).toHaveLength(2);
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  ...(
    [
      'crypto.createRecoveryKey',
      'secretStorage.clear',
      'crypto.bootstrapSecretStorage',
      'crypto.bootstrapCrossSigning',
      'crypto.backup.reset',
      'devices.refresh',
      'crypto.backup.refreshStatus',
    ] as const
  ).map((operation) =>
    contractTest(
      `verification setup normalizes ${operation} failure without rollback`,
      async (harness) => {
        const core = await harness.create();
        try {
          const start = harness.operationLog().length;
          harness.failNextOperation(operation, {
            operation,
            httpStatus: 400,
            errcode: 'M_INVALID_PARAM',
            error: 'Setup stage failed',
            data: { stage: operation },
          });
          const result = await core.crypto.setupVerification({ mode: 'enable' });
          expect(result).toMatchObject({
            ok: false,
            error: {
              code: 'invalid-request',
              httpStatus: 400,
              errcode: 'M_INVALID_PARAM',
              retryable: false,
            },
          });
          expect(result).not.toHaveProperty('value');
          if (!result.ok) expect(JSON.stringify(result.error)).not.toContain(RECOVERY_KEY);
          const log = harness.operationLog().slice(start);
          expect(log.filter((entry) => entry === 'secretStorage.clear')).toHaveLength(
            operation === 'crypto.createRecoveryKey' ? 0 : 1
          );
          expect(log.filter((entry) => entry === 'crypto.bootstrapSecretStorage')).toHaveLength(
            ['crypto.createRecoveryKey', 'secretStorage.clear'].includes(operation) ? 0 : 1
          );
          expect(log).not.toContain('crypto.rollback');
          expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
            phase: 'complete',
          });
        } finally {
          await harness.dispose(core);
        }
      }
    )
  ),

  contractTest('missing encoded recovery key fails before clearing storage', async (harness) => {
    const core = await harness.create();
    try {
      const start = harness.operationLog().length;
      harness.omitNextRecoveryKeyEncoding();
      const result = await core.crypto.setupVerification({ mode: 'enable' });
      expect(result.ok).toBe(false);
      expect(result).not.toHaveProperty('value');
      expect(harness.operationLog().slice(start)).toEqual(['crypto.createRecoveryKey']);
      expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
        phase: 'complete',
      });
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest(
    'UIA authentication failure is normalized and frees the setup slot',
    async (harness) => {
      const core = await harness.create();
      try {
        harness.queueUIAChallenges([passwordChallenge()]);
        const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
        if (operation.phase !== 'uia') throw new Error('Expected UIA');
        harness.failNextOperation('crypto.setup.auth', {
          operation: 'crypto.setup.auth',
          httpStatus: 403,
          errcode: 'M_FORBIDDEN',
          error: 'Invalid password',
        });
        const result = await core.crypto.submitSetupAuth(operation.id, {
          type: 'm.login.password',
          password: PASSWORD,
        });
        expect(result).toMatchObject({
          ok: false,
          error: { code: 'forbidden', httpStatus: 403, errcode: 'M_FORBIDDEN' },
        });
        expect(result).not.toHaveProperty('value');
        expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
        expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
          phase: 'complete',
        });
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest(
    'setup errors, snapshots and semantic logs redact all key material and credentials',
    async (harness) => {
      const core = await harness.create();
      try {
        harness.failNextOperation('crypto.bootstrapCrossSigning', {
          operation: 'crypto.bootstrapCrossSigning',
          httpStatus: 400,
          errcode: 'M_INVALID_PARAM',
          error: `Failed ${RECOVERY_KEY} ${PRIVATE_KEY_TEXT} ${PASSPHRASE}`,
          data: {
            recovery: RECOVERY_KEY,
            nested: [{ private: PRIVATE_KEY_TEXT, passphrase: PASSPHRASE }],
          },
        });
        const result = await core.crypto.setupVerification({
          mode: 'enable',
          passphrase: PASSPHRASE,
        });
        expect(result.ok).toBe(false);
        if (!result.ok) {
          const serialized = JSON.stringify(result.error);
          [RECOVERY_KEY, PRIVATE_KEY_TEXT, PASSPHRASE].forEach((secret) => {
            expect(serialized).not.toContain(secret);
          });
          expect(result.error.data).toEqual({
            recovery: '[REDACTED]',
            nested: [{ private: '[REDACTED]', passphrase: '[REDACTED]' }],
            errcode: 'M_INVALID_PARAM',
            error: 'Failed [REDACTED] [REDACTED] [REDACTED]',
          });
        }
        const snapshots = JSON.stringify([
          core.auth.session.getSnapshot(),
          core.crypto.backup.status.getSnapshot(),
          core.crypto.devices.getSnapshot(),
        ]);
        const log = harness.operationLog().join('\n');
        [RECOVERY_KEY, PRIVATE_KEY_TEXT, PASSPHRASE, PASSWORD].forEach((secret) => {
          expect(snapshots).not.toContain(secret);
          expect(log).not.toContain(secret);
        });
      } finally {
        await harness.dispose(core);
      }
    }
  ),

  contractTest('UIA password is redacted from authentication errors and logs', async (harness) => {
    const core = await harness.create();
    try {
      harness.queueUIAChallenges([passwordChallenge()]);
      const operation = unwrap(
        await core.crypto.setupVerification({ mode: 'reset', passphrase: PASSPHRASE })
      );
      if (operation.phase !== 'uia') throw new Error('Expected UIA');
      harness.failNextOperation('crypto.setup.auth', {
        operation: 'crypto.setup.auth',
        httpStatus: 400,
        errcode: 'M_INVALID_PARAM',
        error: `Rejected ${PASSWORD} ${RECOVERY_KEY} ${PRIVATE_KEY_TEXT} ${PASSPHRASE}`,
        data: { password: PASSWORD, recovery: RECOVERY_KEY },
      });
      const result = await core.crypto.submitSetupAuth(operation.id, {
        type: 'm.login.password',
        password: PASSWORD,
        session: 'uia-session',
      });
      expect(result.ok).toBe(false);
      const serialized = JSON.stringify(result);
      [PASSWORD, RECOVERY_KEY, PRIVATE_KEY_TEXT, PASSPHRASE].forEach((secret) => {
        expect(serialized).not.toContain(secret);
      });
      expect(harness.operationLog().join('\n')).not.toContain(PASSWORD);
      expect(harness.operationLog().join('\n')).not.toContain('uia-session');
    } finally {
      await harness.dispose(core);
    }
  }),

  contractTest('verification setup is unsupported without crypto', async (harness) => {
    const core = await harness.create({ crypto: false });
    try {
      const start = harness.operationLog().length;
      expect(await core.crypto.setupVerification({ mode: 'enable' })).toMatchObject({
        ok: false,
        error: { code: 'unsupported', retryable: false },
      });
      expect(harness.operationLog().slice(start)).toEqual([]);
    } finally {
      await harness.dispose(core);
    }
  }),
];
