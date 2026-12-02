import {
  type Capability,
  type IGetMediaConfigResult,
  type IOpenIDUpdate,
  type IReadEventRelationsResult,
  type IRoomEvent,
  type ISearchUserDirectoryResult,
  type ISendDelayedEventDetails,
  type ISendEventDetails,
  type IWidgetApiErrorResponseDataDetails,
  OpenIDRequestState,
  SimpleObservable,
  WidgetDriver,
} from 'matrix-widget-api';
import {
  CoreError,
  type CallWidgetDriverPort,
  type CoreResult,
  type JsonObject,
} from '@harrier/core';
import { toWidgetRoomEvent } from './widgetEventMapper';

const unwrap = <T>(result: CoreResult<T>): T => {
  if (result.ok) return result.value;
  throw result.error;
};

export class WidgetDriverAdapter extends WidgetDriver {
  public constructor(private readonly driver: CallWidgetDriverPort) {
    super();
  }

  public async validateCapabilities(requested: Set<Capability>): Promise<Set<Capability>> {
    const result = await this.driver.validateCapabilities(new Set(requested));
    return new Set(unwrap(result) as unknown as Capability[]);
  }

  public async sendEvent(
    eventType: string,
    content: unknown,
    stateKey: string | null = null,
    targetRoomId: string | null = null
  ): Promise<ISendEventDetails> {
    const result = await this.driver.sendEvent(
      eventType,
      content as JsonObject,
      stateKey,
      targetRoomId
    );
    return unwrap(result) as unknown as ISendEventDetails;
  }

  public async sendDelayedEvent(
    delay: number | null,
    parentDelayId: string | null,
    eventType: string,
    content: unknown,
    stateKey: string | null = null,
    targetRoomId: string | null = null
  ): Promise<ISendDelayedEventDetails> {
    const result = await this.driver.sendDelayedEvent(
      delay,
      parentDelayId,
      eventType,
      content as JsonObject,
      stateKey,
      targetRoomId
    );
    return unwrap(result) as unknown as ISendDelayedEventDetails;
  }

  public async cancelScheduledDelayedEvent(delayId: string): Promise<void> {
    unwrap(await this.driver.cancelScheduledDelayedEvent(delayId));
  }

  public async restartScheduledDelayedEvent(delayId: string): Promise<void> {
    unwrap(await this.driver.restartScheduledDelayedEvent(delayId));
  }

  public async sendScheduledDelayedEvent(delayId: string): Promise<void> {
    unwrap(await this.driver.sendScheduledDelayedEvent(delayId));
  }

  public async sendToDevice(
    eventType: string,
    encrypted: boolean,
    contentMap: { [userId: string]: { [deviceId: string]: object } }
  ): Promise<void> {
    unwrap(
      await this.driver.sendToDevice(
        eventType,
        encrypted,
        contentMap as unknown as Readonly<Record<string, Readonly<Record<string, JsonObject>>>>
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
    const result = await this.driver.readRoomTimeline(
      roomId,
      eventType,
      msgtype,
      stateKey,
      limit,
      since
    );
    return unwrap(result).map(toWidgetRoomEvent);
  }

  public async askOpenID(observer: SimpleObservable<IOpenIDUpdate>): Promise<void> {
    try {
      const result = await this.driver.askOpenID({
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
            observer.update({
              state: OpenIDRequestState.PendingUserConfirmation,
            } as IOpenIDUpdate);
          }
        },
      });
      if (!result.ok) {
        observer.update({ state: OpenIDRequestState.Blocked } as IOpenIDUpdate);
        
      }
    } catch {
      observer.update({ state: OpenIDRequestState.Blocked } as IOpenIDUpdate);
    }
  }

  public async readRoomState(
    roomId: string,
    eventType: string,
    stateKey: string | undefined
  ): Promise<IRoomEvent[]> {
    const result = await this.driver.readRoomState(roomId, eventType, stateKey);
    return unwrap(result).map(toWidgetRoomEvent);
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
    const result = await this.driver.readEventRelations(
      eventId,
      roomId,
      relationType,
      eventType,
      from,
      to,
      limit,
      direction
    );
    const value = unwrap(result);
    return {
      chunk: value.chunk.map(toWidgetRoomEvent),
      ...(value.nextBatch ? { nextBatch: value.nextBatch } : {}),
      ...(value.prevBatch ? { prevBatch: value.prevBatch } : {}),
    } as IReadEventRelationsResult;
  }

  public async searchUserDirectory(
    searchTerm: string,
    limit?: number
  ): Promise<ISearchUserDirectoryResult> {
    const result = await this.driver.searchUserDirectory(searchTerm, limit);
    const value = unwrap(result);
    return {
      limited: value.limited,
      results: value.results.map((r) => ({
        userId: r.userId,
        ...(r.displayName ? { displayName: r.displayName } : {}),
        ...(r.avatarUrl ? { avatarUrl: r.avatarUrl } : {}),
      })),
    } as ISearchUserDirectoryResult;
  }

  public async getMediaConfig(): Promise<IGetMediaConfigResult> {
    const result = await this.driver.getMediaConfig();
    return unwrap(result) as unknown as IGetMediaConfigResult;
  }

  public async uploadFile(file: XMLHttpRequestBodyInit): Promise<{ contentUri: string }> {
    const result = await this.driver.uploadFile(file);
    return unwrap(result);
  }

  public async downloadFile(contentUri: string): Promise<{ file: XMLHttpRequestBodyInit }> {
    const result = await this.driver.downloadFile(contentUri);
    return unwrap(result);
  }

  public getKnownRooms(): string[] {
    const result = this.driver.getKnownRooms();
    return [...unwrap(result)] as string[];
  }

  public processError(error: unknown): IWidgetApiErrorResponseDataDetails | undefined {
    if (!(error instanceof CoreError)) return undefined;
    const details = this.driver.processError(error);
    const matrix = details?.matrixApiError;
    if (!matrix) return undefined;
    return {
      matrix_api_error: {
        http_status: matrix.httpStatus,
        http_headers: { ...matrix.httpHeaders },
        url: matrix.url,
        response: matrix.response as any,
      },
    };
  }
}
