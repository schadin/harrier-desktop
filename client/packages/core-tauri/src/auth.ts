import type { AuthOperations, CoreResult } from '@harrier/core';
import type { CoreTransport } from './transport';

export type TauriSession = {
  readonly baseUrl: string;
  readonly accessToken: string;
  readonly userId: string;
  readonly deviceId: string;
};

/**
 * Auth operations of the Rust engine.
 *
 * TODO(8.2): implement discover, login, loginFlows. Registration, password
 * reset, SSO and media URLs stay outside the read-only profile and return
 * `unsupported`.
 */
export function createTauriAuthOperations(transport: CoreTransport): AuthOperations {
  throw new Error(
    `@harrier/core-tauri: createTauriAuthOperations is not implemented (${typeof transport})`
  );
}

/**
 * Restores a saved Rust session through `core_restore`.
 *
 * TODO(8.3): send the session DTO and map a failing reply into `CoreError`.
 */
export function restoreTauriSession(
  transport: CoreTransport,
  session: TauriSession
): Promise<CoreResult<void>> {
  throw new Error(
    `@harrier/core-tauri: restoreTauriSession is not implemented (${
      session.userId
    }, ${typeof transport})`
  );
}
