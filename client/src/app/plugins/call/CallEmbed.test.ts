/* eslint-disable max-classes-per-file */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSnapshotStore,
  type CallWidgetFeedItem,
  type CallWidgetFeedView,
  type CallWidgetSession,
  type RoomId,
} from '@harrier/core';

class FakeMutationObserver {
  observe = vi.fn();

  disconnect = vi.fn();

  takeRecords = vi.fn(() => []);
}

class FakeIframe {
  title = '';

  src = '';

  style: Record<string, string> = {};

  contentDocument: unknown = undefined;

  contentWindow: { document?: unknown } | undefined = undefined;

  onload: null | (() => void) = null;

  parentNode: unknown = null;

  private attrs = new Map<string, string>();

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }

  getAttribute(name: string) {
    return this.attrs.get(name);
  }

  allow = '';
}

class FakeContainer {
  children: FakeIframe[] = [];

  append(child: FakeIframe) {
    // eslint-disable-next-line no-param-reassign
    (child as any).parentNode = this;
    this.children.push(child);
  }

  removeChild(child: FakeIframe) {
    // eslint-disable-next-line no-param-reassign
    (child as any).parentNode = null;
    this.children = this.children.filter((c) => c !== child);
  }
}

const makeFeedItem = (
  key: string,
  kind: CallWidgetFeedItem['kind'] = 'timeline'
): CallWidgetFeedItem => {
  if (kind === 'to-device') {
    return {
      key,
      kind,
      event: { sender: '@u:ex', type: 'm.to', content: {} },
      encrypted: false,
      decryption: 'clear',
    };
  }
  return {
    key,
    kind,
    event: {
      eventId: `$${key}`,
      roomId: '!r:ex',
      sender: '@u:ex',
      type: 'm.room.message',
      content: {},
      timestamp: 1,
      ...(kind === 'state' ? { stateKey: '' } : {}),
    },
    ...(kind === 'timeline' ? { encrypted: false, decryption: 'clear' as const } : {}),
  } as CallWidgetFeedItem;
};

const makeSession = (initial: CallWidgetFeedItem[] = []) => {
  const feedStore = createSnapshotStore<CallWidgetFeedView>({ items: initial, readMarkers: {} });
  const session: CallWidgetSession = {
    roomId: '!r:ex' as RoomId,
    widget: {
      id: 'call-embed',
      creatorUserId: '@u:ex',
      name: 'Call',
      type: 'm.call',
      url: 'https://call.example/widget',
      waitForIframeLoad: false,
      data: {},
    },
    driver: {} as any,
    feed: feedStore,
    acknowledgeFeed: vi.fn(),
    dispose: vi.fn(),
  };
  return { session, feedStore };
};

const flush = async () => {
  for (let i = 0; i < 10; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
};

describe('CallEmbed feed bridge', () => {
  const originalDocument = globalThis.document;
  const originalMutationObserver = globalThis.MutationObserver;

  beforeEach(() => {
    vi.resetModules();
    (globalThis as any).document = { createElement: () => new FakeIframe() };
    (globalThis as any).MutationObserver = FakeMutationObserver;
  });

  afterEach(() => {
    (globalThis as any).document = originalDocument;
    (globalThis as any).MutationObserver = originalMutationObserver;
  });

  it('sends each feed item once, acks only after success, retries rejected items, and disposes idempotently', async () => {
    const { session, feedStore } = makeSession([makeFeedItem('a'), makeFeedItem('b')]);
    const feedEvent = vi.fn(async () => undefined);
    const feedStateUpdate = vi.fn(async () => undefined);
    const feedToDevice = vi.fn(async () => undefined);

    vi.doMock('matrix-widget-api', () => {
      class Widget {
        url: string;

        constructor(opts: { url: string }) {
          this.url = opts.url;
        }
      }
      class ClientWidgetApi {
        feedEvent = feedEvent;

        feedStateUpdate = feedStateUpdate;

        feedToDevice = feedToDevice;

        setViewedRoomId = vi.fn();

        stop = vi.fn();

        on = vi.fn();

        off = vi.fn();

        transport = { send: vi.fn(async () => undefined) };
      }
      return { Widget, ClientWidgetApi, WidgetApiToWidgetAction: { ThemeChange: 'theme' } };
    });
    vi.doMock('./WidgetDriverAdapter', () => ({ WidgetDriverAdapter: class {} }));

    const { CallEmbed } = await import('./CallEmbed');
    const container = new FakeContainer() as any;
    const embed = new CallEmbed('!r:ex' as any, session, container);

    await flush();
    expect(feedEvent).toHaveBeenCalledTimes(2);
    expect(session.acknowledgeFeed).toHaveBeenCalledWith(['a']);
    expect(session.acknowledgeFeed).toHaveBeenCalledWith(['b']);

    // reject c, then retry on next snapshot
    feedEvent.mockImplementationOnce(async () => {
      throw new Error('nope');
    });
    feedStore.publish({ items: [makeFeedItem('c')], readMarkers: {} });
    await flush();
    expect(session.acknowledgeFeed).not.toHaveBeenCalledWith(['c']);

    feedEvent.mockImplementation(async () => undefined);
    feedStore.publish({ items: [makeFeedItem('c')], readMarkers: { '!r:ex': '$retry' } as any });
    await flush();
    expect(feedEvent).toHaveBeenCalledTimes(4);
    expect(session.acknowledgeFeed).toHaveBeenCalledWith(['c']);

    embed.dispose();
    embed.dispose();
    expect(session.dispose).toHaveBeenCalledTimes(1);
  });
});
