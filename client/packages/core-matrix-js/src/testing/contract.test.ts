import {
  authCases,
  errorCases,
  notificationCases,
  notificationContractCases,
  parseProfileDocument,
  presenceCases,
  receiptsTypingCases,
  readOnlyProfileDocumentSources,
  runProfileDocument,
  uploadCases,
  cryptoCases,
  verificationCases,
  backupCases,
  mediaCases,
  callsCases,
  roomsCases,
  moderationCases,
  sendCases,
  runCoreContractSuite,
  timelineCases,
  timelineObservabilityCases,
  verificationSetupCases,
  type ContractSentEvent,
  type CoreContractHarness,
  type ProfileHarness,
  type ProfileTransportStub,
} from '@harrier/core-contract-tests';
import { afterEach, describe, it, vi } from 'vitest';
import { createAuthOperations } from '../auth';
import { createMatrixJsCore } from '../core';
import { createMemorySecretStorageKeyStore } from '../secretStorageKeys';
import { createSyncDriver, type SyncDriver } from './driver';

let driver: SyncDriver | undefined;

const installProfileTransport = (stubs: readonly ProfileTransportStub[]) => {
  const remaining = [...stubs];
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = input instanceof Request ? input.url : String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const index = remaining.findIndex(
        (stub) => stub.method.toUpperCase() === method && url.endsWith(stub.path)
      );
      if (index < 0) {
        return new Response(
          JSON.stringify({ errcode: 'M_NOT_FOUND', error: `Нет заглушки для ${method} ${url}` }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        );
      }
      const [stub] = remaining.splice(index, 1);
      return new Response(JSON.stringify(stub.body), {
        status: stub.status ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    }
  );
};

const matrixJsHarness: CoreContractHarness = {
  name: 'matrix-js',
  async create(options) {
    const store = createMemorySecretStorageKeyStore();
    const clear = store.clear.bind(store);
    store.clear = async () => {
      driver?.recordOperation('secretStorage.clear');
      await clear();
    };
    driver = createSyncDriver({ ...options, secretStorageKeys: store });
    return createMatrixJsCore(driver.client);
  },
  async applySyncFixture(fixture) {
    if (!driver) throw new Error('create() must run before applySyncFixture()');
    await driver.applyFixture(fixture);
  },
  failNextOperation(operation, failure) {
    if (!driver) throw new Error('create() must run before failNextOperation()');
    driver.failNextOperation(operation, failure);
  },
  queueUIAChallenges(challenges) {
    if (!driver) throw new Error('create() must run before queueUIAChallenges()');
    driver.queueUIAChallenges(challenges);
  },
  omitNextRecoveryKeyEncoding() {
    if (!driver) throw new Error('create() must run before omitNextRecoveryKeyEncoding()');
    driver.omitNextRecoveryKeyEncoding();
  },
  recoveryKeyInputs() {
    if (!driver) throw new Error('create() must run before recoveryKeyInputs()');
    return driver.recoveryKeyInputs;
  },
  uiaRequests() {
    if (!driver) throw new Error('create() must run before uiaRequests()');
    return driver.uiaRequests;
  },
  operationLog() {
    if (!driver) throw new Error('create() must run before operationLog()');
    return driver.operationLog;
  },
  setRoomSummaryResponse(roomIdOrAlias, response) {
    if (!driver) throw new Error('create() must run before setRoomSummaryResponse()');
    driver.setRoomSummaryResponse(roomIdOrAlias, response);
  },
  setThirdPartyProtocolsResponse(response) {
    if (!driver) throw new Error('create() must run before setThirdPartyProtocolsResponse()');
    driver.setThirdPartyProtocolsResponse(response);
  },
  getCalls() {
    if (!driver) throw new Error('create() must run before getCalls()');
    return driver.getCalls();
  },
  async emitRTCNotification(input) {
    if (!driver) throw new Error('create() must run before emitRTCNotification()');
    return driver.emitRTCNotification(input);
  },
  async resolveRTCNotificationDecryption(eventId, outcome) {
    if (!driver) throw new Error('create() must run before resolveRTCNotificationDecryption()');
    await driver.resolveRTCNotificationDecryption(eventId, outcome);
  },
  sentEvents() {
    if (!driver) throw new Error('create() must run before sentEvents()');
    return driver.sentEvents() as readonly ContractSentEvent[];
  },
  async dispose(core) {
    await core.auth.stop();
    driver = undefined;
  },
};

const matrixJsProfileHarness: ProfileHarness = {
  ...matrixJsHarness,
  authOperations: createAuthOperations(),
  installProfileTransport,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('core contract: matrix-js read-only profile', () => {
  readOnlyProfileDocumentSources.forEach((source) => {
    it(`runs ${source.path}`, async () => {
      await runProfileDocument(matrixJsProfileHarness, parseProfileDocument(source.value));
    });
  });
});

runCoreContractSuite(matrixJsHarness, [
  ...roomsCases,
  ...moderationCases,
  ...timelineCases,
  ...timelineObservabilityCases,
  ...sendCases,
  ...presenceCases,
  ...receiptsTypingCases,
  ...uploadCases,
  ...cryptoCases,
  ...verificationSetupCases,
  ...verificationCases,
  ...backupCases,
  ...mediaCases,
  ...callsCases,
  ...notificationCases,
  ...notificationContractCases,
  ...authCases,
  ...errorCases,
]);
