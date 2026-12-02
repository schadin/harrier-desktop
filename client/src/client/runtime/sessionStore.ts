import type { CoreEngine } from './engine';

/**
 * Saved session DTO.
 *
 * The shape matches `MatrixJsSession` and `TauriSession`, so one DTO works for
 * both engines and survives a reload.
 */
export type CoreSession = {
  readonly baseUrl: string;
  readonly accessToken: string;
  readonly userId: string;
  readonly deviceId: string;
};

/** localStorage-compatible storage. Tests pass an in-memory stand-in. */
export type CoreStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** localStorage key of each session field of the active engine. */
export type CoreSessionKeys = {
  readonly baseUrl: string;
  readonly accessToken: string;
  readonly userId: string;
  readonly deviceId: string;
};

/**
 * Session storage of one engine.
 *
 * The store is synchronous: router loaders read the session before the first
 * render. Engines never share keys, so a Rust start cannot see a JS session.
 */
export type CoreSessionStore = {
  readonly engine: CoreEngine;
  readonly keys: CoreSessionKeys;
  read(): CoreSession | undefined;
  save(session: CoreSession): void;
  clear(): void;
};

/** Key prefix of each engine. The JS prefix stays compatible with old builds. */
export const CORE_SESSION_KEY_PREFIX: Record<CoreEngine, string> = {
  js: 'cinny_',
  rust: 'harrier_rust_',
};

/** Builds the session store of `engine` over `storage`. */
export function createCoreSessionStore(
  engine: CoreEngine,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars, no-unused-vars -- заготовка
  storage: CoreStorage = globalThis.localStorage
): CoreSessionStore {
  throw new Error(`runtime: createCoreSessionStore is not implemented (engine: ${engine})`);
}
