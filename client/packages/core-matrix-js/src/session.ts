import type { HarrierCore } from '@harrier/core';
import {
  createClient,
  IndexedDBCryptoStore,
  IndexedDBStore,
  type MatrixClient,
} from 'matrix-js-sdk';
import { createMatrixJsCore } from './core';
import {
  associateMatrixJsClientSecretStorage,
  createSecretStorageCryptoCallbackBinding,
  createSecretStorageKeyStore,
  type LoadableSecretStorageKeyStore,
  type SecretStorageKeyStore,
} from './secretStorageKeys';

export type MatrixJsSession = {
  readonly baseUrl: string;
  readonly accessToken: string;
  readonly userId: string;
  readonly deviceId: string;
};

export type MatrixJsCoreOptions = {
  readonly secretStorageKeys?: SecretStorageKeyStore;
};

const stopHalfInitializedClient = (client: MatrixClient): void => {
  try {
    client.stopClient();
  } catch {
    // Preserve the original initialization error.
  }
  try {
    client.removeAllListeners();
  } catch {
    // Client is not exposed when initialization fails.
  }
};

/**
 * Internal adapter factory. New production consumers must use createMatrixJsCoreFromSession.
 */
export async function createMatrixJsClient(
  session: MatrixJsSession,
  options: MatrixJsCoreOptions = {}
): Promise<MatrixClient> {
  let secretStorageKeys: SecretStorageKeyStore;
  if (options.secretStorageKeys) {
    secretStorageKeys = options.secretStorageKeys;
  } else {
    const persistentStore: LoadableSecretStorageKeyStore = createSecretStorageKeyStore();
    await persistentStore.load();
    secretStorageKeys = persistentStore;
  }
  const callbackBinding = createSecretStorageCryptoCallbackBinding(secretStorageKeys);

  const indexedDBStore = new IndexedDBStore({
    indexedDB: globalThis.indexedDB,
    localStorage: globalThis.localStorage,
    dbName: 'web-sync-store',
  });
  const legacyCryptoStore = new IndexedDBCryptoStore(globalThis.indexedDB, 'crypto-store');

  let client: MatrixClient;
  try {
    client = createClient({
      baseUrl: session.baseUrl,
      accessToken: session.accessToken,
      userId: session.userId,
      store: indexedDBStore,
      cryptoStore: legacyCryptoStore,
      deviceId: session.deviceId,
      timelineSupport: true,
      cryptoCallbacks: callbackBinding.callbacks,
      verificationMethods: ['m.sas.v1'],
    });
  } catch (error) {
    callbackBinding.revoke();
    throw error;
  }

  associateMatrixJsClientSecretStorage(client, secretStorageKeys, callbackBinding.revoke);

  try {
    await indexedDBStore.startup();
    await client.initRustCrypto();
    client.setMaxListeners(50);
    return client;
  } catch (error) {
    stopHalfInitializedClient(client);
    throw error;
  }
}

export async function createMatrixJsCoreFromSession(
  session: MatrixJsSession,
  options: MatrixJsCoreOptions = {}
): Promise<HarrierCore> {
  const client = await createMatrixJsClient(session, options);
  try {
    return createMatrixJsCore(client, options);
  } catch (error) {
    stopHalfInitializedClient(client);
    throw error;
  }
}
