/* eslint-disable max-classes-per-file */
import {
  CoreError,
  type CallWidgetDelayedSendResult,
  type CallWidgetDriverPort,
  type CallWidgetErrorView,
  type CallWidgetMatrixErrorView,
  type CallWidgetOpenIdUpdate,
  type CallWidgetRelationsView,
  type CallWidgetRoomEventView,
  type CallWidgetSendResult,
  type CallWidgetUserDirectoryView,
  type CoreResult,
  type JsonObject,
  type RoomId,
  type EventId,
  type UserId,
} from '@harrier/core';
import {
  Direction,
  EventType,
  MatrixError,
  type IContent,
  type MatrixClient,
  type MatrixEvent,
  type SendDelayedEventResponse,
  type StateEvents,
  type TimelineEvents,
} from 'matrix-js-sdk';
import {
  type Capability,
  type IGetMediaConfigResult,
  type IOpenIDUpdate,
  type IReadEventRelationsResult,
  type IRoomEvent,
  type ISearchUserDirectoryResult,
  type ISendDelayedEventDetails,
  type ISendEventDetails,
  OpenIDRequestState,
  SimpleObservable,
  WidgetDriver,
  type IWidgetApiErrorResponseDataDetails,
} from 'matrix-widget-api';
import { normalizeMatrixError } from '../error';
import { toPlainJsonObject } from '../plain';
import { getCallCapabilities } from './capabilities';

const ok = <T>(value: T): CoreResult<T> => ({ ok: true, value });
const err = (error: CoreError): CoreResult<never> => ({ ok: false, error });

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'set-cookie', 'proxy-authorization']);

