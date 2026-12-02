import { parseProfileDocument, ProfileValidationError, type ProfileDocument } from './schema';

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

/**
 * Разбирает документы профиля и проверяет уникальность имён.
 */
export function listProfileDocuments(
  sources: readonly ProfileDocumentSource[] = readOnlyProfileDocumentSources
): readonly ProfileDocument[] {
  const names = new Set<string>();
  return sources.map((source) => {
    const doc = parseProfileDocument(source.value);
    if (names.has(doc.name)) {
      throw new ProfileValidationError(
        'invalid-field',
        '$.name',
        `имя документа ${doc.name} повторяется в ${source.path}`
      );
    }
    names.add(doc.name);
    return doc;
  });
}
