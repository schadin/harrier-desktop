import type { AuthOperations, HarrierCore } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import {
  createAuthOperations,
  createMatrixJsCoreFromSession,
  type MatrixJsCoreOptions,
  type MatrixJsSession,
} from '@harrier/core-matrix-js';

describe('@harrier/core-matrix-js public API', () => {
  it('exposes only the allowed core/auth factory surface', () => {
    expect(typeof createMatrixJsCoreFromSession).toBe('function');
    expect(typeof createAuthOperations).toBe('function');

    type FactoryResult = Awaited<ReturnType<typeof createMatrixJsCoreFromSession>>;
    type FactoryParam = Parameters<typeof createMatrixJsCoreFromSession>[0];
    type FactoryOptions = Parameters<typeof createMatrixJsCoreFromSession>[1];

    const _result: FactoryResult = {} as HarrierCore;
    const _session: FactoryParam = {} as MatrixJsSession;
    const _options: FactoryOptions = {} as MatrixJsCoreOptions | undefined;
    const _auth: AuthOperations = {} as ReturnType<typeof createAuthOperations>;
    expect([_result, _session, _options, _auth].length).toBe(4);
  });

  it('rejects raw client/driver/registry API imports', async () => {
    // @ts-expect-error raw client factory must not be public
    await import('@harrier/core-matrix-js').then((m) => m.createMatrixJsClient);
    // @ts-expect-error raw core factory must not be public
    await import('@harrier/core-matrix-js').then((m) => m.createMatrixJsCore);
    // @ts-expect-error registry must not be public
    await import('@harrier/core-matrix-js').then((m) => m.getMatrixClient);
    // @ts-expect-error registry must not be public
    await import('@harrier/core-matrix-js').then((m) => m.registerMatrixClient);
    // @ts-expect-error widget driver must not be public
    await import('@harrier/core-matrix-js').then((m) => m.CallWidgetDriver);
    // @ts-expect-error raw options must not be public
    type _LegacyOptions = import('@harrier/core-matrix-js').MatrixJsClientOptions;
    expect(undefined as unknown as _LegacyOptions).toBeUndefined();
    // @ts-expect-error deep import must not be public
    type _Deep = typeof import('@harrier/core-matrix-js/session');
    expect(undefined as unknown as _Deep).toBeUndefined();
  });
});
