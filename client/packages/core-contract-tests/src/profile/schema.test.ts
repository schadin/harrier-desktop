import { describe, expect, it } from 'vitest';
import authProfileJson from '../../profiles/read-only/v1/auth.json';
import {
  parseProfileDocument,
  ProfileValidationError,
  readOnlyProfileDocumentSources,
  type ProfileValidationErrorCode,
} from '../index';

const validDocument = () => ({
  version: 1,
  profile: 'read-only',
  name: 'minimal',
  operations: [
    {
      id: 'discover',
      op: 'auth.discover',
      args: ['example.org'],
      expect: {
        ok: true,
        value: { 'm.homeserver': { base_url: 'https://example.org' } },
      },
    },
  ],
});

function captureValidationError(value: unknown): ProfileValidationError {
  try {
    parseProfileDocument(value);
  } catch (error) {
    expect(error).toBeInstanceOf(ProfileValidationError);
    return error as ProfileValidationError;
  }
  throw new Error('parseProfileDocument принял некорректный документ');
}

function expectValidationCode(value: unknown, code: ProfileValidationErrorCode) {
  const error = captureValidationError(value);
  expect(error.code).toBe(code);
  return error;
}

describe('parseProfileDocument', () => {
  it('принимает корректный документ', () => {
    expect(parseProfileDocument(validDocument())).toEqual(validDocument());
  });

  it('принимает документ auth профиля read-only v1', () => {
    const doc = parseProfileDocument(authProfileJson);

    expect(doc.version).toBe(1);
    expect(doc.profile).toBe('read-only');
    expect(doc.name).toBe('auth');
    expect(doc.operations.map((operation) => operation.op)).toEqual([
      'auth.discover',
      'auth.login',
      'auth.login',
      'auth.loginFlows',
    ]);
  });

  it('находит все документы профиля read-only v1', () => {
    const paths = readOnlyProfileDocumentSources.map((source) => source.path);

    expect(paths).toContain('profiles/read-only/v1/auth.json');
    readOnlyProfileDocumentSources.forEach((source) => {
      expect(() => parseProfileDocument(source.value)).not.toThrow();
    });
  });

  it('отвергает неизвестную версию документа', () => {
    const error = expectValidationCode({ ...validDocument(), version: 2 }, 'unknown-version');

    expect(error.path).toBe('$.version');
    expect(error.message).toContain('unknown-version');
  });

  it('отвергает неизвестный профиль', () => {
    const error = expectValidationCode({ ...validDocument(), profile: 'write' }, 'unknown-profile');

    expect(error.path).toBe('$.profile');
  });

  it('отвергает документ без обязательных полей', () => {
    const document: Record<string, unknown> = validDocument();
    delete document.name;

    const error = expectValidationCode(document, 'missing-field');

    expect(error.path).toBe('$.name');
  });

  it('отвергает документ без операций', () => {
    const document: Record<string, unknown> = validDocument();
    delete document.operations;

    expectValidationCode(document, 'missing-field');
  });

  it('отвергает документ, который не является объектом', () => {
    expectValidationCode('read-only', 'invalid-document');
  });

  it('отвергает неизвестную операцию', () => {
    const document = validDocument();
    const error = expectValidationCode(
      {
        ...document,
        operations: [{ ...document.operations[0], op: 'auth.sendMessage' }],
      },
      'unknown-operation'
    );

    expect(error.path).toBe('$.operations[0].op');
  });

  it('отвергает неизвестное хранилище snapshot', () => {
    const document = validDocument();
    expectValidationCode(
      {
        ...document,
        snapshots: [{ store: 'rooms.list', expect: [] }],
      },
      'unknown-snapshot-store'
    );
  });

  it('отвергает операцию с двумя ожиданиями', () => {
    const document = validDocument();
    expectValidationCode(
      {
        ...document,
        operations: [{ ...document.operations[0], expectError: { code: 'unauthorized' } }],
      },
      'invalid-field'
    );
  });

  it('отвергает операцию без ожидания', () => {
    const document = validDocument();
    expectValidationCode(
      {
        ...document,
        operations: [{ id: 'discover', op: 'auth.discover', args: ['example.org'] }],
      },
      'invalid-field'
    );
  });

  it('отвергает повторяющиеся идентификаторы операций', () => {
    const document = validDocument();
    expectValidationCode(
      {
        ...document,
        operations: [document.operations[0], document.operations[0]],
      },
      'duplicate-operation-id'
    );
  });
});
