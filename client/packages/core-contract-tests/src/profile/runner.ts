import type { AuthOperations } from '@harrier/core';
import type { CoreContractHarness } from '../harness';
import type { ProfileDocument, ProfileTransportStub } from './schema';

/**
 * Harness профиля. Дополняет контрактный harness операциями auth и заглушками HTTP.
 */
export type ProfileHarness = CoreContractHarness & {
  readonly authOperations: AuthOperations;
  installProfileTransport?(stubs: readonly ProfileTransportStub[]): void | Promise<void>;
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

/**
 * Приводит JSON-значение к каноническому виду и сортирует ключи.
 * Числа harness сравнивает как числа. Порядок ключей не влияет на результат.
 * Красная фаза: реализация отсутствует.
 */
export function normalizeJson(value: unknown): unknown {
  throw new Error(`normalizeJson не реализован для значения типа ${typeof value}`);
}

/**
 * Строит читаемый diff двух JSON-значений с путями вида $.value.userId.
 * Красная фаза: реализация отсутствует.
 */
export function formatJsonDiff(expected: unknown, actual: unknown): string {
  throw new Error(
    `formatJsonDiff не реализован для значений типов ${typeof expected} и ${typeof actual}`
  );
}

/**
 * Выполняет документ профиля: create, fixture, operations, snapshots.
 * Красная фаза: реализация отсутствует.
 */
export async function runProfileDocument(
  harness: ProfileHarness,
  doc: ProfileDocument
): Promise<void> {
  throw new ProfileRunError(
    'unimplemented',
    doc.name,
    `runProfileDocument не реализован для harness "${harness.name}"`
  );
}
