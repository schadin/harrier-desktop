import type { HarrierCore } from '@harrier/core';
import type { CoreTransport } from '@harrier/core-tauri';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CoreEngineConfigError, createRuntime, type CoreSession } from './index';
import type { CoreStorage } from './sessionStore';

const { jsAuthFactory, jsCoreFactory, tauriAuthFactory, tauriCoreFactory, tauriRestore } =
  vi.hoisted(() => ({
    jsAuthFactory: vi.fn(),
    jsCoreFactory: vi.fn(),
    tauriAuthFactory: vi.fn(),
    tauriCoreFactory: vi.fn(),
    tauriRestore: vi.fn(),
  }));

vi.mock('@harrier/core-matrix-js', () => ({
  createAuthOperations: jsAuthFactory,
  createMatrixJsCoreFromSession: jsCoreFactory,
}));

vi.mock('@harrier/core-tauri', () => ({
  createTauriAuthOperations: tauriAuthFactory,
  createTauriCore: tauriCoreFactory,
  restoreTauriSession: tauriRestore,
}));

const session: CoreSession = {
  baseUrl: 'https://matrix.example.org',
  accessToken: 'syt_access_token',
  userId: '@alice:example.org',
  deviceId: 'HARRIERDEVICE',
};

const createStorage = (): CoreStorage & { stored(): Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    stored: () => new Map(map),
  };
};

const createTransport = (): CoreTransport => ({
  invoke: vi.fn(),
  subscribe: vi.fn(),
});

const jsAuth = { engine: 'js-auth' };
const jsCore = { engine: 'js-core' } as unknown as HarrierCore;
const rustAuth = { engine: 'rust-auth' };
const rustCore = { engine: 'rust-core' } as unknown as HarrierCore;

beforeEach(() => {
  vi.clearAllMocks();
  jsAuthFactory.mockReturnValue(jsAuth);
  jsCoreFactory.mockResolvedValue(jsCore);
  tauriAuthFactory.mockReturnValue(rustAuth);
  tauriCoreFactory.mockReturnValue(rustCore);
  tauriRestore.mockResolvedValue({ ok: true, value: undefined });
});

describe('createRuntime', () => {
  it('defaults to the JS engine without the flag', () => {
    const runtime = createRuntime({ storage: createStorage() });

    expect(runtime.engine).toBe('js');
    expect(runtime.auth).toBe(jsAuth);
    expect(jsAuthFactory).toHaveBeenCalledTimes(1);
    expect(tauriAuthFactory).not.toHaveBeenCalled();
  });

  it('builds one JS core through the JS adapter', async () => {
    const runtime = createRuntime({ engine: 'js', storage: createStorage() });

    const core = await runtime.initClient(session);

    expect(core).toBe(jsCore);
    expect(jsCoreFactory).toHaveBeenCalledTimes(1);
    expect(jsCoreFactory.mock.calls[0]?.[0]).toEqual(session);
    expect(tauriCoreFactory).not.toHaveBeenCalled();
    expect(tauriRestore).not.toHaveBeenCalled();
  });

  it('builds one Tauri core through the Rust adapter in a dev build', async () => {
    const storage = createStorage();
    const transport = createTransport();
    const runtime = createRuntime({ engine: 'rust', storage, transport });

    expect(runtime.engine).toBe('rust');
    expect(runtime.auth).toBe(rustAuth);

    const core = await runtime.initClient(session);

    expect(core).toBe(rustCore);
    expect(tauriCoreFactory).toHaveBeenCalledTimes(1);
    expect(tauriCoreFactory.mock.calls[0]?.[0]).toBe(transport);
    expect(tauriRestore).toHaveBeenCalledTimes(1);
    expect(tauriRestore.mock.calls[0]?.[0]).toBe(transport);
    expect(tauriRestore.mock.calls[0]?.[1]).toEqual(session);
    expect(jsCoreFactory).not.toHaveBeenCalled();
    expect(jsAuthFactory).not.toHaveBeenCalled();
  });

  it('rejects the rust engine in a production build before creating adapters', () => {
    expect(() => createRuntime({ engine: 'rust', prod: true, storage: createStorage() })).toThrow(
      CoreEngineConfigError
    );

    expect(jsAuthFactory).not.toHaveBeenCalled();
    expect(tauriAuthFactory).not.toHaveBeenCalled();
    expect(jsCoreFactory).not.toHaveBeenCalled();
    expect(tauriCoreFactory).not.toHaveBeenCalled();
  });

  it('rejects an unknown engine value', () => {
    expect(() => createRuntime({ engine: 'wasm', storage: createStorage() })).toThrow(
      CoreEngineConfigError
    );
    expect(jsAuthFactory).not.toHaveBeenCalled();
    expect(tauriAuthFactory).not.toHaveBeenCalled();
  });

  it('wires the session store of the active engine', () => {
    const jsRuntime = createRuntime({ engine: 'js', storage: createStorage() });
    const rustRuntime = createRuntime({
      engine: 'rust',
      storage: createStorage(),
      transport: createTransport(),
    });

    expect(jsRuntime.sessionStore.engine).toBe('js');
    expect(jsRuntime.sessionStore.keys.accessToken).toBe('cinny_access_token');
    expect(rustRuntime.sessionStore.engine).toBe('rust');
    expect(rustRuntime.sessionStore.keys.accessToken).toBe('harrier_rust_access_token');
  });

  it('restores the saved JS session after a reload', async () => {
    const storage = createStorage();
    createRuntime({ engine: 'js', storage }).sessionStore.save(session);

    const reloaded = createRuntime({ engine: 'js', storage });
    const saved = reloaded.sessionStore.read();

    expect(saved).toEqual(session);

    const core = await reloaded.initClient(saved!);

    expect(core).toBe(jsCore);
    expect(jsCoreFactory.mock.calls[0]?.[0]).toEqual(session);
  });

  it('restores the saved Rust session after a reload', async () => {
    const storage = createStorage();
    const transport = createTransport();
    createRuntime({ engine: 'rust', storage, transport }).sessionStore.save(session);

    const reloaded = createRuntime({ engine: 'rust', storage, transport });
    const saved = reloaded.sessionStore.read();

    expect(saved).toEqual(session);

    const core = await reloaded.initClient(saved!);

    expect(core).toBe(rustCore);
    expect(tauriRestore.mock.calls[0]?.[1]).toEqual(session);
    expect(jsCoreFactory).not.toHaveBeenCalled();
  });

  it('keeps one auth instance per runtime', () => {
    const runtime = createRuntime({ engine: 'js', storage: createStorage() });

    expect(runtime.auth).toBe(runtime.auth);
    expect(jsAuthFactory).toHaveBeenCalledTimes(1);
  });
});
