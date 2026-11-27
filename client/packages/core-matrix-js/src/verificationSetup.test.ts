import { HttpApiEvent, MatrixError } from 'matrix-js-sdk';
import type { AuthDict } from 'matrix-js-sdk/lib/interactive-auth';
import { describe, expect, it, vi } from 'vitest';
import {
  CoreError,
  type CoreResult,
  type UIAChallengeView,
  type UIAAuthDict,
  type VerificationSetupOperationView,
} from '@harrier/core';
import { createMatrixJsCore } from './core';
import {
  associateMatrixJsClientSecretStorage,
  createMemorySecretStorageKeyStore,
  createSecretStorageCryptoCallbackBinding,
  type SecretStorageKeyStore,
} from './secretStorageKeys';
import {
  createSyncDriver,
  TEST_PRIVATE_KEY_TEXT,
  TEST_RECOVERY_KEY,
  type SyncDriver,
} from './testing/driver';

const challenge: UIAChallengeView = {
  session: 'uia-session',
  completed: [],
  flows: [{ stages: ['m.login.password'] }],
};
const PASSPHRASE = 'setup-passphrase-secret-sentinel';
const PASSWORD = 'uia-password-secret-sentinel';

const unsafeMatrixError = (httpStatus: number, proxy = false): MatrixError => {
  const error = new MatrixError({ errcode: 'M_INVALID_PARAM', error: 'Unsafe data' }, httpStatus);
  const data: Record<string, unknown> = proxy
    ? new Proxy(
        {},
        {
          getPrototypeOf() {
            throw new Error('throwing proxy prototype');
          },
        }
      )
    : {};
  if (!proxy) {
    Object.defineProperty(data, 'explosive', {
      enumerable: true,
      get() {
        throw new Error('throwing data getter');
      },
    });
  }
  Object.defineProperty(error, 'data', { value: data, enumerable: true, configurable: true });
  return error;
};

const unwrap = <T>(result: CoreResult<T>): T => {
  expect(result.ok).toBe(true);
  if (!result.ok) throw result.error;
  return result.value;
};

const beginUIA = async (
  core: Awaited<ReturnType<typeof createMatrixJsCore>>,
  driver: SyncDriver
): Promise<VerificationSetupOperationView> => {
  driver.queueUIAChallenges([challenge]);
  const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
  if (operation.phase !== 'uia') throw new Error('Expected UIA operation');
  return operation;
};

const expectNotFound = (result: CoreResult<unknown>) => {
  expect(result).toMatchObject({ ok: false, error: { code: 'not-found' } });
};

