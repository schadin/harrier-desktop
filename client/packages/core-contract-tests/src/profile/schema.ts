import type { CoreErrorCode } from '@harrier/core';
import type { SyncFixture } from '../harness';

export const PROFILE_DOCUMENT_VERSION = 1;

export const PROFILE_NAME_READ_ONLY = 'read-only';

export type ProfileName = typeof PROFILE_NAME_READ_ONLY;

export const PROFILE_NAMES: readonly ProfileName[] = [PROFILE_NAME_READ_ONLY];

export type ProfileOperationName =
  | 'auth.discover'
  | 'auth.login'
  | 'auth.loginFlows'
  | 'rooms.all'
  | 'rooms.room'
  | 'timeline.timeline'
  | 'timeline.paginateBackward'
  | 'sync.applyFixture';

export const PROFILE_OPERATION_NAMES: readonly ProfileOperationName[] = [
  'auth.discover',
  'auth.login',
  'auth.loginFlows',
  'rooms.all',
  'rooms.room',
  'timeline.timeline',
  'timeline.paginateBackward',
  'sync.applyFixture',
];

export type ProfileSnapshotStore =
  | 'auth.session'
  | 'auth.sync'
  | 'auth.capabilities'
  | 'auth.authMetadata'
  | 'rooms.all'
  | 'rooms.list'
  | 'rooms.room'
  | 'timeline.timeline';

export const PROFILE_SNAPSHOT_STORES: readonly ProfileSnapshotStore[] = [
  'auth.session',
  'auth.sync',
  'auth.capabilities',
  'auth.authMetadata',
  'rooms.all',
  'rooms.list',
  'rooms.room',
  'timeline.timeline',
];

