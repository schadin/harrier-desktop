import { CoreError, type AuthOperations, type HarrierCore } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import {
  formatJsonDiff,
  normalizeJson,
  ProfileRunError,
  runProfileDocument,
  type ProfileDocument,
  type ProfileHarness,
} from '../index';

type FakeResponses = {
  readonly discover?: (server: string) => unknown;
  readonly login?: (baseUrl: string, request: Readonly<Record<string, unknown>>) => unknown;
  readonly loginFlows?: (baseUrl: string) => unknown;
};

const discoverResult = {
  ok: true,
  value: { 'm.homeserver': { base_url: 'https://matrix.example.org' } },
};

const passwordLoginResult = {
  ok: true,
  value: {
    userId: '@profile:example.org',
    deviceId: 'PROFILEPWD',
    accessToken: 'profile-password-token',
  },
};

const tokenLoginResult = {
  ok: true,
  value: {
    userId: '@profile:example.org',
    deviceId: 'PROFILETKN',
    accessToken: 'profile-token-token',
  },
};

const loginFlowsResult = {
  ok: true,
  value: { flows: [{ type: 'm.login.password' }] },
};

const authDocument = (overrides: Partial<ProfileDocument> = {}): ProfileDocument => ({
  version: 1,
  profile: 'read-only',
  name: 'auth-fake',
  core: { crypto: false },
  fixture: { rooms: [] },
  operations: [
    { id: 'discover', op: 'auth.discover', args: ['example.org'], expect: discoverResult },
    {
      id: 'login-password',
      op: 'auth.login',
      args: ['https://matrix.example.org', { type: 'm.login.password' }],
      expect: passwordLoginResult,
    },
    {
      id: 'login-token',
      op: 'auth.login',
      args: ['https://matrix.example.org', { type: 'm.login.token' }],
      expect: tokenLoginResult,
    },
    {
      id: 'login-flows',
      op: 'auth.loginFlows',
      args: ['https://matrix.example.org'],
      expect: loginFlowsResult,
    },
  ],
  ...overrides,
});

function snapshotStore<T>(value: T) {
  return { getSnapshot: () => ({ revision: 0, value }) };
}

function createFakeHarness(responses: FakeResponses = {}) {
  const calls: string[] = [];
  const core = {
    auth: {
      session: snapshotStore(null),
      sync: snapshotStore({ phase: 'stopped' }),
      capabilities: snapshotStore({}),
      authMetadata: snapshotStore(null),
    },
  } as unknown as HarrierCore;

  const authOperations = {
    discover: async (server: string) => {
      calls.push(`auth.discover ${server}`);
      return (responses.discover ?? (() => discoverResult))(server);
    },
    login: async (baseUrl: string, request: Readonly<Record<string, unknown>>) => {
      calls.push(`auth.login ${String(request.type)}`);
      return (
        responses.login ??
        ((_baseUrl: string, body: Readonly<Record<string, unknown>>) =>
          body.type === 'm.login.token' ? tokenLoginResult : passwordLoginResult)
      )(baseUrl, request);
    },
    loginFlows: async (baseUrl: string) => {
      calls.push(`auth.loginFlows ${baseUrl}`);
      return (responses.loginFlows ?? (() => loginFlowsResult))(baseUrl);
    },
  } as unknown as AuthOperations;

  const harness = {
    name: 'fake-profile-harness',
    authOperations,
    async create(options?: { readonly crypto?: boolean }) {
      calls.push(`create crypto=${options?.crypto === true}`);
      return core;
    },
    async applySyncFixture(fixture: { readonly rooms: readonly unknown[] }) {
      calls.push(`fixture rooms=${fixture.rooms.length}`);
    },
    async dispose() {
      calls.push('dispose');
    },
  } as unknown as ProfileHarness;

  return { harness, calls };
}

async function captureRunError(
  harness: ProfileHarness,
  doc: ProfileDocument
): Promise<ProfileRunError> {
  try {
    await runProfileDocument(harness, doc);
  } catch (error) {
    expect(error).toBeInstanceOf(ProfileRunError);
    return error as ProfileRunError;
  }
  throw new Error('runProfileDocument завершился без ошибки');
}

