import { CoreError } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import { coreErrorFromDto } from './error';

describe('coreErrorFromDto', () => {
  it('maps every field of a Rust CoreError DTO', () => {
    const error = coreErrorFromDto({
      code: 'rate-limited',
      message: 'Too many requests',
      retryable: true,
      httpStatus: 429,
      errcode: 'M_LIMIT_EXCEEDED',
      retryAfterMs: 2500,
    });

    expect(error).toBeInstanceOf(CoreError);
    expect(error.name).toBe('CoreError');
    expect(error).toMatchObject({
      code: 'rate-limited',
      message: 'Too many requests',
      retryable: true,
      httpStatus: 429,
      errcode: 'M_LIMIT_EXCEEDED',
      retryAfterMs: 2500,
    });
  });

  it('keeps zero retry metadata and missing optional fields', () => {
    const error = coreErrorFromDto({
      code: 'unsupported',
      message: 'Write operations are disabled',
      retryAfterMs: 0,
    });

    expect(error).toMatchObject({
      code: 'unsupported',
      message: 'Write operations are disabled',
      retryable: false,
      retryAfterMs: 0,
    });
    expect(error.httpStatus).toBeUndefined();
    expect(error.errcode).toBeUndefined();
  });

  it('falls back to unknown for an unrecognized DTO code', () => {
    const error = coreErrorFromDto({ code: 'sdk-panic', message: 'Unexpected failure' });

    expect(error).toBeInstanceOf(CoreError);
    expect(error.code).toBe('unknown');
    expect(error.message).toBe('Unexpected failure');
    expect(error.retryable).toBe(false);
  });

  it('wraps a plain Error rejection as an unknown CoreError', () => {
    const error = coreErrorFromDto(new Error('IPC bridge closed'));

    expect(error).toBeInstanceOf(CoreError);
    expect(error.code).toBe('unknown');
    expect(error.message).toBe('IPC bridge closed');
    expect(error.retryable).toBe(false);
  });

  it('wraps a non DTO rejection as an unknown CoreError', () => {
    const error = coreErrorFromDto('channel closed');

    expect(error).toBeInstanceOf(CoreError);
    expect(error.code).toBe('unknown');
    expect(error.message).toBe('channel closed');
  });
});
