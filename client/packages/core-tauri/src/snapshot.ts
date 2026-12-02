import {
  createSnapshotStore,
  type Snapshot,
  type SnapshotStore,
  type Unsubscribe,
} from '@harrier/core';
import type { CoreChannel, CoreTransport, CoreTransportArgs } from './transport';

export type RemoteSnapshotStore<T> = SnapshotStore<T> & {
  /** Resolves when the Channel delivered its first snapshot. */
  whenReady(): Promise<void>;
};

/**
 * Local store backed by one Tauri Channel.
 *
 * Until the first IPC snapshot arrives the store keeps `initial`. The first
 * local subscriber opens the IPC subscription, the last one closes it.
 *
 * Remote revisions are authoritative: the store adopts the revision from the
 * Channel and ignores snapshots that are older than the last accepted one.
 * Values go through `createSnapshotStore` to keep structural sharing.
 */
export function createRemoteSnapshotStore<T>(
  transport: CoreTransport,
  channel: CoreChannel,
  args: CoreTransportArgs,
  initial: T
): RemoteSnapshotStore<T> {
  const shared = createSnapshotStore(initial);
  const localListeners = new Set<() => void>();
  const readyWaiters: Array<() => void> = [];

  let current: Snapshot<T> = shared.getSnapshot();
  let lastRevision = current.revision;
  let received = false;
  let ready = false;
  let ipcUnsubscribe: Unsubscribe | null = null;
  let opening = false;
  let closeRequested = false;

  const markReady = () => {
    if (ready) return;
    ready = true;
    readyWaiters.splice(0).forEach((resolve) => resolve());
  };

  const acceptSnapshot = (snapshot: Snapshot<T>) => {
    if (received && snapshot.revision <= lastRevision) return;
    received = true;
    lastRevision = snapshot.revision;

    shared.publish(snapshot.value);
    current = Object.freeze({ revision: snapshot.revision, value: shared.getSnapshot().value });

    localListeners.forEach((listener) => listener());
    markReady();
  };

  const closeIpc = () => {
    if (opening) {
      closeRequested = true;
      return;
    }
    if (!ipcUnsubscribe) return;
    const unsubscribe = ipcUnsubscribe;
    ipcUnsubscribe = null;
    unsubscribe();
  };

  const openIpc = () => {
    opening = true;
    const unsubscribe = transport.subscribe<T>(channel, args, acceptSnapshot);
    opening = false;
    ipcUnsubscribe = unsubscribe;

    if (closeRequested) {
      closeRequested = false;
      closeIpc();
    }
  };

  return {
    getSnapshot: () => current,
    subscribe(listener) {
      const entry = () => listener();
      localListeners.add(entry);
      if (localListeners.size === 1) openIpc();

      return () => {
        if (!localListeners.delete(entry)) return;
        if (localListeners.size === 0) closeIpc();
      };
    },
    whenReady() {
      if (ready) return Promise.resolve();
      return new Promise<void>((resolve) => {
        readyWaiters.push(resolve);
      });
    },
  };
}
