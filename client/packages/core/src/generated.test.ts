import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  CoreError as CoreErrorDto,
  RoomSummaryView,
  RoomView,
  SessionView,
  SyncView,
  TimelineItem,
  TimelineView,
} from './generated/core';

const generatedSource = readFileSync(
  fileURLToPath(new URL('./generated/core.ts', import.meta.url)),
  'utf8'
);

const phaseOneDtoNames = [
  'CoreError',
  'SessionView',
  'SyncView',
  'RoomSummaryView',
  'RoomView',
  'TimelineView',
  'TimelineItem',
] as const;

const declaredNames = (source: string): string[] => {
  const names: string[] = [];
  const regex = /export type ([A-Za-z0-9_$]+)/g;
  let match = regex.exec(source);
  while (match) {
    names.push(match[1]);
    match = regex.exec(source);
  }
  return names;
};

describe('generated core DTO', () => {
  it('exports every phase 1 name', () => {
    const names = declaredNames(generatedSource);
    const missing = phaseOneDtoNames.filter((name) => !names.includes(name));
    expect(missing).toEqual([]);
  });

  it('declares CoreError as a plain DTO instead of a class', () => {
    expect(generatedSource).toMatch(/export type CoreError\b/);
    expect(generatedSource).not.toMatch(/export class CoreError\b/);
  });

  it('contains no any and no runtime imports', () => {
    expect(generatedSource).not.toMatch(/\bany\b/);
    expect(generatedSource).not.toMatch(/^\s*import\b/m);
    expect(generatedSource).not.toMatch(/@tauri-apps/);
    expect(generatedSource).not.toMatch(/['"]react(-dom)?['"]/);
  });

  it('types the session and sync views', () => {
    expectTypeOf<SessionView['userId']>().toEqualTypeOf<string>();
    expectTypeOf<SessionView['deviceId']>().toEqualTypeOf<string>();
    expectTypeOf<SessionView['ready']>().toEqualTypeOf<boolean>();
    expectTypeOf<SyncView['phase']>().toEqualTypeOf<
      'idle' | 'syncing' | 'prepared' | 'error' | 'stopped'
    >();
    expectTypeOf<SyncView['error']>().toEqualTypeOf<string | undefined>();
  });

  it('types the room and timeline views', () => {
    expectTypeOf<RoomSummaryView['roomId']>().toEqualTypeOf<string>();
    expectTypeOf<RoomSummaryView['lastActiveTimestamp']>().toEqualTypeOf<number>();
    expectTypeOf<RoomView['encrypted']>().toEqualTypeOf<boolean>();
    expectTypeOf<RoomView['viaServers']>().toEqualTypeOf<string[]>();
    expectTypeOf<RoomView['spaceChildren']>().toEqualTypeOf<string[]>();
    expectTypeOf<TimelineView['items']>().toEqualTypeOf<TimelineItem[]>();
    expectTypeOf<TimelineView['hasBackwardHistory']>().toEqualTypeOf<boolean>();
    expectTypeOf<TimelineItem['kind']>().toEqualTypeOf<
      'message' | 'sticker' | 'state' | 'encrypted' | 'redacted' | 'unsupported'
    >();
  });

  it('keeps the CoreError DTO fields of the contract', () => {
    expectTypeOf<CoreErrorDto['code']>().toEqualTypeOf<
      | 'unknown'
      | 'network'
      | 'unauthorized'
      | 'forbidden'
      | 'not-found'
      | 'invalid-request'
      | 'conflict'
      | 'rate-limited'
      | 'unsupported'
      | 'cancelled'
    >();
    expectTypeOf<CoreErrorDto['message']>().toEqualTypeOf<string>();
    expectTypeOf<CoreErrorDto['retryable']>().toEqualTypeOf<boolean>();
    expectTypeOf<CoreErrorDto['httpStatus']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<CoreErrorDto['errcode']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<CoreErrorDto['retryAfterMs']>().toEqualTypeOf<number | undefined>();
  });
});
