import { describe, expect, it } from 'vitest';
import { CORE_CHANNELS, CORE_COMMANDS } from './transport';

describe('IPC command contract', () => {
  it('declares the phase 1 command set', () => {
    expect(CORE_COMMANDS).toEqual([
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
    ]);
  });

  it('declares one channel per snapshot store', () => {
    expect(CORE_CHANNELS).toEqual(['core:sync', 'core:rooms', 'core:room', 'core:timeline']);
  });
});
