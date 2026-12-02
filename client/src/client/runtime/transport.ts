import type { Snapshot, Unsubscribe } from '@harrier/core';
import type {
  CoreChannel,
  CoreCommand,
  CoreTransport,
  CoreTransportArgs,
} from '@harrier/core-tauri';
import { Channel, invoke } from '@tauri-apps/api/core';

/**
 * Tauri bridge of the Rust engine.
 *
 * Commands carry the request arguments. Channels carry full snapshots: the
 * first message is the current snapshot, the next messages are newer
 * revisions.
 */
export function createTauriTransport(): CoreTransport {
  return {
    invoke<T>(command: CoreCommand, args?: CoreTransportArgs): Promise<T> {
      return invoke<T>(command, args);
    },
    subscribe<T>(
      channel: CoreChannel,
      args: CoreTransportArgs,
      onSnapshot: (snapshot: Snapshot<T>) => void
    ): Unsubscribe {
      const stream = new Channel<Snapshot<T>>();
      stream.onmessage = onSnapshot;
      invoke('core_subscribe', { channel, args, stream }).catch(() => undefined);

      return () => {
        invoke('core_unsubscribe', { channel, args }).catch(() => undefined);
      };
    },
  };
}
