import type { HarrierCore } from '@harrier/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from 'matrix-js-sdk';
import { createMatrixJsCoreFromSession, type MatrixJsSession } from './session';
import { createMatrixJsCore } from './core';
import { createMemorySecretStorageKeyStore } from './secretStorageKeys';

const sdkState = vi.hoisted(() => ({
  events: [] as string[],
  throwAt: null as string | null,
}));

vi.mock('matrix-js-sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('matrix-js-sdk')>();
  const { MemoryStore } = await import('matrix-js-sdk/lib/store/memory');

  class FakeIndexedDBStore extends MemoryStore {
    // eslint-disable-next-line class-methods-use-this
    startup = async () => {
      sdkState.events.push('store.startup');
      if (sdkState.throwAt === 'store.startup') throw new Error('startup failed');
    };
  }

  return {
    ...actual,
    IndexedDBStore: FakeIndexedDBStore,
    IndexedDBCryptoStore: vi.fn(),
    createClient: vi.fn((options: Parameters<typeof actual.createClient>[0]) => {
      sdkState.events.push('sdk.createClient');
      if (sdkState.throwAt === 'sdk.createClient') throw new Error('createClient failed');
      const client = actual.createClient(options);
      client.initRustCrypto = async () => {
        sdkState.events.push('crypto.initRustCrypto');
        if (sdkState.throwAt === 'crypto.initRustCrypto') throw new Error('crypto failed');
      };
      const originalSetMaxListeners = client.setMaxListeners.bind(client);
      client.setMaxListeners = (n: number) => {
        sdkState.events.push('client.setMaxListeners');
        if (sdkState.throwAt === 'client.setMaxListeners') throw new Error('listeners failed');
        return originalSetMaxListeners(n);
      };
      const originalStop = client.stopClient.bind(client);
      client.stopClient = () => {
        sdkState.events.push('client.stopClient');
        return originalStop();
      };
      const originalRemoveAll = client.removeAllListeners.bind(client);
      client.removeAllListeners = () => {
        sdkState.events.push('client.removeAllListeners');
        return originalRemoveAll();
      };
      return client;
    }),
  };
});

const sentinelCore = { kind: 'sentinel-core' } as unknown as HarrierCore;

vi.mock('./core', () => ({
  createMatrixJsCore: vi.fn(() => {
    sdkState.events.push('core.createMatrixJsCore');
    if (sdkState.throwAt === 'core.createMatrixJsCore') throw new Error('core failed');
    return sentinelCore;
  }),
}));

const SESSION: MatrixJsSession = {
  baseUrl: 'https://matrix.example.org',
  accessToken: 'test-token',
  userId: '@tester:example.org',
  deviceId: 'DEVICE1',
};

describe('createMatrixJsCoreFromSession', () => {
  beforeEach(() => {
    sdkState.events.length = 0;
    sdkState.throwAt = null;
    vi.mocked(createClient).mockClear();
    vi.mocked(createMatrixJsCore).mockClear();
  });

  it('returns only HarrierCore and performs startup/crypto/listener initialization', async () => {
    const core = await createMatrixJsCoreFromSession(SESSION, {
      secretStorageKeys: createMemorySecretStorageKeyStore(),
    });

    expect(core).toBe(sentinelCore);
    expect('client' in (core as object)).toBe(false);
    expect(sdkState.events).toEqual([
      'sdk.createClient',
      'store.startup',
      'crypto.initRustCrypto',
      'client.setMaxListeners',
      'core.createMatrixJsCore',
    ]);
    expect(vi.mocked(createMatrixJsCore)).toHaveBeenCalledTimes(1);
    const [clientArg, optionsArg] = vi.mocked(createMatrixJsCore).mock.calls[0]!;
    expect(clientArg).toBe(vi.mocked(createClient).mock.results[0]?.value);
    expect(optionsArg).toEqual({ secretStorageKeys: expect.any(Object) });
  });

  it('stops a half-initialized client on startup failure', async () => {
    sdkState.throwAt = 'store.startup';

    await expect(
      createMatrixJsCoreFromSession(SESSION, {
        secretStorageKeys: createMemorySecretStorageKeyStore(),
      })
    ).rejects.toThrow('startup failed');
    expect(sdkState.events).toContain('client.stopClient');
    expect(vi.mocked(createMatrixJsCore)).not.toHaveBeenCalled();
  });

  it('stops and removes listeners when core construction fails', async () => {
    sdkState.throwAt = 'core.createMatrixJsCore';

    await expect(
      createMatrixJsCoreFromSession(SESSION, {
        secretStorageKeys: createMemorySecretStorageKeyStore(),
      })
    ).rejects.toThrow('core failed');
    expect(sdkState.events).toContain('client.stopClient');
    expect(sdkState.events).toContain('client.removeAllListeners');
  });
});
