import {
  toCoreError,
  type AuthOperations,
  type CoreResult,
  type HarrierCore,
  type LoginRequestView,
  type RoomId,
} from '@harrier/core';
import type { CoreContractHarness, SyncFixture } from '../harness';
import type {
  ProfileDocument,
  ProfileOperation,
  ProfileSnapshotExpectation,
  ProfileTransportStub,
} from './schema';

/**
 * Harness профиля. Дополняет контрактный harness операциями auth и заглушками HTTP.
 */
export type ProfileHarness = CoreContractHarness & {
  readonly authOperations: AuthOperations;
  installProfileTransport?(stubs: readonly ProfileTransportStub[]): void | Promise<void>;
};

/**
 * Контекст исполнения документа: auth, активное ядро и harness фикстур.
 */
type ProfileExecution = {
  readonly auth: AuthOperations;
  readonly core: HarrierCore;
  readonly harness: CoreContractHarness;
};

export type ProfileRunErrorCode =
  | 'unimplemented'
  | 'result-mismatch'
  | 'unexpected-error'
  | 'expected-error-missing'
  | 'error-mismatch'
  | 'snapshot-mismatch';

export type ProfileRunErrorDetails = {
  readonly expected?: unknown;
  readonly actual?: unknown;
  readonly diff?: string;
};

export class ProfileRunError extends Error {
  readonly code: ProfileRunErrorCode;

  readonly operationId: string;

  readonly expected?: unknown;

  readonly actual?: unknown;

  readonly diff?: string;

  constructor(
    code: ProfileRunErrorCode,
    operationId: string,
    message: string,
    details: ProfileRunErrorDetails = {}
  ) {
    super(`${operationId}: ${message}`);
    this.name = 'ProfileRunError';
    this.code = code;
    this.operationId = operationId;
    this.expected = details.expected;
    this.actual = details.actual;
    this.diff = details.diff;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Приводит JSON-значение к каноническому виду и сортирует ключи.
 * Числа harness сравнивает как числа. Порядок ключей не влияет на результат.
 */
export function normalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeJson(item));
  }
  if (isPlainObject(value)) {
    const isTimelineItem = typeof value.kind === 'string' && 'eventId' in value;
    const result: Record<string, unknown> = {};
    Object.keys(value)
      .sort()
      .forEach((key) => {
        if (isTimelineItem && (key === 'readBy' || key === 'relation')) return;
        const item = value[key];
        if (item === undefined) return;
        result[key] = normalizeJson(item);
      });
    if (isTimelineItem) {
      if (result.kind === 'encrypted') {
        delete result.content;
        delete result.failure;
        delete result.failureCode;
      }
      if (Array.isArray(result.reactions)) {
        result.reactions = result.reactions.map((reaction) => {
          if (!isPlainObject(reaction)) return reaction;
          const copy = { ...reaction };
          delete copy.events;
          return copy;
        });
      }
    }
    return result;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  return value;
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((item, index) => jsonEqual(item, right[index]));
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) => key in right && jsonEqual(left[key], right[key]));
  }
  return false;
}

const PATH_KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function childPath(path: string, key: string): string {
  return PATH_KEY.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

function displayJson(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized !== undefined) return serialized;
  if (value === undefined) return 'undefined';
  return String(value);
}

function collectDiff(expected: unknown, actual: unknown, path: string, lines: string[]): void {
  if (jsonEqual(expected, actual)) return;

  if (Array.isArray(expected) && Array.isArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      const expectedItem = index < expected.length ? expected[index] : undefined;
      const actualItem = index < actual.length ? actual[index] : undefined;
      const itemPath = `${path}[${index}]`;
      if (index >= expected.length) {
        lines.push(`+ ${itemPath}: отсутствует в ожидании, получено ${displayJson(actualItem)}`);
      } else if (index >= actual.length) {
        lines.push(`- ${itemPath}: ожидалось ${displayJson(expectedItem)}, значение отсутствует`);
      } else {
        collectDiff(expectedItem, actualItem, itemPath, lines);
      }
    }
    return;
  }

  if (isPlainObject(expected) && isPlainObject(actual)) {
    const keys = Array.from(new Set([...Object.keys(expected), ...Object.keys(actual)])).sort();
    keys.forEach((key) => {
      const itemPath = childPath(path, key);
      const inExpected = Object.prototype.hasOwnProperty.call(expected, key);
      const inActual = Object.prototype.hasOwnProperty.call(actual, key);
      if (!inActual) {
        lines.push(`- ${itemPath}: ожидалось ${displayJson(expected[key])}, значение отсутствует`);
      } else if (!inExpected) {
        lines.push(`+ ${itemPath}: ожидалось значение, получено ${displayJson(actual[key])}`);
      } else {
        collectDiff(expected[key], actual[key], itemPath, lines);
      }
    });
    return;
  }

  lines.push(`~ ${path}: ожидалось ${displayJson(expected)}, получено ${displayJson(actual)}`);
}

