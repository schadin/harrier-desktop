import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getDefaultStore } from 'jotai';
import { createSnapshotStore, type HarrierCore, type SessionView } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CoreProvider } from '../../hooks/useCore';
import { MessageStatus } from './MessageStatus';
import { mDirectAtom } from '../../state/mDirectList';
import { getSettings, settingsAtom } from '../../state/settings';

vi.hoisted(() => {
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

const coreWithSession = (userId: string): HarrierCore =>
  ({
    auth: {
      session: createSnapshotStore<SessionView | null>({ userId, deviceId: 'd', ready: true }),
    },
  } as unknown as HarrierCore);

describe('MessageStatus read-receipt union', () => {
  it('own sent message with readBy renders read receipt', () => {
    const store = getDefaultStore();
    store.set(mDirectAtom, { type: 'INITIALIZE', rooms: new Set<string>() });
    store.set(settingsAtom, {
      ...getSettings(),
      roomReadReceipts: 'checkmark',
      directReadReceipts: 'checkmark',
    });
    const html = renderToStaticMarkup(
      <CoreProvider value={coreWithSession('@me:example.org')}>
        <MessageStatus
          roomId="!room"
          sender="@me:example.org"
          status="sent"
          readBy={['@other:example.org']}
        />
      </CoreProvider>
    );
    expect(html).not.toBe('');
  });

  it('non-own message returns null', () => {
    const html = renderToStaticMarkup(
      <CoreProvider value={coreWithSession('@me:example.org')}>
        <MessageStatus roomId="!room" sender="@other:example.org" status="sent" readBy={['@me']} />
      </CoreProvider>
    );
    expect(html).toBe('');
  });
});
