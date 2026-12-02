import type { Snapshot, Unsubscribe } from '@harrier/core';

/**
 * IPC contract between `@harrier/core-tauri` and the Rust Tauri commands.
 *
 * Phase 1 exposes read-only operations plus the session lifecycle. Write
 * operations have no command: the adapter answers `unsupported` locally.
 */
export const CORE_COMMANDS = [
  'core_discover',
  'core_login',
  'core_login_flows',
  'core_restore',
  'core_start',
  'core_stop',
  'core_retry_sync',
  'core_logout',
  'core_room_list',
  'core_room',
  'core_timeline',
  'core_paginate_backward',
  'core_subscribe',
  'core_unsubscribe',
] as const;

export type CoreCommand = typeof CORE_COMMANDS[number];

/**
 * Tauri Channel names. Each channel carries full snapshots of one store.
 */
export const CORE_CHANNELS = ['core:sync', 'core:rooms', 'core:room', 'core:timeline'] as const;

export type CoreChannel = typeof CORE_CHANNELS[number];

export type CoreTransportArgs = Readonly<Record<string, unknown>>;

/**
 * Serialized `CoreError` from Rust (`core::error::CoreError`).
 *
 * The adapter converts this plain DTO into the `CoreError` class.
 */
export type CoreErrorDto = {
  readonly code: string;
  readonly message: string;
  readonly retryable?: boolean;
  readonly httpStatus?: number;
  readonly errcode?: string;
  readonly retryAfterMs?: number;
  readonly data?: unknown;
};

export type CoreTransport = {
  /** Runs one Tauri command. Rejects with `CoreErrorDto` on Rust errors. */
  invoke<T>(command: CoreCommand, args?: CoreTransportArgs): Promise<T>;
  /**
   * Opens one Tauri Channel. The first callback receives the current snapshot,
   * the next callbacks receive newer revisions only.
   */
  subscribe<T>(
    channel: CoreChannel,
    args: CoreTransportArgs,
    onSnapshot: (snapshot: Snapshot<T>) => void
  ): Unsubscribe;
};