/**
 * Строит читаемый diff двух JSON-значений с путями вида $.value.userId.
 */
export function formatJsonDiff(expected: unknown, actual: unknown): string {
  const lines: string[] = [];
  collectDiff(normalizeJson(expected), normalizeJson(actual), '$', lines);
  return lines.length === 0 ? 'значения совпадают' : lines.join('\n');
}

function roomIdArgument(operation: ProfileOperation): RoomId {
  return operation.args[0] as RoomId;
}

async function readRoomsAll(execution: ProfileExecution): Promise<CoreResult<unknown>> {
  return { ok: true, value: execution.core.rooms.all.getSnapshot().value };
}

async function readRoom(
  execution: ProfileExecution,
  operation: ProfileOperation
): Promise<CoreResult<unknown>> {
  const snapshot = execution.core.rooms.room(roomIdArgument(operation));
  return { ok: true, value: snapshot.getSnapshot().value };
}

async function readTimeline(
  execution: ProfileExecution,
  operation: ProfileOperation
): Promise<CoreResult<unknown>> {
  const snapshot = execution.core.timeline.timeline(roomIdArgument(operation));
  return { ok: true, value: snapshot.getSnapshot().value };
}

async function paginateTimeline(
  execution: ProfileExecution,
  operation: ProfileOperation
): Promise<CoreResult<unknown>> {
  return execution.core.timeline.paginateBackward(
    roomIdArgument(operation),
    operation.args[1] as number
  );
}

async function applyFixtureOperation(
  execution: ProfileExecution,
  operation: ProfileOperation
): Promise<CoreResult<unknown>> {
  try {
    await execution.harness.applySyncFixture(operation.args[0] as SyncFixture);
    return { ok: true, value: undefined };
  } catch (error) {
    return { ok: false, error: toCoreError(error) };
  }
}

function snapshotStore(core: HarrierCore, snapshot: ProfileSnapshotExpectation): unknown {
  switch (snapshot.store) {
    case 'auth.session':
      return core.auth.session.getSnapshot().value;
    case 'auth.sync':
      return core.auth.sync.getSnapshot().value;
    case 'auth.capabilities':
      return core.auth.capabilities.getSnapshot().value;
    case 'auth.authMetadata':
      return core.auth.authMetadata.getSnapshot().value;
    case 'rooms.all':
      return core.rooms.all.getSnapshot().value;
    case 'rooms.list':
      return core.rooms.list.getSnapshot().value;
    case 'rooms.room':
      return core.rooms.room(snapshot.args?.[0] as RoomId).getSnapshot().value;
    case 'timeline.timeline':
      return core.timeline.timeline(snapshot.args?.[0] as RoomId).getSnapshot().value;
    default:
      throw new Error(`Неизвестное хранилище snapshot: ${String(snapshot.store)}`);
  }
}

function assertSnapshot(core: HarrierCore, snapshot: ProfileSnapshotExpectation): void {
  const operationId = snapshot.id ?? snapshot.store;
  const actual = normalizeJson(snapshotStore(core, snapshot));
  const expected = normalizeJson(snapshot.expect);
  if (jsonEqual(expected, actual)) return;

  const diff = formatJsonDiff(expected, actual);
  throw new ProfileRunError(
    'snapshot-mismatch',
    operationId,
    `snapshot ${snapshot.store} не совпал с ожиданием:\n${diff}`,
    { expected, actual, diff }
  );
}

