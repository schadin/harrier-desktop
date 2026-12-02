import type { CoreCapabilities, HarrierCore } from '@harrier/core';
import type { CoreTransport } from './transport';

/**
 * Rust capabilities extend the JS contract with `readOnly`.
 *
 * The JS engine reports `readOnly: false`, the Rust engine reports `true`.
 */
export type TauriCoreCapabilities = CoreCapabilities & {
  readonly readOnly: boolean;
};

export type TauriCore = Omit<HarrierCore, 'capabilities'> & {
  readonly capabilities: TauriCoreCapabilities;
};

/**
 * Builds the full read-only `HarrierCore` over IPC.
 *
 * TODO(8.5, 8.6, 8.8, 8.9):
 * - sync, rooms and room stores through `createRemoteSnapshotStore`;
 * - timeline stores and `paginateBackward` after the initial snapshot;
 * - safe initial snapshots for every store the UI mounts;
 * - `unsupported` for write operations and reads outside the profile.
 */
export function createTauriCore(transport: CoreTransport): TauriCore {
  throw new Error(`@harrier/core-tauri: createTauriCore is not implemented (${typeof transport})`);
}
