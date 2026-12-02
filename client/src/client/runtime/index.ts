import type { AuthOperations as CoreAuthOperations, HarrierCore } from '@harrier/core';
import {
  createTauriAuthOperations,
  createTauriCore,
  restoreTauriSession,
  type CoreTransport,
} from '@harrier/core-tauri';
import { createAuthOperations, createMatrixJsCoreFromSession } from '@harrier/core-matrix-js';

import { resolveCoreEngine, type CoreEngine } from './engine';
import {
  createCoreSessionStore,
  type CoreSession,
  type CoreSessionStore,
  type CoreStorage,
} from './sessionStore';
import { createTauriTransport } from './transport';

export * from './engine';
export * from './sessionStore';

/** Auth operations of the active engine. */
export type AuthOperations = CoreAuthOperations;

export type RuntimeOptions = {
  /** Raw `VITE_HARRIER_CORE_ENGINE` value. A missing value means `js`. */
  readonly engine?: string;
  /** Build mode. Defaults to `import.meta.env.PROD`. */
  readonly prod?: boolean;
  /** Session storage. Defaults to `localStorage`. */
  readonly storage?: CoreStorage;
  /** IPC transport of the Rust engine. Defaults to the Tauri bridge. */
  readonly transport?: CoreTransport;
};

/**
 * Composition root of one build.
 *
 * The runtime exposes the auth operations and the session store of exactly one
 * engine. `initClient` restores the saved session through the same engine, so
 * calls of two engines never mix.
 */
export type HarrierRuntime = {
  readonly engine: CoreEngine;
  /** Auth operations of the active engine, created once per runtime. */
  readonly auth: AuthOperations;
  /** Session store of the active engine. */
  readonly sessionStore: CoreSessionStore;
  /** Restores `session` through the active engine. */
  initClient(session: CoreSession): Promise<HarrierCore>;
};

type EngineAdapters = {
  readonly auth: AuthOperations;
  readonly initClient: (session: CoreSession) => Promise<HarrierCore>;
};

/**
 * JS branch. It binds `createAuthOperations` and `createMatrixJsCoreFromSession`
 * from `@harrier/core-matrix-js` to the runtime contract.
 */
const createJsAdapters = (): EngineAdapters => ({
  auth: createAuthOperations(),
  initClient: (session) => createMatrixJsCoreFromSession(session),
});

/**
 * Rust branch. It binds `createTauriAuthOperations`, `createTauriCore` and
 * `restoreTauriSession` from `@harrier/core-tauri` to the runtime contract.
 */
const createRustAdapters = (transport: CoreTransport | undefined): EngineAdapters => {
  const bridge = transport ?? createTauriTransport();
  return {
    auth: createTauriAuthOperations(bridge),
    async initClient(session) {
      const restored = await restoreTauriSession(bridge, session);
      if (!restored.ok) throw restored.error;
      return createTauriCore(bridge);
    },
  };
};

/** Creates the runtime of the build configuration. */
export function createRuntime(options: RuntimeOptions = {}): HarrierRuntime {
  const engine = resolveCoreEngine(options.engine, options.prod);
  const adapters = engine === 'js' ? createJsAdapters() : createRustAdapters(options.transport);
  return {
    engine,
    auth: adapters.auth,
    sessionStore: createCoreSessionStore(engine, options.storage),
    initClient: adapters.initClient,
  };
}

/** Restores a session through the runtime of the build configuration. */
export const initClient = (session: CoreSession): Promise<HarrierCore> =>
  createRuntime().initClient(session);
