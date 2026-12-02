import { describe, expect, expectTypeOf, it } from 'vitest';
import { createMatrixJsCore } from '../../core-matrix-js/src/core';
import { createSyncDriver } from '../../core-matrix-js/src/testing/driver';
import type { CoreCapabilities } from './core';

const jsCapabilities = {
  calls: true,
  threads: true,
  crypto: true,
  readOnly: false,
} satisfies CoreCapabilities;

describe('CoreCapabilities read-only flag', () => {
  it('requires a readOnly boolean in the shared contract', () => {
    expectTypeOf<CoreCapabilities['readOnly']>().toEqualTypeOf<boolean>();
    expect(jsCapabilities.readOnly).toBe(false);
  });

  it('reports readOnly false for the matrix-js engine', async () => {
    const driver = createSyncDriver();
    const core = createMatrixJsCore(driver.client);
    try {
      expect(core.capabilities.readOnly).toBe(false);
      expect(core.capabilities).toMatchObject({ readOnly: false, calls: true, threads: true });
    } finally {
      await core.auth.stop();
    }
  });
});
