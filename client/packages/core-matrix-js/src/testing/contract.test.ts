import {
  authCases,
  errorCases,
  notificationCases,
  notificationContractCases,
  presenceCases,
  receiptsTypingCases,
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
} from '@harrier/core-contract-tests';
import { createMatrixJsCore } from '../core';
import { createMemorySecretStorageKeyStore } from '../secretStorageKeys';
import { createSyncDriver, type SyncDriver } from './driver';

let driver: SyncDriver | undefined;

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
