import type { AuthOperations, CoreResult } from '@harrier/core';
import { invokeCore, unsupportedTask } from './result';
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
 * Discovery, login flows and both login methods go through IPC. Registration,
 * password reset, SSO and media URLs stay outside the read-only profile and
 * return `unsupported` without touching the bridge.
 */
export function createTauriAuthOperations(transport: CoreTransport): AuthOperations {
  return {
    discover(server) {
      return invokeCore(transport, 'core_discover', { server });
    },
    login(baseUrl, request) {
      return invokeCore(transport, 'core_login', { baseUrl, request });
    },
    loginFlows(baseUrl) {
      return invokeCore(transport, 'core_login_flows', { baseUrl });
    },
    register() {
      return unsupportedTask('auth.register');
    },
    requestEmailToken() {
      return unsupportedTask('auth.requestEmailToken');
    },
    requestRegisterEmailToken() {
      return unsupportedTask('auth.requestRegisterEmailToken');
    },
    setPassword() {
      return unsupportedTask('auth.setPassword');
    },
    ssoUrl() {
      return null;
    },
    mediaUrl() {
      return null;
    },
  };
}

/**
 * Restores a saved Rust session through `core_restore`.
 *
 * A failing reply is a serialized `CoreError` DTO; the adapter converts it
 * into the contract class.
 */
export async function restoreTauriSession(
  transport: CoreTransport,
  session: TauriSession
): Promise<CoreResult<void>> {
  return invokeCore<void>(transport, 'core_restore', { session });
}
