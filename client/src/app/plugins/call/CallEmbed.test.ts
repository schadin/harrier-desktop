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

  it('retries rejected item on ready and iframe load', async () => {
    const { session, feedStore } = makeSession([makeFeedItem('c')]);
    const feedEvent = vi.fn(async (): Promise<void> => {
      throw new Error('nope');
    });
    const on = vi.fn();
    const off = vi.fn();

    vi.doMock('matrix-widget-api', () => {
      class Widget {
        url: string;

        constructor(opts: { url: string }) {
          this.url = opts.url;
        }
      }
      class ClientWidgetApi {
        feedEvent = feedEvent;

        feedStateUpdate = vi.fn(async () => undefined);

        feedToDevice = vi.fn(async () => undefined);

        setViewedRoomId = vi.fn();

        stop = vi.fn();

        on = on;

        off = off;

        transport = { send: vi.fn(async () => undefined) };
      }
      return { Widget, ClientWidgetApi, WidgetApiToWidgetAction: { ThemeChange: 'theme' } };
    });
    vi.doMock('./WidgetDriverAdapter', () => ({ WidgetDriverAdapter: class {} }));

    const { CallEmbed } = await import('./CallEmbed');
    const container = new FakeContainer() as any;
    const embed = new CallEmbed('!r:ex' as any, session, container);
    await flush();
    expect(session.acknowledgeFeed).not.toHaveBeenCalledWith(['c']);

    feedEvent.mockImplementation(async () => undefined);
    const readyCall = on.mock.calls.find((c: unknown[]) => c[0] === 'ready');
    expect(readyCall).toBeTruthy();
    readyCall![1]();
    await flush();
    expect(session.acknowledgeFeed).toHaveBeenCalledWith(['c']);

    // iframe load retry path
    session.acknowledgeFeed = vi.fn();
    feedEvent.mockReset();
    feedEvent.mockImplementationOnce(async () => {
      throw new Error('nope2');
    });
    feedStore.publish({ items: [makeFeedItem('d')], readMarkers: { '!r:ex': '$r2' } as any });
    await flush();
    expect(session.acknowledgeFeed).not.toHaveBeenCalledWith(['d']);
    feedEvent.mockImplementation(async () => undefined);
    (embed.iframe as any).onload?.();
    await flush();
    expect(session.acknowledgeFeed).toHaveBeenCalledWith(['d']);
  });

  it('does not ack late resolve or reject after dispose', async () => {
    let resolveFeed: (() => void) | undefined;
    let rejectFeed: ((e: unknown) => void) | undefined;
    const feedEvent = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          resolveFeed = resolve;
          rejectFeed = reject;
        })
    );
    const { session } = makeSession([makeFeedItem('x'), makeFeedItem('y')]);

    vi.doMock('matrix-widget-api', () => {
      class Widget {
        url: string;

        constructor(opts: { url: string }) {
          this.url = opts.url;
        }
      }
      class ClientWidgetApi {
        feedEvent = feedEvent;

        feedStateUpdate = vi.fn(async () => undefined);

        feedToDevice = vi.fn(async () => undefined);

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

    embed.dispose();
    resolveFeed?.();
    rejectFeed?.(new Error('late'));
    await flush();
    expect(session.acknowledgeFeed).not.toHaveBeenCalled();
  });

  it('maps to-device feed item to widget-api shape', async () => {
    const feedToDevice = vi.fn(async () => undefined);
    const { session } = makeSession([
      {
        key: 'td1',
        kind: 'to-device',
        event: { sender: '@u:ex', type: 'm.to', content: { k: 'v' } },
        encrypted: true,
        decryption: 'decrypted',
      } as any,
    ]);

    vi.doMock('matrix-widget-api', () => {
      class Widget {
        url: string;

        constructor(opts: { url: string }) {
          this.url = opts.url;
        }
      }
      class ClientWidgetApi {
        feedEvent = vi.fn(async () => undefined);

        feedStateUpdate = vi.fn(async () => undefined);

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
    expect(embed.roomId).toBe('!r:ex');
    await flush();
    expect(feedToDevice).toHaveBeenCalledWith(
      { sender: '@u:ex', type: 'm.to', content: { k: 'v' } },
      true
    );
    expect(session.acknowledgeFeed).toHaveBeenCalledWith(['td1']);
  });
});
