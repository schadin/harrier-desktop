import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { HarrierCore, TimelineSourceView } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { useTimelineSource } from './useTimelineSource';

const sourceView = (eventId: string): TimelineSourceView => ({
  event: {
    original: {
      event_id: eventId,
      sender: '@a',
      type: 'm.room.message',
      content: { msgtype: 'm.text', body: 'x' },
    },
    effective: {
      event_id: eventId,
      sender: '@a',
      type: 'm.room.message',
      content: { msgtype: 'm.text', body: 'x' },
    },
  },
  edits: [],
});

const noop = () => undefined;
const installDocument = () => {
  const fakeWindow: Record<string, unknown> = {
    event: undefined,
    addEventListener: noop,
    removeEventListener: noop,
    HTMLIFrameElement: class {},
    document: undefined,
    getSelection: () => null,
  };
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute: noop }),
    addEventListener: noop,
    removeEventListener: noop,
    documentElement: {},
    activeElement: null,
    defaultView: fakeWindow,
  });
  fakeWindow.document = (globalThis as unknown as { document: unknown }).document;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
};
const createContainer = (): Element => {
  const container: Record<string, unknown> = {
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: {
      addEventListener: noop,
      removeEventListener: noop,
      createElement: () => ({ style: {}, setAttribute: noop }),
    },
    addEventListener: noop,
    removeEventListener: noop,
    appendChild: (child: unknown) => child,
    insertBefore: (child: unknown) => child,
    removeChild: (child: unknown) => child,
    setAttribute: noop,
    removeAttribute: noop,
    style: {},
  };
  return container as unknown as Element;
};

describe('useTimelineSource', () => {
  it('resets source, catches rejection, ignores late result after close', async () => {
    const core = {
      timeline: { source: vi.fn(() => Promise.resolve({ ok: true, value: sourceView('$1') })) },
    } as unknown as HarrierCore;

    let snapshot: { source: TimelineSourceView | null; error: boolean } = {
      source: null,
      error: false,
    };
    function Probe({ open, eventId }: { open: boolean; eventId: string }) {
      snapshot = useTimelineSource(core, '!room', eventId, open);
      return null;
    }

    const container = createContainer();
    installDocument();
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Probe open eventId="$1" />));
      expect(core.timeline.source).toHaveBeenCalledWith('!room', '$1');
      expect(snapshot.source).not.toBeNull();

      // close resets source
      await act(async () => root.render(<Probe open={false} eventId="$1" />));
      expect(snapshot.source).toBeNull();

      // reopen resets then loads
      await act(async () => root.render(<Probe open eventId="$1" />));
      expect(snapshot.source).not.toBeNull();

      // rejection -> error, source reset
      (core.timeline.source as ReturnType<typeof vi.fn>).mockImplementation(() =>
        Promise.reject(new Error('boom'))
      );
      await act(async () => root.render(<Probe open={false} eventId="$1" />));
      await act(async () => root.render(<Probe open eventId="$1" />));
      expect(snapshot.error).toBe(true);
      expect(snapshot.source).toBeNull();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it('ignores late result after unmount', async () => {
    let resolveSource!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      resolveSource = resolve;
    });
    const core = { timeline: { source: vi.fn(() => pending) } } as unknown as HarrierCore;

    let snapshot: { source: TimelineSourceView | null; error: boolean } = {
      source: null,
      error: false,
    };
    function Probe() {
      snapshot = useTimelineSource(core, '!room', '$1', true);
      return null;
    }

    const container = createContainer();
    installDocument();
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Probe />));
      await act(async () => root.unmount());
      await act(async () => {
        resolveSource({ ok: true, value: sourceView('$late') });
      });
      expect(snapshot.source).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
