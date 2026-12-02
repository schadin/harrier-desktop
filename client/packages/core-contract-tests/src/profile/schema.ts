import type { CoreErrorCode } from '@harrier/core';
import type { SyncFixture } from '../harness';

export const PROFILE_DOCUMENT_VERSION = 1;

export const PROFILE_NAME_READ_ONLY = 'read-only';

export type ProfileName = typeof PROFILE_NAME_READ_ONLY;

export const PROFILE_NAMES: readonly ProfileName[] = [PROFILE_NAME_READ_ONLY];

export type ProfileOperationName = 'auth.discover' | 'auth.login' | 'auth.loginFlows';

export const PROFILE_OPERATION_NAMES: readonly ProfileOperationName[] = [
  'auth.discover',
  'auth.login',
  'auth.loginFlows',
];

export type ProfileSnapshotStore =
  | 'auth.session'
  | 'auth.sync'
  | 'auth.capabilities'
  | 'auth.authMetadata';

export const PROFILE_SNAPSHOT_STORES: readonly ProfileSnapshotStore[] = [
  'auth.session',
  'auth.sync',
  'auth.capabilities',
  'auth.authMetadata',
];

/**
 * Декларативная заглушка HTTP-ответа. Harness применяет её до операций.
 * Harness ищет ответ по паре method и path. Каждую заглушку harness использует один раз.
 */
export type ProfileTransportStub = {
  readonly method: string;
  readonly path: string;
  readonly status?: number;
  readonly body: unknown;
};

export type ProfileErrorExpectation = {
  readonly code: CoreErrorCode;
  readonly retryable?: boolean;
};

export type ProfileOperation = {
  readonly id: string;
  readonly op: ProfileOperationName;
  readonly args: readonly unknown[];
  readonly expect?: unknown;
  readonly expectError?: ProfileErrorExpectation;
};

export type ProfileSnapshotExpectation = {
  readonly id?: string;
  readonly store: ProfileSnapshotStore;
  readonly expect: unknown;
};

export type ProfileCoreOptions = {
  readonly crypto?: boolean;
};

export type ProfileDocument = {
  readonly version: typeof PROFILE_DOCUMENT_VERSION;
  readonly profile: ProfileName;
  readonly name: string;
  readonly description?: string;
  readonly core?: ProfileCoreOptions;
  readonly fixture?: SyncFixture;
  readonly transport?: readonly ProfileTransportStub[];
  readonly operations: readonly ProfileOperation[];
  readonly snapshots?: readonly ProfileSnapshotExpectation[];
};

export type ProfileValidationErrorCode =
  | 'unimplemented'
  | 'invalid-document'
  | 'unknown-version'
  | 'unknown-profile'
  | 'missing-field'
  | 'invalid-field'
  | 'unknown-operation'
  | 'unknown-snapshot-store'
  | 'duplicate-operation-id';

export class ProfileValidationError extends Error {
  readonly code: ProfileValidationErrorCode;

  readonly path: string;

  readonly detail?: string;

  constructor(code: ProfileValidationErrorCode, path: string, detail?: string) {
    super(`${code} at ${path}${detail === undefined ? '' : `: ${detail}`}`);
    this.name = 'ProfileValidationError';
    this.code = code;
    this.path = path;
    this.detail = detail;
  }
}

/**
 * Проверяет документ профиля и возвращает ProfileDocument.
 * Красная фаза: реализация отсутствует.
 */
export function parseProfileDocument(value: unknown): ProfileDocument {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ProfileValidationError('invalid-document', '$', 'ожидается объект');
  }
  throw new ProfileValidationError('unimplemented', '$', 'parseProfileDocument не реализован');
}
