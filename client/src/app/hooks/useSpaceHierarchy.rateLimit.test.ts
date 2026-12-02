import { CoreError } from '@harrier/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { useFetchSpaceHierarchyLevel } from './useSpaceHierarchy';

type CapturedOptions = {
  retryDelay: (failureCount: number, error: unknown) => number;
};

let capturedOptions: CapturedOptions | undefined;

vi.mock('@tanstack/react-query', () => ({
  useInfiniteQuery: (options: CapturedOptions) => {
    capturedOptions = options;
    return {
      data: undefined,
      isLoading: false,
      isFetchingNextPage: false,
      error: null,
      fetchNextPage: vi.fn(),
      hasNextPage: false,
    };
  },
}));

vi.mock('./useCore', () => ({
  useCore: () => ({
    rooms: {
      hierarchy: vi.fn(async () => ({ ok: true, value: { rooms: [], nextBatch: undefined } })),
    },
  }),
}));

function Probe() {
  useFetchSpaceHierarchyLevel('!space:example.org', false);
  return null;
}

describe('useFetchSpaceHierarchyLevel retry policy', () => {
  beforeEach(() => {
    capturedOptions = undefined;
  });

  it('uses CoreError retryAfterMs for rate-limited errors', () => {
    renderToString(React.createElement(Probe));
    expect(capturedOptions).toBeTruthy();
    const error = new CoreError(
      'rate-limited',
      'Limited',
      true,
      429,
      'M_LIMIT_EXCEEDED',
      {
        errcode: 'M_LIMIT_EXCEEDED',
        retry_after_ms: 1234,
      },
      1234
    );
    expect(capturedOptions?.retryDelay(2, error)).toBe(1234);
  });

  it('falls back to 500 * failureCount for rate-limited CoreError without retryAfterMs', () => {
    renderToString(React.createElement(Probe));
    const error = new CoreError('rate-limited', 'Limited', true, 429, 'M_LIMIT_EXCEEDED');
    expect(capturedOptions?.retryDelay(3, error)).toBe(1500);
  });

  it('uses 500 * failureCount for non-rate-limited errors', () => {
    renderToString(React.createElement(Probe));
    const error = new CoreError('network', 'Network');
    expect(capturedOptions?.retryDelay(4, error)).toBe(2000);
  });
});