describe('verification setup lifecycle cleanup', () => {
  it('stop cancels UIA without clearing keys or resetting backup', async () => {
    const store = createMemorySecretStorageKeyStore();
    const driver = createSyncDriver({ secretStorageKeys: store });
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client);
    try {
      const operation = await beginUIA(core, driver);
      await store.set('kept', new Uint8Array([1, 2, 3]));
      const resetCount = driver.operationLog.filter(
        (entry) => entry === 'crypto.backup.reset'
      ).length;

      await core.auth.stop();

      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expectNotFound(await core.crypto.cancelSetup(operation.id));
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(store.get('kept')).toEqual(new Uint8Array([1, 2, 3]));
      expect(driver.operationLog.filter((entry) => entry === 'crypto.backup.reset')).toHaveLength(
        resetCount
      );
    } finally {
      clearSpy.mockRestore();
      await core.auth.stop();
    }
  });

  it('logout cancels UIA and clears keys even when server logout fails', async () => {
    const driver = createSyncDriver();
    const store = createMemorySecretStorageKeyStore();
    const binding = createSecretStorageCryptoCallbackBinding(store);
    associateMatrixJsClientSecretStorage(driver.client, store, binding.revoke);
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client);
    driver.client.logout = async () => {
      throw new Error('server logout failed');
    };
    try {
      const operation = await beginUIA(core, driver);
      await store.set('session-key', new Uint8Array([4, 5, 6]));

      expect(await core.auth.logout()).toEqual({ ok: true, value: undefined });

      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expect(clearSpy).toHaveBeenCalledTimes(2);
      expect(store.get('session-key')).toBeUndefined();
      expect(core.auth.session.getSnapshot().value).toBeNull();
      binding.callbacks.cacheSecretStorageKey('late', {} as never, new Uint8Array([7]));
      expect(store.get('late')).toBeUndefined();
    } finally {
      clearSpy.mockRestore();
      await core.auth.stop();
    }
  });

  it('server logout synchronously cancels UIA, clears memory and seals SDK callbacks', async () => {
    const driver = createSyncDriver();
    const store = createMemorySecretStorageKeyStore();
    const binding = createSecretStorageCryptoCallbackBinding(store);
    associateMatrixJsClientSecretStorage(driver.client, store, binding.revoke);
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client);
    try {
      const operation = await beginUIA(core, driver);
      await store.set('session-key', new Uint8Array([8]));

      driver.client.emit(
        HttpApiEvent.SessionLoggedOut,
        new MatrixError({ errcode: 'M_UNKNOWN_TOKEN', error: 'Logged out' })
      );

      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expect(clearSpy).toHaveBeenCalledTimes(2);
      expect(store.get('session-key')).toBeUndefined();
      expect(core.auth.session.getSnapshot().value).toBeNull();
      binding.callbacks.cacheSecretStorageKey('late', {} as never, new Uint8Array([9]));
      expect(store.get('late')).toBeUndefined();
      expect(
        await binding.callbacks.getSecretStorageKey(
          { keys: { late: {} } as never },
          'm.cross_signing.master'
        )
      ).toBeNull();
    } finally {
      clearSpy.mockRestore();
      await core.auth.stop();
    }
  });

  it('clearCache cancels UIA without clearing the secret store', async () => {
    const store = createMemorySecretStorageKeyStore();
    const driver = createSyncDriver({ secretStorageKeys: store });
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client);
    try {
      const operation = await beginUIA(core, driver);
      await store.set('kept', new Uint8Array([10]));

      expect((await core.auth.clearCache()).ok).toBe(true);

      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(store.get('kept')).toEqual(new Uint8Array([10]));
    } finally {
      clearSpy.mockRestore();
      await core.auth.stop();
    }
  });

  it('cancel settles a deferred submit and ignores its late HTTP resolution', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    try {
      const operation = await beginUIA(core, driver);
      driver.queueUIAChallenges([challenge]);
      driver.deferNextUIARequest();
      const submit = core.crypto.submitSetupAuth(operation.id, {
        type: 'm.login.password',
        password: 'do-not-log',
      });
      await vi.waitFor(() => expect(driver.pendingUIARequests).toBe(1));

      expect(await core.crypto.cancelSetup(operation.id)).toEqual({ ok: true, value: undefined });
      expect(await submit).toMatchObject({
        ok: false,
        error: { code: 'cancelled', retryable: false },
      });
      driver.releaseDeferredUIARequest();
      await vi.waitFor(() => expect(driver.pendingUIARequests).toBe(0));
      await Promise.resolve();

      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expect(driver.operationLog).not.toContain('crypto.backup.reset');
      expect(driver.operationLog.join('\n')).not.toContain('do-not-log');
      expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
        phase: 'complete',
      });
    } finally {
      driver.releaseDeferredUIARequest();
      await core.auth.stop();
    }
  });

  it('cancel after reset starts returns no key and does not invent rollback', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    const crypto = driver.client.getCrypto();
    if (!crypto) throw new Error('Expected fake crypto');
    const originalReset = crypto.resetKeyBackup.bind(crypto);
    let releaseReset: (() => void) | undefined;
    const resetGate = new Promise<void>((resolve) => {
      releaseReset = resolve;
    });
    let markStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const resetSpy = vi.spyOn(crypto, 'resetKeyBackup').mockImplementation(async () => {
      markStarted?.();
      await resetGate;
      await originalReset();
    });
    try {
      const operation = await beginUIA(core, driver);
      const submit = core.crypto.submitSetupAuth(operation.id, {
        type: 'm.login.password',
        password: 'do-not-log',
      });
      await started;

      expect(await core.crypto.cancelSetup(operation.id)).toEqual({ ok: true, value: undefined });
      expect(await submit).toMatchObject({
        ok: false,
        error: { code: 'cancelled', retryable: false },
      });
      releaseReset?.();
      await resetSpy.mock.results[0].value;
      await Promise.resolve();

      expect(driver.operationLog).not.toContain('devices.refresh');
      expect(driver.operationLog).not.toContain('crypto.rollback');
      expect(
        driver.operationLog.filter((entry) => entry === 'crypto.bootstrapCrossSigning')
      ).toHaveLength(1);
      expect(driver.operationLog.filter((entry) => entry === 'secretStorage.clear')).toHaveLength(
        0
      );
    } finally {
      releaseReset?.();
      resetSpy.mockRestore();
      await core.auth.stop();
    }
  });

  it('drops unsafe cyclic error data while preserving normalized setup metadata', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    const crypto = driver.client.getCrypto();
    if (!crypto) throw new Error('Expected fake crypto');
    const data: Record<string, unknown> = {};
    data.self = data;
    crypto.createRecoveryKeyFromPassphrase = async () => {
      throw new CoreError('invalid-request', 'Setup failed', false, 400, 'M_INVALID_PARAM', data);
    };
    try {
      const result = await core.crypto.setupVerification({
        mode: 'enable',
        passphrase: 'private-passphrase',
      });
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: 'invalid-request',
          message: 'Setup failed',
          httpStatus: 400,
          errcode: 'M_INVALID_PARAM',
          retryable: false,
        },
      });
      if (!result.ok) expect(result.error.data).toBeUndefined();
      expect(driver.operationLog).not.toContain('secretStorage.clear');
    } finally {
      await core.auth.stop();
    }
  });

  it('rejects cyclic UIA auth before the request and frees the setup slot', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    try {
      const operation = await beginUIA(core, driver);
      driver.failNextOperation('crypto.setup.auth', {
        httpStatus: 400,
        errcode: 'M_INVALID_PARAM',
        error: 'Forced UIA failure',
      });
      const auth: Record<string, unknown> = {
        type: 'm.login.password',
        password: PASSWORD,
      };
      auth.self = auth;

      const result = await core.crypto.submitSetupAuth(operation.id, auth as UIAAuthDict);

      expect(result).toMatchObject({
        ok: false,
        error: { code: 'invalid-request', retryable: false },
      });
      expect(result).not.toHaveProperty('value');
      expect(JSON.stringify(result)).not.toContain(PASSWORD);
      expect(driver.uiaRequestCount).toBe(1);
      driver.clearOperationFailures();
      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
        phase: 'complete',
      });
    } finally {
      driver.clearOperationFailures();
      await core.auth.stop();
    }
  }, 1_000);
  it('rejects throwing auth getters without stranding the setup slot', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    try {
      const operation = await beginUIA(core, driver);
      let reads = 0;
      const auth = {
        type: 'm.login.password',
        get password() {
          reads += 1;
          throw new Error('throwing auth getter');
        },
      };

      const result = await core.crypto.submitSetupAuth(operation.id, auth);

      expect(result).toMatchObject({
        ok: false,
        error: { code: 'invalid-request', retryable: false },
      });
      expect(reads).toBe(1);
      expect(driver.uiaRequestCount).toBe(1);
      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
        phase: 'complete',
      });
    } finally {
      await core.auth.stop();
    }
  });

  it('snapshots stateful auth once and redacts the value actually submitted', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    const crypto = driver.client.getCrypto();
    if (!crypto) throw new Error('Expected fake crypto');
    const originalBootstrap = crypto.bootstrapCrossSigning.bind(crypto);
    const snapshotValue = 'snapshot-password-secret';
    const capturedValue = 'captured-password-secret';
    const submittedValue = 'submitted-password-secret';
    const submittedValues: unknown[] = [];
    let reads = 0;
    crypto.bootstrapCrossSigning = async (options) => {
      const makeRequest = async (auth: AuthDict | null): Promise<void> => {
        if (auth === null) {
          throw new MatrixError({ flows: [{ stages: ['m.login.password'] }], completed: [] }, 401);
        }
        const submitted = (auth as { password?: unknown }).password;
        submittedValues.push(submitted);
        throw new MatrixError(
          {
            session: 'repeated-session',
            error: `Rejected ${String(submitted)}`,
            params: { 'm.login.password': { echo: submitted } },
          },
          401
        );
      };
      await options.authUploadDeviceSigningKeys?.(makeRequest);
    };
    const auth = {
      type: 'm.login.password',
      get password() {
        const value = [snapshotValue, capturedValue, submittedValue][reads];
        reads += 1;
        return value;
      },
    };
    try {
      const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
      if (operation.phase !== 'uia') throw new Error('Expected UIA');

      const repeated = unwrap(await core.crypto.submitSetupAuth(operation.id, auth));

      expect(reads).toBe(1);
      expect(submittedValues).toEqual([snapshotValue]);
      expect(repeated).toMatchObject({
        id: operation.id,
        phase: 'uia',
        challenge: {
          session: 'repeated-session',
          error: 'Rejected [REDACTED]',
          params: { 'm.login.password': { echo: '[REDACTED]' } },
        },
      });
      [snapshotValue, capturedValue, submittedValue].forEach((secret) => {
        expect(JSON.stringify(repeated)).not.toContain(secret);
      });
      crypto.bootstrapCrossSigning = originalBootstrap;
      expect((await core.crypto.cancelSetup(operation.id)).ok).toBe(true);
      expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
        phase: 'complete',
      });
    } finally {
      crypto.bootstrapCrossSigning = originalBootstrap;
      await core.auth.stop();
    }
  });

  it('allows undefined object session properties and keeps repeated UIA active', async () => {
    const driver = createSyncDriver();
    const clearSpy = vi.spyOn(driver.secretStorageKeys, 'clear');
    const core = createMatrixJsCore(driver.client);
    const noSessionChallenge: UIAChallengeView = {
      flows: [{ stages: ['m.login.password'] }],
      completed: [],
    };
    const auth = {
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user: '@tester:example.org' },
      password: PASSWORD,
      session: undefined,
    };
    try {
      driver.queueUIAChallenges([noSessionChallenge, noSessionChallenge]);
      const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
      if (operation.phase !== 'uia') throw new Error('Expected UIA');

      const repeated = unwrap(await core.crypto.submitSetupAuth(operation.id, auth));

      expect(repeated).toMatchObject({ id: operation.id, phase: 'uia' });
      expect(driver.uiaRequests[1].auth).toStrictEqual(auth);
      expect(unwrap(await core.crypto.submitSetupAuth(operation.id, auth))).toMatchObject({
        id: operation.id,
        phase: 'complete',
      });
      const start = driver.operationLog.indexOf('crypto.createRecoveryKey');
      const log = driver.operationLog.slice(start);
      expect(log.filter((entry) => entry === 'crypto.createRecoveryKey')).toHaveLength(1);
      expect(log.filter((entry) => entry === 'crypto.bootstrapSecretStorage')).toHaveLength(1);
      expect(log.filter((entry) => entry === 'crypto.bootstrapCrossSigning')).toHaveLength(1);
      expect(clearSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearSpy.mockRestore();
      await core.auth.stop();
    }
  });

  it('settles setup when a real MatrixError has throwing data', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    const crypto = driver.client.getCrypto();
    if (!crypto) throw new Error('Expected fake crypto');
    const originalCreate = crypto.createRecoveryKeyFromPassphrase.bind(crypto);
    crypto.createRecoveryKeyFromPassphrase = async () => {
      throw unsafeMatrixError(400);
    };
    try {
      const result = await core.crypto.setupVerification({ mode: 'enable' });
      expect(result.ok).toBe(false);
      expect(result).not.toHaveProperty('value');
      if (!result.ok) {
        expect(result.error.code).toBe('unknown');
        expect(result.error.data).toBeUndefined();
        expect(result.error).not.toHaveProperty('cause');
      }
      crypto.createRecoveryKeyFromPassphrase = originalCreate;
      expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
        phase: 'complete',
      });
    } finally {
      crypto.createRecoveryKeyFromPassphrase = originalCreate;
      await core.auth.stop();
    }
  }, 1_000);
  it('settles UIA submit when a real MatrixError has throwing challenge data', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    const crypto = driver.client.getCrypto();
    if (!crypto) throw new Error('Expected fake crypto');
    const originalBootstrap = crypto.bootstrapCrossSigning.bind(crypto);
    crypto.bootstrapCrossSigning = async (options) => {
      const makeRequest = async (auth: AuthDict | null): Promise<void> => {
        if (auth === null) throw new MatrixError(challenge, 401);
        throw unsafeMatrixError(401, true);
      };
      await options.authUploadDeviceSigningKeys?.(makeRequest);
    };
    try {
      const operation = unwrap(await core.crypto.setupVerification({ mode: 'enable' }));
      if (operation.phase !== 'uia') throw new Error('Expected UIA');
      const result = await core.crypto.submitSetupAuth(operation.id, {
        type: 'm.login.password',
        password: PASSWORD,
      });
      expect(result.ok).toBe(false);
      expect(result).not.toHaveProperty('value');
      if (!result.ok) {
        expect(['unknown', 'unauthorized']).toContain(result.error.code);
        expect(result.error.data).toBeUndefined();
      }
      crypto.bootstrapCrossSigning = originalBootstrap;
      expectNotFound(await core.crypto.submitSetupAuth(operation.id, {}));
      expect(unwrap(await core.crypto.setupVerification({ mode: 'enable' }))).toMatchObject({
        phase: 'complete',
      });
    } finally {
      crypto.bootstrapCrossSigning = originalBootstrap;
      await core.auth.stop();
    }
  }, 1_000);
  it('redacts submitted secrets from repeated UIA challenge views', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    const repeatedSession = 'repeated session+/=&?';
    const leakedChallenge: UIAChallengeView = {
      session: repeatedSession,
      error: `Rejected ${PASSWORD} ${PASSPHRASE} ${TEST_RECOVERY_KEY} ${TEST_PRIVATE_KEY_TEXT}`,
      params: {
        'm.login.password': {
          echo: PASSWORD,
          nested: [{ passphrase: PASSPHRASE, recovery: TEST_RECOVERY_KEY }],
          private: TEST_PRIVATE_KEY_TEXT,
        },
      },
    };
    try {
      driver.queueUIAChallenges([challenge, leakedChallenge]);
      const operation = unwrap(
        await core.crypto.setupVerification({ mode: 'enable', passphrase: PASSPHRASE })
      );
      if (operation.phase !== 'uia') throw new Error('Expected UIA');
      const repeated = unwrap(
        await core.crypto.submitSetupAuth(operation.id, {
          type: 'm.login.password',
          password: PASSWORD,
          session: 'uia-session',
        })
      );
      expect(repeated.phase).toBe('uia');
      if (repeated.phase === 'uia') expect(repeated.challenge.session).toBe(repeatedSession);
      const serialized = JSON.stringify(repeated);
      [PASSWORD, PASSPHRASE, TEST_RECOVERY_KEY, TEST_PRIVATE_KEY_TEXT].forEach((secret) => {
        expect(serialized).not.toContain(secret);
      });
      expect(
        unwrap(await core.crypto.submitSetupAuth(operation.id, { session: repeatedSession }))
      ).toMatchObject({
        phase: 'complete',
      });
    } finally {
      await core.auth.stop();
    }
  });

  const privateKeyBytes = Buffer.from(TEST_PRIVATE_KEY_TEXT, 'binary');
  const standardBase64 = privateKeyBytes.toString('base64');
  const privateKeyRepresentations = [
    ['raw binary', TEST_PRIVATE_KEY_TEXT],
    ['standard base64', standardBase64],
    ['unpadded base64', standardBase64.replace(/=+$/, '')],
    ['base64url', standardBase64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')],
    ['padded base64url', standardBase64.replace(/\+/g, '-').replace(/\//g, '_')],
    ['hex', privateKeyBytes.toString('hex')],
    ['uppercase hex', privateKeyBytes.toString('hex').toUpperCase()],
    ['URL-escaped base64', encodeURIComponent(standardBase64)],
  ] as const;

  it.each(privateKeyRepresentations)(
    'redacts the raw private key %s representation from messages and nested data',
    async (_name, representation) => {
      const driver = createSyncDriver();
      const core = createMatrixJsCore(driver.client);
      try {
        driver.failNextOperation('crypto.bootstrapCrossSigning', {
          httpStatus: 400,
          errcode: 'M_INVALID_PARAM',
          error: `Failed ${representation}`,
          data: { nested: [{ echo: representation }] },
        });
        const result = await core.crypto.setupVerification({ mode: 'enable' });
        expect(result.ok).toBe(false);
        const serialized = JSON.stringify(result);
        expect(serialized).not.toContain(representation);
        if (!result.ok) {
          expect(result.error.data).toMatchObject({
            nested: [{ echo: '[REDACTED]' }],
            error: 'Failed [REDACTED]',
          });
        }
      } finally {
        await core.auth.stop();
      }
    }
  );

  it.each([undefined, '', '  spaced passphrase  '])(
    'forwards the recovery passphrase unchanged: %j',
    async (passphrase) => {
      const driver = createSyncDriver();
      const core = createMatrixJsCore(driver.client);
      try {
        expect((await core.crypto.setupVerification({ mode: 'enable', passphrase })).ok).toBe(true);
        expect(driver.recoveryKeyInputs).toEqual([passphrase]);
      } finally {
        await core.auth.stop();
      }
    }
  );

  it('caches the fake generated key through the same adapter-owned store callback', async () => {
    const store = createMemorySecretStorageKeyStore();
    const driver = createSyncDriver({ secretStorageKeys: store });
    const core = createMatrixJsCore(driver.client);
    try {
      expect((await core.crypto.setupVerification({ mode: 'enable' })).ok).toBe(true);
      expect(store.get('generated-key-1')).toEqual(
        Uint8Array.from(TEST_PRIVATE_KEY_TEXT, (character) => character.charCodeAt(0))
      );
      expect(driver.operationLog.join('\n')).not.toContain(TEST_PRIVATE_KEY_TEXT);
    } finally {
      await core.auth.stop();
    }
  });

  it('a post-clear failure leaves partial setup without a second bootstrap or rollback', async () => {
    const store: SecretStorageKeyStore = createMemorySecretStorageKeyStore();
    const driver = createSyncDriver({ secretStorageKeys: store });
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client);
    try {
      driver.failNextOperation('crypto.backup.reset', {
        httpStatus: 500,
        error: 'Reset failed',
      });
      const result = await core.crypto.setupVerification({ mode: 'reset' });
      expect(result).toMatchObject({ ok: false, error: { code: 'unknown', httpStatus: 500 } });
      expect(result).not.toHaveProperty('value');
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(
        driver.operationLog.filter((entry) => entry === 'crypto.bootstrapSecretStorage')
      ).toHaveLength(1);
      expect(
        driver.operationLog.filter((entry) => entry === 'crypto.bootstrapCrossSigning')
      ).toHaveLength(1);
      expect(driver.operationLog).not.toContain('crypto.rollback');
      expect(driver.operationLog).not.toContain('devices.refresh');
    } finally {
      clearSpy.mockRestore();
      await core.auth.stop();
    }
  });
});
