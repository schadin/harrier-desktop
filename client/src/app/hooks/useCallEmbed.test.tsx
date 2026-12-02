import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSnapshotStore, type HarrierCore } from '@harrier/core';
import { CoreProvider } from './useCore';

import { CallEmbedRefContextProvider, createCallEmbed, useCallStart } from './useCallEmbed';

vi.hoisted(() => {
  (globalThis as any).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

const setCallEmbed = vi.fn();
vi.mock('jotai', async () => {
  const actual = await vi.importActual<any>('jotai');
  return { ...actual, useSetAtom: () => setCallEmbed };
});
vi.mock('./useTheme', () => ({
  ThemeKind: { Dark: 'dark', Light: 'light' },
  useTheme: () => ({ kind: 'dark' }),
}));
vi.mock('../state/callEmbed', () => ({ callEmbedAtom: Symbol('callEmbedAtom') }));

const makeCore = (calls?: any): HarrierCore =>
  ({
    capabilities: { calls: !!calls },
    calls,
  } as unknown as HarrierCore);

describe('useCallStart/createCallEmbed', () => {
  beforeEach(() => {
    setCallEmbed.mockClear();
  });

  it('createCallEmbed is a plain factory and opens widget with launch params only', () => {
    const dispose = vi.fn();
    const openWidget = vi.fn(() => ({
      ok: true,
      value: {
        roomId: '!r:ex',
        widget: {
          id: 'w',
          creatorUserId: '@u:ex',
          name: 'Call',
          type: 'm.call',
          url: 'https://e',
          waitForIframeLoad: false,
          data: {},
        },
        driver: {},
        feed: createSnapshotStore({ items: [], readMarkers: {} }),
        acknowledgeFeed: vi.fn(),
        dispose,
      },
    }));
    const core = makeCore({
      openWidget,
      session: () => createSnapshotStore(null),
      active: createSnapshotStore([]),
      incoming: createSnapshotStore(null),
      decline: vi.fn(),
      dismissIncoming: vi.fn(),
    });
    const container = {} as any;

    expect(typeof createCallEmbed).toBe('function');
    const launch = {
      roomId: '!r:ex',
      video: true,
      theme: 'dark' as const,
      entryUrl: 'https://origin/public/element-call/index.html',
    };
    try {
      createCallEmbed(core, launch, container, { microphone: false, video: true, sound: false });
    } catch {
      /* expected in node without DOM */
    }
    expect(openWidget).toHaveBeenCalledWith(launch);
  });

  it('useCallStart returns (roomId, pref?) callback and is capability-gated', () => {
    const openWidget = vi.fn(() => ({
      ok: true,
      value: {
        roomId: '!r:ex',
        widget: {
          id: 'w',
          creatorUserId: '@u:ex',
          name: 'Call',
          type: 'm.call',
          url: 'https://e',
          waitForIframeLoad: false,
          data: {},
        },
        driver: {},
        feed: createSnapshotStore({ items: [], readMarkers: {} }),
        acknowledgeFeed: vi.fn(),
        dispose: vi.fn(),
      },
    }));
    const core = makeCore({
      openWidget,
      session: () => createSnapshotStore(null),
      active: createSnapshotStore([]),
      incoming: createSnapshotStore(null),
      decline: vi.fn(),
      dismissIncoming: vi.fn(),
    });

    let captured: any;
    function Probe() {
      captured = useCallStart();
      return null;
    }
    const container = { append() {}, removeChild() {} } as any;
    renderToStaticMarkup(
      <CoreProvider value={core}>
        <CallEmbedRefContextProvider value={{ current: container } as any}>
          <Probe />
        </CallEmbedRefContextProvider>
      </CoreProvider>
    );

    expect(typeof captured).toBe('function');
    expect(captured.length).toBeLessThanOrEqual(2);

    // capability unavailable -> no-op
    setCallEmbed.mockClear();
    openWidget.mockClear();
    const noCalls = makeCore(undefined);
    let captured2: any;
    function Probe2() {
      captured2 = useCallStart();
      return null;
    }
    renderToStaticMarkup(
      <CoreProvider value={noCalls}>
        <CallEmbedRefContextProvider value={{ current: container } as any}>
          <Probe2 />
        </CallEmbedRefContextProvider>
      </CoreProvider>
    );
    captured2('!r:ex', { microphone: true, video: false, sound: true });
    expect(openWidget).not.toHaveBeenCalled();
    expect(setCallEmbed).not.toHaveBeenCalled();
  });
});