const CORE_ERROR_CODES: readonly CoreErrorCode[] = [
  'unknown',
  'network',
  'unauthorized',
  'forbidden',
  'not-found',
  'invalid-request',
  'conflict',
  'rate-limited',
  'unsupported',
  'cancelled',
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
  readonly args?: readonly unknown[];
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function missing(path: string, key: string): never {
  throw new ProfileValidationError('missing-field', `${path}.${key}`, `поле ${key} обязательно`);
}

function invalid(path: string, detail: string): never {
  throw new ProfileValidationError('invalid-field', path, detail);
}

function readRequired(record: Record<string, unknown>, key: string, path: string): unknown {
  if (!hasOwn(record, key) || record[key] === undefined) missing(path, key);
  return record[key];
}

function readRequiredString(record: Record<string, unknown>, key: string, path: string): string {
  const value = readRequired(record, key, path);
  if (typeof value !== 'string' || value.length === 0) {
    invalid(`${path}.${key}`, `поле ${key} должно быть непустой строкой`);
  }
  return value;
}

function readOptionalString(record: Record<string, unknown>, key: string, path: string) {
  if (!hasOwn(record, key) || record[key] === undefined) return undefined;
  const value = record[key];
  if (typeof value !== 'string') invalid(`${path}.${key}`, `поле ${key} должно быть строкой`);
  return value;
}

function readRequiredArray(record: Record<string, unknown>, key: string, path: string) {
  const value = readRequired(record, key, path);
  if (!Array.isArray(value)) invalid(`${path}.${key}`, `поле ${key} должно быть массивом`);
  return value as readonly unknown[];
}

function parseCoreOptions(value: unknown, path: string): ProfileCoreOptions {
  if (!isRecord(value)) invalid(path, 'поле core должно быть объектом');
  const { crypto } = value;
  if (crypto !== undefined && typeof crypto !== 'boolean') {
    invalid(`${path}.crypto`, 'поле crypto должно быть boolean');
  }
  return crypto === undefined ? {} : { crypto };
}

function parseFixture(value: unknown, path: string): SyncFixture {
  if (!isRecord(value)) invalid(path, 'поле fixture должно быть объектом');
  if (!Array.isArray(value.rooms)) invalid(`${path}.rooms`, 'поле rooms должно быть массивом');
  return value as SyncFixture;
}

function parseTransportStub(value: unknown, path: string): ProfileTransportStub {
  if (!isRecord(value)) invalid(path, 'заглушка транспорта должна быть объектом');
  const method = readRequiredString(value, 'method', path);
  const stubPath = readRequiredString(value, 'path', path);
  let status: number | undefined;
  if (hasOwn(value, 'status') && value.status !== undefined) {
    if (typeof value.status !== 'number' || !Number.isInteger(value.status)) {
      invalid(`${path}.status`, 'поле status должно быть целым числом');
    }
    status = value.status;
  }
  const body = readRequired(value, 'body', path);
  return {
    method,
    path: stubPath,
    ...(status === undefined ? {} : { status }),
    body,
  };
}

function parseTransport(value: unknown, path: string): readonly ProfileTransportStub[] {
  if (!Array.isArray(value)) invalid(path, 'поле transport должно быть массивом');
  return value.map((stub, index) => parseTransportStub(stub, `${path}[${index}]`));
}

function parseErrorExpectation(value: unknown, path: string): ProfileErrorExpectation {
  if (!isRecord(value)) invalid(path, 'expectError должен быть объектом');
  const code = readRequiredString(value, 'code', path);
  if (!CORE_ERROR_CODES.includes(code as CoreErrorCode)) {
    invalid(`${path}.code`, `неизвестный код CoreError: ${code}`);
  }
  let retryable: boolean | undefined;
  if (hasOwn(value, 'retryable') && value.retryable !== undefined) {
    if (typeof value.retryable !== 'boolean') {
      invalid(`${path}.retryable`, 'поле retryable должно быть boolean');
    }
    retryable = value.retryable;
  }
  return retryable === undefined
    ? { code: code as CoreErrorCode }
    : { code: code as CoreErrorCode, retryable };
}

function parseOperationArguments(
  op: ProfileOperationName,
  args: readonly unknown[],
  path: string
): readonly unknown[] {
  const checkString = (index: number) => {
    if (typeof args[index] !== 'string') {
      invalid(`${path}[${index}]`, 'аргумент операции должен быть строкой');
    }
  };
  if (op === 'auth.discover') {
    if (args.length !== 1) invalid(path, 'auth.discover принимает один аргумент');
    checkString(0);
  }
  if (op === 'auth.login') {
    if (args.length !== 2) invalid(path, 'auth.login принимает два аргумента');
    checkString(0);
    if (!isRecord(args[1])) invalid(`${path}[1]`, 'запрос входа должен быть объектом');
  }
  if (op === 'auth.loginFlows') {
    if (args.length !== 1) invalid(path, 'auth.loginFlows принимает один аргумент');
    checkString(0);
  }
  if (op === 'rooms.all') {
    if (args.length !== 0) invalid(path, 'rooms.all не принимает аргументов');
  }
  if (op === 'rooms.room' || op === 'timeline.timeline') {
    if (args.length !== 1) invalid(path, `${op} принимает один идентификатор комнаты`);
    checkString(0);
  }
  if (op === 'timeline.paginateBackward') {
    if (args.length !== 2) invalid(path, 'timeline.paginateBackward принимает два аргумента');
    checkString(0);
    if (typeof args[1] !== 'number' || !Number.isInteger(args[1])) {
      invalid(`${path}[1]`, 'размер страницы должен быть целым числом');
    }
  }
  if (op === 'sync.applyFixture') {
    if (args.length !== 1) invalid(path, 'sync.applyFixture принимает одну фикстуру');
    parseFixture(args[0], `${path}[0]`);
  }
  return args;
}

function parseOperation(value: unknown, path: string): ProfileOperation {
  if (!isRecord(value)) invalid(path, 'операция должна быть объектом');
  const id = readRequiredString(value, 'id', path);
  const opName = readRequiredString(value, 'op', path);
  if (!PROFILE_OPERATION_NAMES.includes(opName as ProfileOperationName)) {
    throw new ProfileValidationError(
      'unknown-operation',
      `${path}.op`,
      `неизвестная операция: ${opName}`
    );
  }
  const op = opName as ProfileOperationName;
  const args = parseOperationArguments(op, readRequiredArray(value, 'args', path), `${path}.args`);

  const hasExpect = hasOwn(value, 'expect') && value.expect !== undefined;
  const hasExpectError = hasOwn(value, 'expectError') && value.expectError !== undefined;
  if (hasExpect && hasExpectError) {
    invalid(`${path}.expectError`, 'операция задаёт только одно из полей expect и expectError');
  }
  if (!hasExpect && !hasExpectError) {
    invalid(`${path}.expect`, 'операция требует поле expect или expectError');
  }

  if (hasExpectError) {
    return {
      id,
      op,
      args,
      expectError: parseErrorExpectation(value.expectError, `${path}.expectError`),
    };
  }
  return { id, op, args, expect: value.expect };
}

function parseOperations(value: unknown, path: string): readonly ProfileOperation[] {
  if (!Array.isArray(value)) invalid(path, 'поле operations должно быть массивом');
  if (value.length === 0) invalid(path, 'документ должен содержать хотя бы одну операцию');
  const seen = new Set<string>();
  return value.map((operation, index) => {
    const parsed = parseOperation(operation, `${path}[${index}]`);
    if (seen.has(parsed.id)) {
      throw new ProfileValidationError(
        'duplicate-operation-id',
        `${path}[${index}].id`,
        `идентификатор операции повторяется: ${parsed.id}`
      );
    }
    seen.add(parsed.id);
    return parsed;
  });
}

function parseSnapshotExpectation(value: unknown, path: string): ProfileSnapshotExpectation {
  if (!isRecord(value)) invalid(path, 'ожидание snapshot должно быть объектом');
  const id = readOptionalString(value, 'id', path);
  const store = readRequiredString(value, 'store', path);
  if (!PROFILE_SNAPSHOT_STORES.includes(store as ProfileSnapshotStore)) {
    throw new ProfileValidationError(
      'unknown-snapshot-store',
      `${path}.store`,
      `неизвестное хранилище snapshot: ${store}`
    );
  }
  let args: readonly unknown[] | undefined;
  if (hasOwn(value, 'args') && value.args !== undefined) {
    if (!Array.isArray(value.args)) invalid(`${path}.args`, 'поле args должно быть массивом');
    args = value.args as readonly unknown[];
  }
  if (!hasOwn(value, 'expect') || value.expect === undefined) {
    missing(path, 'expect');
  }
  return {
    ...(id === undefined ? {} : { id }),
    store: store as ProfileSnapshotStore,
    ...(args === undefined ? {} : { args }),
    expect: value.expect,
  };
}

function parseSnapshots(value: unknown, path: string): readonly ProfileSnapshotExpectation[] {
  if (!Array.isArray(value)) invalid(path, 'поле snapshots должно быть массивом');
  return value.map((snapshot, index) => parseSnapshotExpectation(snapshot, `${path}[${index}]`));
}

/**
 * Проверяет документ профиля и возвращает ProfileDocument.
 * Функция отбрасывает неизвестные поля. Входной документ остаётся прежним.
 */
export function parseProfileDocument(value: unknown): ProfileDocument {
  if (!isRecord(value)) {
    throw new ProfileValidationError('invalid-document', '$', 'ожидается объект');
  }

  const version = readRequired(value, 'version', '$');
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    invalid('$.version', 'поле version должно быть целым числом');
  }
  if (version !== PROFILE_DOCUMENT_VERSION) {
    throw new ProfileValidationError(
      'unknown-version',
      '$.version',
      `неизвестная версия документа: ${version}`
    );
  }

  const profile = readRequiredString(value, 'profile', '$');
  if (!PROFILE_NAMES.includes(profile as ProfileName)) {
    throw new ProfileValidationError(
      'unknown-profile',
      '$.profile',
      `неизвестный профиль: ${profile}`
    );
  }

  const name = readRequiredString(value, 'name', '$');
  const description = readOptionalString(value, 'description', '$');

  let core: ProfileCoreOptions | undefined;
  if (hasOwn(value, 'core') && value.core !== undefined) {
    core = parseCoreOptions(value.core, '$.core');
  }

  let fixture: SyncFixture | undefined;
  if (hasOwn(value, 'fixture') && value.fixture !== undefined) {
    fixture = parseFixture(value.fixture, '$.fixture');
  }

  let transport: readonly ProfileTransportStub[] | undefined;
  if (hasOwn(value, 'transport') && value.transport !== undefined) {
    transport = parseTransport(value.transport, '$.transport');
  }

  const operations = parseOperations(readRequired(value, 'operations', '$'), '$.operations');

  let snapshots: readonly ProfileSnapshotExpectation[] | undefined;
  if (hasOwn(value, 'snapshots') && value.snapshots !== undefined) {
    snapshots = parseSnapshots(value.snapshots, '$.snapshots');
  }

  return {
    version: PROFILE_DOCUMENT_VERSION,
    profile: PROFILE_NAME_READ_ONLY,
    name,
    ...(description === undefined ? {} : { description }),
    ...(core === undefined ? {} : { core }),
    ...(fixture === undefined ? {} : { fixture }),
    ...(transport === undefined ? {} : { transport }),
    operations,
    ...(snapshots === undefined ? {} : { snapshots }),
  };
}
