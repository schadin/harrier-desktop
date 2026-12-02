import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMatrixJsCore } from './core';
import { createSyncDriver } from './testing/driver';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('matrix-js resolveAlias adapter', () => {
  it('returns the resolved room ID', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    vi.spyOn(driver.client, 'getRoomIdForAlias').mockResolvedValue({
      room_id: '!room:example.org',
      servers: ['example.org'],
    } as never);
    try {
      expect(await core.rooms.resolveAlias('#alias:example.org')).toEqual({
        ok: true,
        value: '!room:example.org',
      });
      expect(driver.client.getRoomIdForAlias).toHaveBeenCalledWith('#alias:example.org');
    } finally {
      await core.auth.stop();
    }
  });

  it('returns null when alias lookup has no room id', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    vi.spyOn(driver.client, 'getRoomIdForAlias').mockResolvedValue({} as never);
    try {
      expect(await core.rooms.resolveAlias('#empty:example.org')).toEqual({
        ok: true,
        value: null,
      });
    } finally {
      await core.auth.stop();
    }
  });

  it('normalizes not-found errors', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    vi.spyOn(driver.client, 'getRoomIdForAlias').mockRejectedValue(
      Object.assign(new Error('Not found'), {
        errcode: 'M_NOT_FOUND',
        httpStatus: 404,
        data: { errcode: 'M_NOT_FOUND', error: 'Not found' },
      })
    );
    try {
      const result = await core.rooms.resolveAlias('#missing:example.org');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('not-found');
        expect(result.error.httpStatus).toBe(404);
      }
    } finally {
      await core.auth.stop();
    }
  });
});
