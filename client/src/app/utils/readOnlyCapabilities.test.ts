import { CoreError, type CoreCapabilities } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { canWrite, readOnlyError, type CoreWriteSurface } from './readOnlyCapabilities';

const SURFACES: CoreWriteSurface[] = [
  'message',
  'edit',
  'reaction',
  'redaction',
  'upload',
  'typing',
  'receipt',
  'presence',
  'room-create',
  'room-join',
  'room-leave',
  'moderation',
  'room-settings',
];

const capabilities = (overrides: Partial<CoreCapabilities> = {}): CoreCapabilities => ({
  calls: false,
  threads: false,
  crypto: false,
  readOnly: false,
  ...overrides,
});

describe('read-only write surface guard', () => {
  it.each(SURFACES)('blocks the %s surface when readOnly is true', (surface) => {
    expect(canWrite(capabilities({ readOnly: true }), surface)).toBe(false);
  });

  it.each(SURFACES)('allows the %s surface when readOnly is false', (surface) => {
    expect(canWrite(capabilities({ readOnly: false }), surface)).toBe(true);
  });

  it.each(SURFACES)('returns an unsupported error for %s when readOnly is true', (surface) => {
    const error = readOnlyError(capabilities({ readOnly: true }), surface);

    expect(error).toBeInstanceOf(CoreError);
    expect(error?.code).toBe('unsupported');
    expect(error?.message.length).toBeGreaterThan(0);
  });

  it.each(SURFACES)('returns null for %s when readOnly is false', (surface) => {
    expect(readOnlyError(capabilities({ readOnly: false }), surface)).toBeNull();
  });

  it('ignores calls, threads and crypto capabilities', () => {
    const combinations: CoreCapabilities[] = [
      capabilities({ calls: true, threads: true, crypto: true }),
      capabilities({ calls: false, threads: true, crypto: true }),
      capabilities({ calls: true, threads: false, crypto: true }),
      capabilities({ calls: true, threads: true, crypto: false }),
    ];

    SURFACES.forEach((surface) => {
      combinations.forEach((caps) => {
        expect(canWrite(caps, surface)).toBe(true);
        expect(readOnlyError(caps, surface)).toBeNull();
      });
    });
  });
});
