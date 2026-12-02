export { createMatrixJsCore, type MatrixJsCoreOptions } from './core';
export { createAuthOperations } from './auth';
export { getMatrixClient, registerMatrixClient } from './legacy';
export { createMatrixJsClient } from './session';
export type { MatrixJsClientOptions, MatrixJsSession } from './session';
export type { SecretStorageKeyStore } from './secretStorageKeys';
