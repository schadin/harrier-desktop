import { HttpApiEvent, MatrixError } from 'matrix-js-sdk';
import { describe, expect, it, vi } from 'vitest';
import {
  CoreError,
  type CoreResult,
  type UIAChallengeView,
  type VerificationSetupOperationView,
} from '@harrier/core';
import { createMatrixJsCore } from './core';
import {
  associateMatrixJsClientSecretStorage,
  createMemorySecretStorageKeyStore,
  createSecretStorageCryptoCallbackBinding,
  type SecretStorageKeyStore,
} from './secretStorageKeys';
import { createSyncDriver, type SyncDriver } from './testing/driver';

const challenge: UIAChallengeView = {
  session: 'uia-session',
  completed: [],
  flows: [{ stages: ['m.login.password'] }],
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
    const driver = createSyncDriver();
    const store = createMemorySecretStorageKeyStore();
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client, { secretStorageKeys: store });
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
    const driver = createSyncDriver();
    const store = createMemorySecretStorageKeyStore();
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client, { secretStorageKeys: store });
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

  it('a post-clear failure leaves partial setup without a second bootstrap or rollback', async () => {
    const driver = createSyncDriver();
    const store: SecretStorageKeyStore = createMemorySecretStorageKeyStore();
    const clearSpy = vi.spyOn(store, 'clear');
    const core = createMatrixJsCore(driver.client, { secretStorageKeys: store });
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
