import type { Snapshot, Unsubscribe } from '@harrier/core';
import type { CoreChannel, CoreCommand, CoreTransport, CoreTransportArgs } from '../transport';

export type MockTransportInvocation = {
  readonly command: CoreCommand;
  readonly args: CoreTransportArgs | undefined;
};

export type MockSubscription = {
  readonly channel: CoreChannel;
  readonly args: CoreTransportArgs;
  readonly onSnapshot: (snapshot: Snapshot<unknown>) => void;
  disposed: boolean;
};

export type MockTransport = CoreTransport & {
  readonly invocations: readonly MockTransportInvocation[];
  readonly subscriptions: readonly MockSubscription[];
  onInvoke(command: CoreCommand, handler: (args?: CoreTransportArgs) => unknown): void;
  failInvoke(command: CoreCommand, error: unknown): void;
  /** Delivers a snapshot to every live subscription of the channel. */
  emit(channel: CoreChannel, snapshot: Snapshot<unknown>): void;
  /** Makes the next IPC subscription answer synchronously inside `subscribe`. */
  deliverOnSubscribe(channel: CoreChannel, snapshot: Snapshot<unknown>): void;
  commandedCommands(): readonly CoreCommand[];
};

/**
 * In-memory stand-in for the Tauri IPC bridge.
 *
 * The transport records every command, lets each test define replies and
 * exposes the open subscriptions for refcount assertions.
 */
export function createMockTransport(): MockTransport {
  const invocations: MockTransportInvocation[] = [];
  const handlers = new Map<CoreCommand, (args?: CoreTransportArgs) => unknown>();
  const subscriptions: MockSubscription[] = [];
  const immediate = new Map<CoreChannel, Snapshot<unknown>>();

  const transport: MockTransport = {
    async invoke<T>(command: CoreCommand, args?: CoreTransportArgs): Promise<T> {
      invocations.push({ command, args });
      const handler = handlers.get(command);
      if (!handler) throw new Error(`mock transport: no handler for ${command}`);
      return (await handler(args)) as T;
    },
    subscribe<T>(
      channel: CoreChannel,
      args: CoreTransportArgs,
      onSnapshot: (snapshot: Snapshot<T>) => void
    ): Unsubscribe {
      const subscription: MockSubscription = {
        channel,
        args,
        onSnapshot: onSnapshot as (snapshot: Snapshot<unknown>) => void,
        disposed: false,
      };
      subscriptions.push(subscription);
      const first = immediate.get(channel);
      if (first) onSnapshot(first as Snapshot<T>);
      return () => {
        subscription.disposed = true;
      };
    },
    invocations,
    subscriptions,
    onInvoke(command, handler) {
      handlers.set(command, handler);
    },
    failInvoke(command, error) {
      handlers.set(command, () => Promise.reject(error));
    },
    emit(channel, snapshot) {
      subscriptions
        .filter((subscription) => subscription.channel === channel && !subscription.disposed)
        .forEach((subscription) => subscription.onSnapshot(snapshot));
    },
    deliverOnSubscribe(channel, snapshot) {
      immediate.set(channel, snapshot);
    },
    commandedCommands() {
      return invocations.map((invocation) => invocation.command);
    },
  };

  return transport;
}