async function executeOperation(
  execution: ProfileExecution,
  operation: ProfileOperation
): Promise<CoreResult<unknown>> {
  switch (operation.op) {
    case 'auth.discover':
      return execution.auth.discover(operation.args[0] as string);
    case 'auth.login':
      return execution.auth.login(
        operation.args[0] as string,
        operation.args[1] as LoginRequestView
      );
    case 'auth.loginFlows':
      return execution.auth.loginFlows(operation.args[0] as string);
    case 'rooms.all':
      return readRoomsAll(execution);
    case 'rooms.room':
      return readRoom(execution, operation);
    case 'timeline.timeline':
      return readTimeline(execution, operation);
    case 'timeline.paginateBackward':
      return paginateTimeline(execution, operation);
    case 'sync.applyFixture':
      return applyFixtureOperation(execution, operation);
    default:
      throw new Error(`Неизвестная операция: ${String(operation.op)}`);
  }
}

function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  return String(value);
}

async function runOperation(
  execution: ProfileExecution,
  operation: ProfileOperation
): Promise<void> {
  let result: CoreResult<unknown>;
  try {
    result = await executeOperation(execution, operation);
  } catch (error) {
    if (error instanceof ProfileRunError && error.code === 'unimplemented') throw error;
    throw new ProfileRunError(
      'unexpected-error',
      operation.id,
      `операция завершилась исключением: ${errorMessage(error)}`,
      { actual: error }
    );
  }

  if (operation.expectError !== undefined) {
    if (result.ok) {
      throw new ProfileRunError(
        'expected-error-missing',
        operation.id,
        `ожидалась ошибка ${operation.expectError.code}, операция завершилась успешно`,
        { expected: operation.expectError, actual: result.value }
      );
    }
    const expected = operation.expectError;
    const actual = result.error;
    const retryableMismatch =
      expected.retryable !== undefined && expected.retryable !== actual.retryable;
    if (expected.code !== actual.code || retryableMismatch) {
      const diff = formatJsonDiff(
        { code: expected.code, retryable: expected.retryable },
        { code: actual.code, retryable: actual.retryable }
      );
      throw new ProfileRunError(
        'error-mismatch',
        operation.id,
        `ожидалась ошибка ${expected.code}, получена ${actual.code}:\n${diff}`,
        {
          expected: { code: expected.code, retryable: expected.retryable },
          actual: { code: actual.code, message: actual.message, retryable: actual.retryable },
          diff,
        }
      );
    }
    return;
  }

  if (!result.ok) {
    throw new ProfileRunError(
      'unexpected-error',
      operation.id,
      `операция вернула ошибку ${result.error.code}: ${result.error.message}`,
      { actual: { code: result.error.code, message: result.error.message } }
    );
  }

  const expected = normalizeJson(operation.expect);
  const actual = normalizeJson(result);
  if (jsonEqual(expected, actual)) return;

  const diff = formatJsonDiff(expected, actual);
  throw new ProfileRunError(
    'result-mismatch',
    operation.id,
    `результат операции не совпал с ожиданием:\n${diff}`,
    { expected, actual, diff }
  );
}

/**
 * Выполняет документ профиля: create, fixture, operations, snapshots.
 * Harness освобождает core в любом случае.
 */
export async function runProfileDocument(
  harness: ProfileHarness,
  doc: ProfileDocument
): Promise<void> {
  if (doc.transport !== undefined && harness.installProfileTransport !== undefined) {
    await harness.installProfileTransport(doc.transport);
  }

  const core = await harness.create(doc.core);
  try {
    if (doc.fixture !== undefined) {
      await harness.applySyncFixture(doc.fixture);
    }
    const execution: ProfileExecution = { auth: harness.authOperations, core, harness };
    await doc.operations.reduce<Promise<void>>(
      (chain, operation) => chain.then(() => runOperation(execution, operation)),
      Promise.resolve()
    );
    await (doc.snapshots ?? []).reduce<Promise<void>>(
      (chain, snapshot) => chain.then(() => assertSnapshot(core, snapshot)),
      Promise.resolve()
    );
  } finally {
    await harness.dispose(core);
  }
}