const sanitizeUrl = (raw: string): string => {
  try {
    const url = new URL(raw);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
};

const sanitizeHeaders = (value: unknown): Readonly<Record<string, string>> => {
  if (!isPlainRecord(value)) return {};
  const out: Record<string, string> = {};
  Object.entries(value).forEach(([key, headerValue]) => {
    if (SENSITIVE_HEADERS.has(key.toLowerCase())) return;
    if (typeof headerValue === 'string') out[key] = headerValue;
  });
  return out;
};

const toWidgetMatrixError = (error: unknown): CallWidgetMatrixErrorView | undefined => {
  if (!(error instanceof MatrixError)) return undefined;
  const raw = (
    error as MatrixError & { asWidgetApiErrorData?: () => unknown }
  ).asWidgetApiErrorData?.();
  if (!isPlainRecord(raw)) return undefined;
  const httpStatus = typeof raw.http_status === 'number' ? raw.http_status : error.httpStatus ?? 0;
  const response = toPlainJsonObject(raw.response);
  return {
    httpStatus,
    httpHeaders: sanitizeHeaders(raw.http_headers),
    url: sanitizeUrl(typeof raw.url === 'string' ? raw.url : error.url ?? ''),
    response,
  };
};

const attachWidgetData = (error: CoreError, cause: unknown): CoreError => {
  const widgetMatrix = toWidgetMatrixError(cause);
  if (!widgetMatrix) return error;
  const data: JsonObject = {
    ...(isPlainRecord(error.data) ? (toPlainJsonObject(error.data) as JsonObject) : {}),
    widget: { matrixApiError: widgetMatrix } as unknown as JsonObject,
  };
  return new CoreError(
    error.code,
    error.message,
    error.retryable,
    error.httpStatus,
    error.errcode,
    data,
    error.retryAfterMs
  );
};

const normalizeDriverError = (cause: unknown): CoreError => {
  const normalized = normalizeMatrixError(cause);
  return attachWidgetData(normalized, cause);
};

const toRoomEventView = (event: MatrixEvent): CallWidgetRoomEventView => {
  const effective = event.getEffectiveEvent();
  const content = toPlainJsonObject(effective.content);
  const unsignedRaw = (effective as { unsigned?: unknown }).unsigned;
  const { state_key: stateKey } = effective as { state_key?: unknown };
  const roomId = (effective as { room_id?: unknown }).room_id ?? event.getRoomId() ?? '';
  const ts = (effective as { origin_server_ts?: unknown }).origin_server_ts;
  return {
    eventId: event.getId() ?? '',
    roomId: typeof roomId === 'string' ? roomId : '',
    sender: event.getSender() ?? '',
    type:
      typeof (effective as { type?: unknown }).type === 'string'
        ? (effective as { type: string }).type
        : event.getType(),
    content,
    timestamp: typeof ts === 'number' && Number.isFinite(ts) ? ts : event.getTs(),
    ...(typeof stateKey === 'string' ? { stateKey } : {}),
    ...(unsignedRaw !== undefined ? { unsigned: toPlainJsonObject(unsignedRaw) } : {}),
  };
};

const toWidgetErrorView = (error: CoreError): CallWidgetErrorView | undefined => {
  const { data } = error;
  if (!isPlainRecord(data)) return undefined;
  const { widget } = data;
  if (!isPlainRecord(widget)) return undefined;
  const matrix = widget.matrixApiError;
  if (!isPlainRecord(matrix)) return undefined;
  const httpStatus = typeof matrix.httpStatus === 'number' ? matrix.httpStatus : undefined;
  const url = typeof matrix.url === 'string' ? matrix.url : undefined;
  const response = toPlainJsonObject(matrix.response);
  const httpHeaders = sanitizeHeaders(matrix.httpHeaders);
  if (httpStatus === undefined || url === undefined) return undefined;
  return { matrixApiError: { httpStatus, httpHeaders, url, response } };
};

export class MatrixCallWidgetDriverPort implements CallWidgetDriverPort {
  private readonly mx: MatrixClient;

  private readonly inRoomId: string;

  private readonly allowedCapabilities: Set<string>;

  constructor(mx: MatrixClient, inRoomId: string) {
    this.mx = mx;
    this.inRoomId = inRoomId;
    const userId = mx.getSafeUserId();
    const deviceId = mx.getDeviceId();
    this.allowedCapabilities = getCallCapabilities(inRoomId, userId, deviceId ?? '');
  }

  async validateCapabilities(requested: ReadonlySet<string>): Promise<CoreResult<Set<string>>> {
    try {
      const allow = Array.from(requested).filter((cap) => this.allowedCapabilities.has(cap));
      return ok(new Set(allow));
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async sendEvent(
    eventType: string,
    content: JsonObject,
    stateKey: string | null = null,
    targetRoomId: string | null = null
  ): Promise<CoreResult<CallWidgetSendResult>> {
    try {
      const roomId = targetRoomId || this.inRoomId;
      let r: { event_id: string } | null;
      if (typeof stateKey === 'string') {
        r = await this.mx.sendStateEvent(
          roomId,
          eventType as keyof StateEvents,
          content as StateEvents[keyof StateEvents],
          stateKey
        );
      } else if (eventType === EventType.RoomRedaction) {
        const { redacts } = content as { redacts?: unknown };
        r = await this.mx.redactEvent(roomId, typeof redacts === 'string' ? redacts : '');
      } else {
        r = await this.mx.sendEvent(
          roomId,
          eventType as keyof TimelineEvents,
          content as TimelineEvents[keyof TimelineEvents]
        );
      }
      return ok({ roomId, eventId: r.event_id });
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async sendDelayedEvent(
    delay: number | null,
    parentDelayId: string | null,
    eventType: string,
    content: JsonObject,
    stateKey: string | null = null,
    targetRoomId: string | null = null
  ): Promise<CoreResult<CallWidgetDelayedSendResult>> {
    try {
      const roomId = targetRoomId || this.inRoomId;
      let delayOpts: { delay?: number; parent_delay_id?: string };
      if (delay !== null) {
        delayOpts = {
          delay,
          ...(parentDelayId !== null ? { parent_delay_id: parentDelayId } : {}),
        };
      } else if (parentDelayId !== null) {
        delayOpts = { parent_delay_id: parentDelayId };
      } else {
        return err(
          new CoreError('invalid-request', 'Must provide at least one of delay or parentDelayId')
        );
      }

      let r: SendDelayedEventResponse | null;
      if (stateKey !== null) {
        r = await this.mx._unstable_sendDelayedStateEvent(
          roomId,
          delayOpts as never,
          eventType as keyof StateEvents,
          content as StateEvents[keyof StateEvents],
          stateKey
        );
      } else {
        r = await this.mx._unstable_sendDelayedEvent(
          roomId,
          delayOpts as never,
          null,
          eventType as keyof TimelineEvents,
          content as TimelineEvents[keyof TimelineEvents]
        );
      }
      return ok({ roomId, delayId: r.delay_id });
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async cancelScheduledDelayedEvent(delayId: string): Promise<CoreResult<void>> {
    try {
      await this.mx._unstable_cancelScheduledDelayedEvent(delayId);
      return ok(undefined);
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async restartScheduledDelayedEvent(delayId: string): Promise<CoreResult<void>> {
    try {
      await this.mx._unstable_restartScheduledDelayedEvent(delayId);
      return ok(undefined);
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async sendScheduledDelayedEvent(delayId: string): Promise<CoreResult<void>> {
    try {
      await this.mx._unstable_sendScheduledDelayedEvent(delayId);
      return ok(undefined);
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async sendToDevice(
    eventType: string,
    encrypted: boolean,
    contentMap: Readonly<Record<UserId, Readonly<Record<string, JsonObject>>>>
  ): Promise<CoreResult<void>> {
    try {
      if (encrypted) {
        const crypto = this.mx.getCrypto();
        if (!crypto) return err(new CoreError('unsupported', 'E2EE not enabled'));

        const invertedContentMap: { [content: string]: { userId: string; deviceId: string }[] } =
          {};
        Object.entries(contentMap).forEach(([userId, userContentMap]) => {
          Object.entries(userContentMap).forEach(([deviceId, content]) => {
            const stringifiedContent = JSON.stringify(content);
            invertedContentMap[stringifiedContent] = invertedContentMap[stringifiedContent] || [];
            invertedContentMap[stringifiedContent].push({ userId, deviceId });
          });
        });

        await Promise.all(
          Object.entries(invertedContentMap).map(async ([stringifiedContent, recipients]) => {
            const batch = await crypto.encryptToDeviceMessages(
              eventType,
              recipients,
              JSON.parse(stringifiedContent)
            );
            await this.mx.queueToDevice(batch);
          })
        );
      } else {
        await this.mx.queueToDevice({
          eventType,
          batch: Object.entries(contentMap).flatMap(([userId, userContentMap]) =>
            Object.entries(userContentMap).map(([deviceId, content]) => ({
              userId,
              deviceId,
              payload: content,
            }))
          ),
        });
      }
      return ok(undefined);
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async readRoomTimeline(
    roomId: RoomId,
    eventType: string,
    msgtype: string | undefined,
    stateKey: string | undefined,
    limit: number,
    since: string | undefined
  ): Promise<CoreResult<readonly CallWidgetRoomEventView[]>> {
    try {
      const safeLimit =
        limit > 0 ? Math.min(limit, Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
      const room = this.mx.getRoom(roomId);
      if (room === null) return ok([]);
      const results: MatrixEvent[] = [];
      const events = room.getLiveTimeline().getEvents();
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i];
        if (results.length >= safeLimit) break;
        if (since !== undefined && ev.getId() === since) break;
        if (
          ev.getType() === eventType &&
          !ev.isState() &&
          (eventType !== EventType.RoomMessage ||
            !msgtype ||
            msgtype === ev.getContent().msgtype) &&
          (ev.getStateKey() === undefined ||
            stateKey === undefined ||
            ev.getStateKey() === stateKey)
        ) {
          results.push(ev);
        }
      }
      return ok(results.map((e) => toRoomEventView(e)));
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async readRoomState(
    roomId: RoomId,
    eventType: string,
    stateKey: string | undefined
  ): Promise<CoreResult<readonly CallWidgetRoomEventView[]>> {
    try {
      const room = this.mx.getRoom(roomId);
      if (room === null) return ok([]);
      const state = room.getLiveTimeline().getState(Direction.Forward);
      if (state === undefined) return ok([]);
      if (stateKey === undefined) {
        return ok(state.getStateEvents(eventType).map((e) => toRoomEventView(e)));
      }
      const event = state.getStateEvents(eventType, stateKey);
      return ok(event === null ? [] : [toRoomEventView(event)]);
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async readEventRelations(
    eventId: EventId,
    roomId?: RoomId,
    relationType?: string,
    eventType?: string,
    from?: string,
    to?: string,
    limit?: number,
    direction?: 'f' | 'b'
  ): Promise<CoreResult<CallWidgetRelationsView>> {
    try {
      const dir = direction as Direction | undefined;
      const targetRoomId = roomId ?? this.inRoomId;
      if (typeof targetRoomId !== 'string') {
        return err(new CoreError('invalid-request', 'Error while reading the current room'));
      }
      const { events, nextBatch, prevBatch } = await this.mx.relations(
        targetRoomId,
        eventId,
        relationType ?? null,
        eventType ?? null,
        { from, to, limit, dir }
      );
      return ok({
        chunk: events.map((e) => toRoomEventView(e)),
        ...(nextBatch ? { nextBatch } : {}),
        ...(prevBatch ? { prevBatch } : {}),
      });
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async askOpenID(observer: {
    update(update: CallWidgetOpenIdUpdate): void;
  }): Promise<CoreResult<void>> {
    try {
      const token = await this.mx.getOpenIdToken();
      observer.update({
        state: 'allowed',
        accessToken: token.access_token,
        expiresIn: token.expires_in,
        matrixServerName: token.matrix_server_name,
        tokenType: token.token_type,
      });
      return ok(undefined);
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async searchUserDirectory(
    searchTerm: string,
    limit?: number
  ): Promise<CoreResult<CallWidgetUserDirectoryView>> {
    try {
      const { limited, results } = await this.mx.searchUserDirectory({ term: searchTerm, limit });
      return ok({
        limited,
        results: results.map((r) => ({
          userId: r.user_id,
          ...(r.display_name ? { displayName: r.display_name } : {}),
          ...(r.avatar_url ? { avatarUrl: r.avatar_url } : {}),
        })),
      });
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async getMediaConfig(): Promise<CoreResult<JsonObject>> {
    try {
      const config = await this.mx.getMediaConfig();
      return ok(toPlainJsonObject(config));
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async uploadFile(
    file: XMLHttpRequestBodyInit
  ): Promise<CoreResult<{ readonly contentUri: string }>> {
    try {
      const uploadResult = await this.mx.uploadContent(file);
      return ok({ contentUri: uploadResult.content_uri });
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  async downloadFile(
    contentUri: string
  ): Promise<CoreResult<{ readonly file: XMLHttpRequestBodyInit }>> {
    try {
      const httpUrl = this.mx.mxcUrlToHttp(
        contentUri,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        true
      );
      if (!httpUrl) {
        return err(
          new CoreError('invalid-request', 'Call widget failed to download file! No http url!')
        );
      }
      const response = await fetch(httpUrl, { method: 'GET' });
      const blob = await response.blob();
      return ok({ file: blob });
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  getKnownRooms(): CoreResult<readonly RoomId[]> {
    try {
      return ok(this.mx.getVisibleRooms().map((r) => r.roomId));
    } catch (cause) {
      return err(normalizeDriverError(cause));
    }
  }

  // eslint-disable-next-line class-methods-use-this
  processError(error: CoreError): CallWidgetErrorView | undefined {
    return toWidgetErrorView(error);
  }
}

/**
 * Temporary public compatibility export for h1c.
 * The core-owned widget driver port is MatrixCallWidgetDriverPort; UI migration removes this class.
 */
export class CallWidgetDriver extends WidgetDriver {
  private readonly port: MatrixCallWidgetDriverPort;

  private readonly mx: MatrixClient;

  public constructor(mx: MatrixClient, inRoomId: string) {
    super();
    this.mx = mx;
    const deviceId = mx.getDeviceId();
    if (!deviceId) throw new Error('Failed to initialize CallWidgetDriver! Device ID not found.');
    this.port = new MatrixCallWidgetDriverPort(mx, inRoomId);
  }

  // eslint-disable-next-line class-methods-use-this
  private unwrap<T>(result: CoreResult<T>): T {
    if (result.ok) return result.value;
    const view = toWidgetErrorView(result.error);
    if (view?.matrixApiError) {
      const m = view.matrixApiError;
      const matrixError = new MatrixError(
        m.response as unknown as Record<string, unknown>,
        m.httpStatus,
        m.url
      );
      throw matrixError;
    }
    throw new Error(result.error.message);
  }

  public async validateCapabilities(requested: Set<Capability>): Promise<Set<Capability>> {
    const result = await this.port.validateCapabilities(requested as ReadonlySet<string>);
    return this.unwrap(result) as Set<Capability>;
  }

  public async sendEvent(
    eventType: string,
    content: IContent,
    stateKey: string | null = null,
    targetRoomId: string | null = null
  ): Promise<ISendEventDetails> {
    const result = await this.port.sendEvent(
      eventType,
      content as unknown as JsonObject,
      stateKey,
      targetRoomId
    );
    return this.unwrap(result) as ISendEventDetails;
  }

  public async sendDelayedEvent(
    delay: number | null,
    parentDelayId: string | null,
    eventType: string,
    content: IContent,
    stateKey: string | null = null,
    targetRoomId: string | null = null
  ): Promise<ISendDelayedEventDetails> {
    const result = await this.port.sendDelayedEvent(
      delay,
      parentDelayId,
      eventType,
      content as unknown as JsonObject,
      stateKey,
      targetRoomId
    );
    return this.unwrap(result) as ISendDelayedEventDetails;
  }

  public async cancelScheduledDelayedEvent(delayId: string): Promise<void> {
    this.unwrap(await this.port.cancelScheduledDelayedEvent(delayId));
  }

  public async restartScheduledDelayedEvent(delayId: string): Promise<void> {
    this.unwrap(await this.port.restartScheduledDelayedEvent(delayId));
  }

  public async sendScheduledDelayedEvent(delayId: string): Promise<void> {
    this.unwrap(await this.port.sendScheduledDelayedEvent(delayId));
  }

  public async sendToDevice(
    eventType: string,
    encrypted: boolean,
    contentMap: { [userId: string]: { [deviceId: string]: object } }
  ): Promise<void> {
    this.unwrap(
      await this.port.sendToDevice(
        eventType,
        encrypted,
        contentMap as unknown as Readonly<Record<UserId, Readonly<Record<string, JsonObject>>>>
      )
    );
  }

  public async readRoomTimeline(
    roomId: string,
    eventType: string,
    msgtype: string | undefined,
    stateKey: string | undefined,
    limit: number,
    since: string | undefined
  ): Promise<IRoomEvent[]> {
    const result = await this.port.readRoomTimeline(
      roomId,
      eventType,
      msgtype,
      stateKey,
      limit,
      since
    );
    return this.unwrap(result) as unknown as IRoomEvent[];
  }

  public async askOpenID(observer: SimpleObservable<IOpenIDUpdate>): Promise<void> {
    const result = await this.port.askOpenID({
      update: (update) => {
        if (update.state === 'allowed') {
          observer.update({
            state: OpenIDRequestState.Allowed,
            token: {
              access_token: update.accessToken ?? '',
              expires_in: update.expiresIn ?? 0,
              matrix_server_name: update.matrixServerName ?? '',
              token_type: update.tokenType ?? '',
            },
          } as IOpenIDUpdate);
        } else if (update.state === 'blocked') {
          observer.update({ state: OpenIDRequestState.Blocked } as IOpenIDUpdate);
        } else {
          observer.update({ state: OpenIDRequestState.PendingUserConfirmation } as IOpenIDUpdate);
        }
      },
    });
    this.unwrap(result);
  }

  public async readRoomState(
    roomId: string,
    eventType: string,
    stateKey: string | undefined
  ): Promise<IRoomEvent[]> {
    const result = await this.port.readRoomState(roomId, eventType, stateKey);
    return this.unwrap(result) as unknown as IRoomEvent[];
  }

  public async readEventRelations(
    eventId: string,
    roomId?: string,
    relationType?: string,
    eventType?: string,
    from?: string,
    to?: string,
    limit?: number,
    direction?: 'f' | 'b'
  ): Promise<IReadEventRelationsResult> {
    const result = await this.port.readEventRelations(
      eventId,
      roomId,
      relationType,
      eventType,
      from,
      to,
      limit,
      direction
    );
    return this.unwrap(result) as unknown as IReadEventRelationsResult;
  }

  public async searchUserDirectory(
    searchTerm: string,
    limit?: number
  ): Promise<ISearchUserDirectoryResult> {
    const result = await this.port.searchUserDirectory(searchTerm, limit);
    const value = this.unwrap(result);
    return {
      limited: value.limited,
      results: value.results.map((r) => ({
        userId: r.userId,
        displayName: r.displayName,
        avatarUrl: r.avatarUrl,
      })),
    } as ISearchUserDirectoryResult;
  }

  public async getMediaConfig(): Promise<IGetMediaConfigResult> {
    const result = await this.port.getMediaConfig();
    return this.unwrap(result) as unknown as IGetMediaConfigResult;
  }

  public async uploadFile(file: XMLHttpRequestBodyInit): Promise<{ contentUri: string }> {
    const result = await this.port.uploadFile(file);
    return this.unwrap(result);
  }

  public async downloadFile(contentUri: string): Promise<{ file: XMLHttpRequestBodyInit }> {
    const result = await this.port.downloadFile(contentUri);
    return this.unwrap(result);
  }

  public getKnownRooms(): string[] {
    const result = this.port.getKnownRooms();
    return this.unwrap(result) as string[];
  }

  // eslint-disable-next-line class-methods-use-this
  public processError(error: unknown): IWidgetApiErrorResponseDataDetails | undefined {
    if (error instanceof MatrixError) {
      return { matrix_api_error: error.asWidgetApiErrorData() };
    }
    return undefined;
  }
}
