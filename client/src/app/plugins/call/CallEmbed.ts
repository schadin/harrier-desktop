import { ClientWidgetApi, IRoomEvent, Widget, WidgetApiToWidgetAction } from 'matrix-widget-api';
import type { CallWidgetFeedItem, CallWidgetSession, RoomId } from '@harrier/core';
import { CallControl } from './CallControl';
import { CallControlState } from './CallControlState';
import { WidgetDriverAdapter } from './WidgetDriverAdapter';
import { toWidgetRoomEvent, toWidgetToDeviceEvent } from './widgetEventMapper';
import { ElementWidgetActions, type ElementMediaStateDetail } from './types';

export class CallEmbed {
  public readonly call: ClientWidgetApi;

  public readonly iframe: HTMLIFrameElement;

  public readonly control: CallControl;

  public joined = false;

  private disposed = false;

  private readonly feedKeys = new Set<string>();

  private readonly disposables: Array<() => void> = [];

  static getIframe(url: string): HTMLIFrameElement {
    const iframe = document.createElement('iframe');

    iframe.title = 'Call Embed';
    iframe.setAttribute(
      'sandbox',
      'allow-forms allow-scripts allow-same-origin allow-popups allow-modals allow-downloads'
    );
    iframe.allow = 'microphone; camera; display-capture; autoplay; clipboard-write;';
    iframe.src = url;

    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = 'none';

    return iframe;
  }

  constructor(
    public readonly roomId: RoomId,
    private readonly widgetSession: CallWidgetSession,
    private readonly container: HTMLElement,
    initialControlState?: CallControlState
  ) {
    this.iframe = CallEmbed.getIframe(widgetSession.widget.url);
    this.container.append(this.iframe);

    const widget = new Widget(widgetSession.widget as any);
    this.call = new ClientWidgetApi(
      widget,
      this.iframe,
      new WidgetDriverAdapter(widgetSession.driver)
    );

    const controlState = initialControlState ?? new CallControlState(true, false, true);
    this.control = new CallControl(controlState, this.call, this.iframe);
    this.control.startObserving();

    this.iframe.onload = () => {
      if (this.disposed) return;
      this.control.startObserving();
      this.flushFeed();
    };

    let initialMediaEvent = true;
    this.disposables.push(
      this.listenAction<ElementMediaStateDetail>(ElementWidgetActions.DeviceMute, (evt) => {
        if (initialMediaEvent) {
          initialMediaEvent = false;
          this.control.applyState();
          return;
        }
        this.control.onMediaState(evt);
      })
    );

    this.call.setViewedRoomId(this.roomId);
    this.disposables.push(this.listenAction(ElementWidgetActions.JoinCall, this.onCallJoined));
    this.disposables.push(this.listenEvent('ready', this.handleReady));

    this.disposables.push(this.widgetSession.feed.subscribe(this.onFeedUpdate));
    this.flushFeed();
  }

  get document(): Document | undefined {
    return this.iframe.contentDocument ?? this.iframe.contentWindow?.document;
  }

  public setTheme(theme: 'light' | 'dark') {
    return this.call.transport.send(WidgetApiToWidgetAction.ThemeChange, {
      name: theme,
    });
  }

  public hangup() {
    return this.call.transport.send(ElementWidgetActions.HangupCall, {});
  }

  public onPreparing(callback: () => void) {
    return this.listenEvent('preparing', callback);
  }

  public onPreparingError(callback: (error: unknown) => void) {
    return this.listenEvent('error:preparing', callback);
  }

  public onReady(callback: () => void) {
    return this.listenEvent('ready', callback);
  }

  public onCapabilitiesNotified(callback: () => void) {
    return this.listenEvent('capabilitiesNotified', callback);
  }

  private readonly onCallJoined = (): void => {
    this.joined = true;
  };

  private readonly handleReady = (): void => {
    if (this.disposed) return;
    this.flushFeed();
  };

  private readonly onFeedUpdate = (): void => {
    this.flushFeed();
  };

  private flushFeed(): void {
    if (this.disposed) return;

    const { items } = this.widgetSession.feed.getSnapshot().value;
    const currentKeys = new Set(items.map((item) => item.key));

    Array.from(this.feedKeys).forEach((key) => {
      if (!currentKeys.has(key)) this.feedKeys.delete(key);
    });

    items.forEach((item) => {
      if (this.feedKeys.has(item.key)) return;
      this.feedKeys.add(item.key);

      this.sendFeedItem(item).then(
        () => {
          if (this.disposed) return;
          this.widgetSession.acknowledgeFeed([item.key]);
        },
        () => {
          if (this.disposed) return;
          this.feedKeys.delete(item.key);
        }
      );
    });
  }

  private async sendFeedItem(item: CallWidgetFeedItem): Promise<void> {
    switch (item.kind) {
      case 'timeline':
        await this.call.feedEvent(toWidgetRoomEvent(item.event) as IRoomEvent);
        return;
      case 'state':
        await this.call.feedStateUpdate(toWidgetRoomEvent(item.event) as IRoomEvent);
        return;
      case 'to-device':
        await this.call.feedToDevice(toWidgetToDeviceEvent(item.event) as any, item.encrypted);
        // eslint-disable-next-line no-useless-return
        return;
      default:
        // eslint-disable-next-line no-useless-return
        return;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.disposables.forEach((dispose) => dispose());
    this.disposables.length = 0;

    this.call.stop();
    if (this.iframe.parentNode === this.container) {
      this.container.removeChild(this.iframe);
    }
    this.iframe.onload = null;
    this.control.dispose();
    this.widgetSession.dispose();

    this.feedKeys.clear();
  }

  public listenAction<T>(type: string, callback: (event: CustomEvent<T>) => void) {
    return this.listenEvent(`action:${type}`, callback);
  }

  public listenEvent<T>(type: string, callback: (event: T) => void) {
    this.call.on(type, callback as any);
    return () => {
      this.call.off(type, callback as any);
    };
  }
}
