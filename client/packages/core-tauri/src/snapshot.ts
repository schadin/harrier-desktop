import type { SnapshotStore } from '@harrier/core';
import type { CoreChannel, CoreTransport, CoreTransportArgs } from './transport';

/**
 * Local store backed by one Tauri Channel.
 *
 * Until the first IPC snapshot arrives the store keeps `initial`. The first
 * local subscriber opens the IPC subscription, the last one closes it.
 *
 * TODO(8.4, 8.7):
 * - accept newer revisions only and ignore stale ones;
 * - publish through `createSnapshotStore` to keep structural sharing;
 * - subscribe lazily on the first listener and unsubscribe on the last one.
 */
export function createRemoteSnapshotStore<T>(
  transport: CoreTransport,
  channel: CoreChannel,
  args: CoreTransportArgs,
  initial: T
): SnapshotStore<T> {
  throw new Error(
    `@harrier/core-tauri: remote snapshot store is not implemented (${channel}, ${JSON.stringify(
      args
    )}, ${JSON.stringify(initial)})`
  );
}
