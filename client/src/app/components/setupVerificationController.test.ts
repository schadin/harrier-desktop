/* eslint-disable import/no-extraneous-dependencies */
import { describe, expect, it, vi } from 'vitest';
import {
  CoreError,
  type HarrierCore,
  type UIAAuthDict,
  type VerificationSetupOperationView,
} from '@harrier/core';
import { createSetupVerificationController } from './setupVerificationController';

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

const uia = (id: string, session = 'uia-session'): VerificationSetupOperationView => ({
  id,
  phase: 'uia',
  challenge: { session, flows: [{ stages: ['m.login.password'] }] },
});

const createHarness = () => {
  let alive = true;
  const operations: (VerificationSetupOperationView | undefined)[] = [];
  const loading: boolean[] = [];
  const errors: (CoreError | undefined)[] = [];
  const completed: string[] = [];
  const cancelled: void[] = [];
  const crypto = {
    setupVerification: vi.fn(),
    submitSetupAuth: vi.fn(),
    cancelSetup: vi.fn(),
  };
  const core = { crypto } as unknown as HarrierCore;
  const controller = createSetupVerificationController({
    core,
    isAlive: () => alive,
    onOperation: (operation) => operations.push(operation),
    onLoading: (value) => loading.push(value),
    onError: (error) => errors.push(error),
    onComplete: (key) => completed.push(key),
    onCancel: () => {
      cancelled.push(undefined);
    },
  });
  return {
    alive: (value: boolean) => {
      alive = value;
    },
    operations,
    loading,
    errors,
    completed,
    cancelled,
    crypto,
    controller,
  };
};

describe('verification setup UI coordinator', () => {
  it('cancels a UIA operation that resolves after unmount before an id was available', async () => {
    const harness = createHarness();
    const pending = deferred<Awaited<ReturnType<HarrierCore['crypto']['setupVerification']>>>();
    harness.crypto.setupVerification.mockReturnValueOnce(pending.promise);
    harness.controller.begin({ mode: 'enable' });
    harness.operations.length = 0;

    harness.alive(false);
    harness.controller.dispose();
    pending.resolve({ ok: true, value: uia('late-setup') });
    await vi.waitFor(() => expect(harness.crypto.cancelSetup).toHaveBeenCalledWith('late-setup'));

    expect(harness.operations).toEqual([]);
    expect(harness.completed).toEqual([]);
  });

  it('does not let a late setup result overwrite a new generation after cancel', async () => {
    const harness = createHarness();
    const oldSetup = deferred<Awaited<ReturnType<HarrierCore['crypto']['setupVerification']>>>();
    const newSetup = deferred<Awaited<ReturnType<HarrierCore['crypto']['setupVerification']>>>();
    harness.crypto.setupVerification
      .mockReturnValueOnce(oldSetup.promise)
      .mockReturnValueOnce(newSetup.promise);
    harness.controller.begin({ mode: 'enable' });
    await harness.controller.cancel();
    harness.controller.begin({ mode: 'reset' });

    newSetup.resolve({ ok: true, value: uia('new-setup', 'new-session') });
    await vi.waitFor(() => expect(harness.operations.at(-1)).toMatchObject({ id: 'new-setup' }));
    oldSetup.resolve({ ok: true, value: uia('old-setup', 'old-session') });
    await vi.waitFor(() => expect(harness.crypto.cancelSetup).toHaveBeenCalledWith('old-setup'));

    expect(harness.operations.at(-1)).toMatchObject({ id: 'new-setup' });
    expect(harness.crypto.cancelSetup).not.toHaveBeenCalledWith('new-setup');
  });

  it('keeps repeated challenges on the active generation and completes the key flow', async () => {
    const harness = createHarness();
    harness.crypto.setupVerification.mockResolvedValueOnce({ ok: true, value: uia('setup') });
    const firstSubmit = deferred<Awaited<ReturnType<HarrierCore['crypto']['submitSetupAuth']>>>();
    const secondSubmit = deferred<Awaited<ReturnType<HarrierCore['crypto']['submitSetupAuth']>>>();
    harness.crypto.submitSetupAuth
      .mockReturnValueOnce(firstSubmit.promise)
      .mockReturnValueOnce(secondSubmit.promise);
    harness.controller.begin({ mode: 'enable' });
    await vi.waitFor(() => expect(harness.operations.at(-1)).toMatchObject({ id: 'setup' }));

    const first = harness.controller.submit({
      type: 'm.login.password',
      password: 'first',
    } as UIAAuthDict);
    firstSubmit.resolve({ ok: true, value: uia('setup', 'repeated-session') });
    await first;
    expect(harness.operations.at(-1)).toMatchObject({
      id: 'setup',
      challenge: { session: 'repeated-session' },
    });

    const second = harness.controller.submit({ session: 'repeated-session' });
    secondSubmit.resolve({
      ok: true,
      value: { id: 'setup', phase: 'complete', recoveryKey: 'recovery-key' },
    });
    await second;

    expect(harness.completed).toEqual(['recovery-key']);
    expect(harness.errors.filter(Boolean)).toEqual([]);
    expect(harness.crypto.cancelSetup).not.toHaveBeenCalled();
  });

  it('ignores a pending submit result after cancel and closes only once', async () => {
    const harness = createHarness();
    harness.crypto.setupVerification.mockResolvedValueOnce({ ok: true, value: uia('setup') });
    const pendingSubmit = deferred<Awaited<ReturnType<HarrierCore['crypto']['submitSetupAuth']>>>();
    harness.crypto.submitSetupAuth.mockReturnValueOnce(pendingSubmit.promise);
    harness.crypto.cancelSetup.mockResolvedValueOnce({ ok: true, value: undefined });
    harness.controller.begin({ mode: 'enable' });
    await vi.waitFor(() => expect(harness.operations.at(-1)).toMatchObject({ id: 'setup' }));

    const submit = harness.controller.submit({ type: 'm.login.password', password: 'secret' });
    await vi.waitFor(() => expect(harness.crypto.submitSetupAuth).toHaveBeenCalledTimes(1));
    const cancel = harness.controller.cancel();
    pendingSubmit.resolve({
      ok: false,
      error: new CoreError('cancelled', 'Verification setup cancelled', false),
    });
    await Promise.all([submit, cancel]);

    expect(harness.cancelled).toHaveLength(1);
    expect(harness.errors.filter(Boolean)).toEqual([]);
    expect(harness.operations.at(-1)).toBeUndefined();
  });
});