describe('runProfileDocument', () => {
  it('выполняет create, fixture и операции в порядке документа', async () => {
    const { harness, calls } = createFakeHarness();

    await runProfileDocument(harness, authDocument());

    expect(calls).toEqual([
      'create crypto=false',
      'fixture rooms=0',
      'auth.discover example.org',
      'auth.login m.login.password',
      'auth.login m.login.token',
      'auth.loginFlows https://matrix.example.org',
      'dispose',
    ]);
  });

  it('не зависит от порядка ключей и сравнивает числа как числа', async () => {
    const actual = {
      ok: true,
      value: {
        beta: [2, 1],
        alpha: { delta: 1.5, gamma: 'value' },
      },
    };
    const expected = {
      ok: true,
      value: {
        alpha: { gamma: 'value', delta: 1.5 },
        beta: [2, 1],
      },
    };
    const { harness } = createFakeHarness({ discover: () => actual });
    const doc = authDocument({
      operations: [
        { id: 'discover', op: 'auth.discover', args: ['example.org'], expect: expected },
      ],
    });

    await expect(runProfileDocument(harness, doc)).resolves.toBeUndefined();
  });

  it('сортирует ключи при нормализации JSON', () => {
    expect(JSON.stringify(normalizeJson({ beta: 1.0, alpha: [2, 1] }))).toBe(
      JSON.stringify(normalizeJson({ alpha: [2, 1], beta: 1 }))
    );
    expect(normalizeJson({ number: 1.0 })).toEqual({ number: 1 });
  });

  it('нормализует служебные поля элемента таймлайна', () => {
    const normalized = normalizeJson({
      kind: 'encrypted',
      eventId: '$7',
      readBy: ['@a:example.org'],
      relation: { relType: 'm.in_reply_to' },
      content: { ciphertext: 'x' },
      failure: 'missing-keys',
      failureCode: 'MEGOLM_UNKNOWN_INBOUND_SESSION_ID',
      reactions: [{ key: '👍', count: 1, events: [{ eventId: '$r' }] }],
    }) as Record<string, unknown>;

    expect(normalized.readBy).toBeUndefined();
    expect(normalized.relation).toBeUndefined();
    expect(normalized.content).toBeUndefined();
    expect(normalized.failure).toBeUndefined();
    expect(normalized.failureCode).toBeUndefined();
    expect(normalized.reactions).toEqual([{ key: '👍', count: 1 }]);
  });

  it('падает с понятным diff при расхождении результата', async () => {
    const { harness } = createFakeHarness({
      login: () => ({
        ok: true,
        value: {
          userId: '@other:example.org',
          deviceId: 'PROFILEPWD',
          accessToken: 'profile-password-token',
        },
      }),
    });
    const doc = authDocument({
      operations: [authDocument().operations[1]],
    });

    const failure = await captureRunError(harness, doc);

    expect(failure.code).toBe('result-mismatch');
    expect(failure.operationId).toBe('login-password');
    expect(failure.message).toContain('$.value.userId');
    expect(failure.message).toContain('@profile:example.org');
    expect(failure.message).toContain('@other:example.org');
    expect(failure.diff).toBeTruthy();
  });

  it('строит diff двух JSON-значений', () => {
    const diff = formatJsonDiff(
      { value: { userId: '@a:example.org' } },
      {
        value: { userId: '@b:example.org' },
      }
    );

    expect(diff).toContain('$.value.userId');
    expect(diff).toContain('@a:example.org');
    expect(diff).toContain('@b:example.org');
  });

  it('принимает expectError с кодом CoreError', async () => {
    const { harness } = createFakeHarness({
      login: () => ({ ok: false, error: new CoreError('unauthorized', 'Invalid password') }),
    });
    const doc = authDocument({
      operations: [
        {
          id: 'login-password',
          op: 'auth.login',
          args: ['https://matrix.example.org', { type: 'm.login.password' }],
          expectError: { code: 'unauthorized' },
        },
      ],
    });

    await expect(runProfileDocument(harness, doc)).resolves.toBeUndefined();
  });

  it('падает при несовпадении кода ошибки', async () => {
    const { harness } = createFakeHarness({
      login: () => ({ ok: false, error: new CoreError('forbidden', 'Forbidden') }),
    });
    const doc = authDocument({
      operations: [
        {
          id: 'login-password',
          op: 'auth.login',
          args: ['https://matrix.example.org', { type: 'm.login.password' }],
          expectError: { code: 'unauthorized' },
        },
      ],
    });

    const failure = await captureRunError(harness, doc);

    expect(failure.code).toBe('error-mismatch');
    expect(failure.message).toContain('unauthorized');
    expect(failure.message).toContain('forbidden');
  });

  it('падает, если документ ждёт ошибку, а операция прошла', async () => {
    const { harness } = createFakeHarness();
    const doc = authDocument({
      operations: [
        {
          id: 'login-password',
          op: 'auth.login',
          args: ['https://matrix.example.org', { type: 'm.login.password' }],
          expectError: { code: 'unauthorized' },
        },
      ],
    });

    const failure = await captureRunError(harness, doc);

    expect(failure.code).toBe('expected-error-missing');
  });

  it('падает, если документ ждёт успех, а операция вернула ошибку', async () => {
    const { harness } = createFakeHarness({
      login: () => ({ ok: false, error: new CoreError('unauthorized', 'Invalid password') }),
    });
    const doc = authDocument({ operations: [authDocument().operations[1]] });

    const failure = await captureRunError(harness, doc);

    expect(failure.code).toBe('unexpected-error');
    expect(failure.message).toContain('unauthorized');
  });

  it('сверяет snapshots после операций', async () => {
    const { harness } = createFakeHarness();
    const doc = authDocument({
      snapshots: [
        { id: 'sync', store: 'auth.sync', expect: { phase: 'stopped' } },
        { id: 'session', store: 'auth.session', expect: null },
      ],
    });

    await expect(runProfileDocument(harness, doc)).resolves.toBeUndefined();
  });

  it('падает при расхождении snapshot', async () => {
    const { harness } = createFakeHarness();
    const doc = authDocument({
      snapshots: [{ id: 'sync', store: 'auth.sync', expect: { phase: 'syncing' } }],
    });

    const failure = await captureRunError(harness, doc);

    expect(failure.code).toBe('snapshot-mismatch');
    expect(failure.operationId).toBe('sync');
    expect(failure.message).toContain('phase');
  });

  it('даёт одинаковый результат при повторном запуске и не меняет документ', async () => {
    const doc = authDocument();
    const before = JSON.stringify(doc);
    const first = createFakeHarness();
    const second = createFakeHarness();

    await runProfileDocument(first.harness, doc);
    await runProfileDocument(second.harness, doc);

    expect(second.calls).toEqual(first.calls);
    expect(JSON.stringify(doc)).toBe(before);
  });
});
