export type ProfileDocumentSource = {
  /** Путь относительно пакета core-contract-tests. */
  readonly path: string;
  readonly value: unknown;
};

const readOnlyV1Modules = import.meta.glob<{ default: unknown }>(
  '../../profiles/read-only/v1/*.json',
  { eager: true }
);

/**
 * Все документы профиля read-only версии 1. Порядок задаёт путь.
 */
export const readOnlyProfileDocumentSources: readonly ProfileDocumentSource[] = Object.entries(
  readOnlyV1Modules
)
  .map(([path, module]) => ({
    path: path.replace(/^.*\/profiles\//, 'profiles/'),
    value: module.default,
  }))
  .sort((left, right) => left.path.localeCompare(right.path));
