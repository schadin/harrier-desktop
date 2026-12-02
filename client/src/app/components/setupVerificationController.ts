import type {
  CoreError,
  HarrierCore,
  UIAAuthDict,
  VerificationSetupInput,
  VerificationSetupOperationView,
} from '@harrier/core';

type SetupVerificationControllerOptions = {
  readonly core: HarrierCore;
  readonly isAlive: () => boolean;
  readonly onOperation: (operation?: VerificationSetupOperationView) => void;
  readonly onLoading: (loading: boolean) => void;
  readonly onError: (error?: CoreError) => void;
  readonly onComplete: (recoveryKey: string) => void;
  readonly onCancel: () => void;
};

export type SetupVerificationController = {
  begin(input: VerificationSetupInput): void;
  submit(auth: UIAAuthDict): Promise<void>;
  cancel(): Promise<void>;
  dispose(): void;
};

export function createSetupVerificationController({
  core,
  isAlive,
  onOperation,
  onLoading,
  onError,
  onComplete,
  onCancel,
}: SetupVerificationControllerOptions): SetupVerificationController {
  let generation = 0;
  let loading = false;
  let operation: VerificationSetupOperationView | undefined;

  const cancelOperation = (operationId: string) => {
    core.crypto.cancelSetup(operationId).catch(() => undefined);
  };

  const applyOperation = (requestGeneration: number, next: VerificationSetupOperationView) => {
    if (!isAlive() || requestGeneration !== generation) {
      if (next.phase === 'uia') cancelOperation(next.id);
      return;
    }
    operation = next;
    onOperation(next);
    if (next.phase === 'complete') onComplete(next.recoveryKey);
  };

  const begin = (input: VerificationSetupInput) => {
    if (loading) return;
    generation += 1;
    const requestGeneration = generation;
    operation = undefined;
    loading = true;
    onOperation(undefined);
    onError(undefined);
    onLoading(true);
    const pending = core.crypto.setupVerification(input).then((result) => {
      if (!result.ok) throw result.error;
      return result.value;
    });
    pending
      .then((next) => {
        applyOperation(requestGeneration, next);
      })
      .catch((error: unknown) => {
        if (isAlive() && requestGeneration === generation) {
          onError(error as CoreError);
        }
      })
      .finally(() => {
        if (requestGeneration === generation) {
          loading = false;
          onLoading(false);
        }
      });
  };

  const submit = async (auth: UIAAuthDict): Promise<void> => {
    if (loading || operation?.phase !== 'uia') return;
    const requestGeneration = generation;
    const operationId = operation.id;
    loading = true;
    onError(undefined);
    onLoading(true);
    try {
      const result = await core.crypto.submitSetupAuth(operationId, auth);
      if (!result.ok) throw result.error;
      applyOperation(requestGeneration, result.value);
    } catch (error) {
      if (isAlive() && requestGeneration === generation) {
        onError(error as CoreError);
      }
    } finally {
      if (isAlive() && requestGeneration === generation) {
        loading = false;
        onLoading(false);
      }
    }
  };

  const cancel = async (): Promise<void> => {
    generation += 1;
    const current = operation;
    operation = undefined;
    loading = false;
    onOperation(undefined);
    onError(undefined);
    onLoading(false);
    try {
      if (current?.phase === 'uia') await core.crypto.cancelSetup(current.id);
    } catch {
      // Closing the dialog must not depend on adapter cancellation success.
    } finally {
      onCancel();
    }
  };

  const dispose = () => {
    generation += 1;
    const current = operation;
    operation = undefined;
    loading = false;
    if (current?.phase === 'uia') cancelOperation(current.id);
  };

  return { begin, submit, cancel, dispose };
}
