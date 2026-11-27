import React, {
  FormEventHandler,
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { CoreError, UIAAuthDict, VerificationSetupOperationView } from '@harrier/core';
import {
  Dialog,
  Header,
  Box,
  Text,
  IconButton,
  Icon,
  Icons,
  config,
  Button,
  Chip,
  color,
  Spinner,
} from 'folds';
import FileSaver from 'file-saver';
import { PasswordInput } from './password-input';
import { ContainerColor } from '../styles/ContainerColor.css';
import { copyToClipboard } from '../utils/dom';
import { unwrapCoreResult } from '../utils/coreRoomActions';
import { ActionUIA, ActionUIAFlowsLoader } from './ActionUIA';
import { useCore } from '../hooks/useCore';
import { useAlive } from '../hooks/useAlive';
import { UseStateProvider } from './UseStateProvider';

type SetupVerificationProps = {
  mode: 'enable' | 'reset';
  onComplete: (recoveryKey: string) => void;
  onCancel: () => void;
};
function SetupVerification({ mode, onComplete, onCancel }: SetupVerificationProps) {
  const core = useCore();
  const alive = useAlive();
  const [operation, setOperation] = useState<VerificationSetupOperationView>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<CoreError>();
  const operationRef = useRef<VerificationSetupOperationView>();
  const pendingSetupRef = useRef<Promise<VerificationSetupOperationView>>();
  const generationRef = useRef(0);

  const applyOperation = useCallback(
    (generation: number, next: VerificationSetupOperationView) => {
      if (!alive() || generation !== generationRef.current) {
        if (next.phase === 'uia') {
          core.crypto.cancelSetup(next.id).catch(() => undefined);
        }
        return;
      }
      operationRef.current = next;
      setOperation(next);
      if (next.phase === 'complete') onComplete(next.recoveryKey);
    },
    [alive, core, onComplete]
  );

  useEffect(
    () => () => {
      generationRef.current += 1;
      const { current } = operationRef;
      if (current?.phase === 'uia') {
        core.crypto.cancelSetup(current.id).catch(() => undefined);
      }
    },
    [core]
  );

  const handleAction = useCallback(
    async (authDict: UIAAuthDict) => {
      const { current } = operationRef;
      if (!current || current.phase !== 'uia' || loading) return;
      const generation = generationRef.current;
      setLoading(true);
      setError(undefined);
      try {
        const next = await unwrapCoreResult(core.crypto.submitSetupAuth(current.id, authDict));
        applyOperation(generation, next);
      } catch (submitError) {
        if (alive() && generation === generationRef.current) {
          setError(submitError as CoreError);
        }
      } finally {
        if (alive() && generation === generationRef.current) setLoading(false);
      }
    },
    [alive, applyOperation, core, loading]
  );

  const handleCancel = useCallback(async () => {
    generationRef.current += 1;
    const { current } = operationRef;
    operationRef.current = undefined;
    pendingSetupRef.current = undefined;
    setOperation(undefined);
    setError(undefined);
    setLoading(false);
    if (current?.phase === 'uia') {
      await core.crypto.cancelSetup(current.id).catch(() => undefined);
    }
    onCancel();
  }, [core, onCancel]);

  const handleSubmit: FormEventHandler<HTMLFormElement> = (evt) => {
    evt.preventDefault();
    if (loading) return;

    const target = evt.target as HTMLFormElement | undefined;
    const passphraseInput = target?.passphraseInput as HTMLInputElement | undefined;
    let passphrase: string | undefined;
    if (passphraseInput && passphraseInput.value.length > 0) {
      passphrase = passphraseInput.value;
    }

    const generation = generationRef.current + 1;
    generationRef.current = generation;
    operationRef.current = undefined;
    setOperation(undefined);
    setError(undefined);
    setLoading(true);
    const pending = unwrapCoreResult(core.crypto.setupVerification({ mode, passphrase }));
    pendingSetupRef.current = pending;
    pending
      .then((next) => {
        applyOperation(generation, next);
      })
      .catch((setupError: unknown) => {
        if (alive() && generation === generationRef.current) {
          setError(setupError as CoreError);
        }
      })
      .finally(() => {
        if (generationRef.current === generation) {
          pendingSetupRef.current = undefined;
          setLoading(false);
        }
      });
  };

  return (
    <Box direction="Column" gap="400">
      {operation?.phase === 'uia' ? (
        <ActionUIAFlowsLoader
          authData={operation.challenge}
          unsupported={() => (
            <Text size="T200">
              Authentication steps to perform this action are not supported by client.
            </Text>
          )}
        >
          {(ongoingFlow) => (
            <ActionUIA
              authData={operation.challenge}
              ongoingFlow={ongoingFlow}
              action={handleAction}
              onCancel={handleCancel}
            />
          )}
        </ActionUIAFlowsLoader>
      ) : (
        <Box as="form" onSubmit={handleSubmit} direction="Column" gap="400">
          <Text size="T300">
            Generate a <b>Recovery Key</b> for verifying identity if you do not have access to other
            devices. Additionally, setup a passphrase as a memorable alternative.
          </Text>
          <Box direction="Column" gap="100">
            <Text size="L400">Passphrase (Optional)</Text>
            <PasswordInput name="passphraseInput" size="400" readOnly={loading} />
          </Box>
          <Button
            type="submit"
            disabled={loading}
            before={loading && <Spinner size="200" variant="Primary" fill="Solid" />}
          >
            <Text size="B400">Continue</Text>
          </Button>
        </Box>
      )}
      {error && (
        <Text size="T200" style={{ color: color.Critical.Main }}>
          <b>{error.message}</b>
        </Text>
      )}
    </Box>
  );
}

type RecoveryKeyDisplayProps = {
  recoveryKey: string;
};
export function RecoveryKeyDisplay({ recoveryKey }: RecoveryKeyDisplayProps) {
  const [show, setShow] = useState(false);

  const handleCopy = () => {
    copyToClipboard(recoveryKey);
  };

  const handleDownload = () => {
    const blob = new Blob([recoveryKey], {
      type: 'text/plain;charset=us-ascii',
    });
    FileSaver.saveAs(blob, 'recovery-key.txt');
  };

  const safeToDisplayKey = show ? recoveryKey : recoveryKey.replace(/[^\s]/g, '*');

  return (
    <Box direction="Column" gap="400">
      <Text size="T300">
        Store the Recovery Key in a safe place for future use, as you will need it to verify your
        identity if you do not have access to other devices.
      </Text>
      <Box direction="Column" gap="100">
        <Text size="L400">Recovery Key</Text>
        <Box
          className={ContainerColor({ variant: 'SurfaceVariant' })}
          style={{
            padding: config.space.S300,
            borderRadius: config.radii.R400,
          }}
          alignItems="Center"
          justifyContent="Center"
          gap="400"
        >
          <Text style={{ fontFamily: 'monospace' }} size="T200" priority="300">
            {safeToDisplayKey}
          </Text>
          <Chip onClick={() => setShow(!show)} variant="Secondary" radii="Pill">
            <Text size="B300">{show ? 'Hide' : 'Show'}</Text>
          </Chip>
        </Box>
      </Box>
      <Box direction="Column" gap="200">
        <Button onClick={handleCopy}>
          <Text size="B400">Copy</Text>
        </Button>
        <Button onClick={handleDownload} fill="Soft">
          <Text size="B400">Download</Text>
        </Button>
      </Box>
    </Box>
  );
}

type DeviceVerificationSetupProps = {
  onCancel: () => void;
};
export const DeviceVerificationSetup = forwardRef<HTMLDivElement, DeviceVerificationSetupProps>(
  ({ onCancel }, ref) => {
    const [recoveryKey, setRecoveryKey] = useState<string>();

    return (
      <Dialog ref={ref}>
        <Header
          style={{
            padding: `0 ${config.space.S200} 0 ${config.space.S400}`,
            borderBottomWidth: config.borderWidth.B300,
          }}
          variant="Surface"
          size="500"
        >
          <Box grow="Yes">
            <Text size="H4">Setup Device Verification</Text>
          </Box>
          <IconButton size="300" radii="300" onClick={onCancel}>
            <Icon src={Icons.Cross} />
          </IconButton>
        </Header>
        <Box style={{ padding: config.space.S400 }} direction="Column" gap="400">
          {recoveryKey ? (
            <RecoveryKeyDisplay recoveryKey={recoveryKey} />
          ) : (
            <SetupVerification mode="enable" onComplete={setRecoveryKey} onCancel={onCancel} />
          )}
        </Box>
      </Dialog>
    );
  }
);
type DeviceVerificationResetProps = {
  onCancel: () => void;
};
export const DeviceVerificationReset = forwardRef<HTMLDivElement, DeviceVerificationResetProps>(
  ({ onCancel }, ref) => {
    const [reset, setReset] = useState(false);

    return (
      <Dialog ref={ref}>
        <Header
          style={{
            padding: `0 ${config.space.S200} 0 ${config.space.S400}`,
            borderBottomWidth: config.borderWidth.B300,
          }}
          variant="Surface"
          size="500"
        >
          <Box grow="Yes">
            <Text size="H4">Reset Device Verification</Text>
          </Box>
          <IconButton size="300" radii="300" onClick={onCancel}>
            <Icon src={Icons.Cross} />
          </IconButton>
        </Header>
        {reset ? (
          <Box style={{ padding: config.space.S400 }} direction="Column" gap="400">
            <UseStateProvider initial={undefined}>
              {(recoveryKey: string | undefined, setRecoveryKey) =>
                recoveryKey ? (
                  <RecoveryKeyDisplay recoveryKey={recoveryKey} />
                ) : (
                  <SetupVerification mode="reset" onComplete={setRecoveryKey} onCancel={onCancel} />
                )
              }
            </UseStateProvider>
          </Box>
        ) : (
          <Box style={{ padding: config.space.S400 }} direction="Column" gap="400">
            <Box direction="Column" gap="200">
              <Text size="H1">✋🧑‍🚒🤚</Text>
              <Text size="T300">Resetting device verification is permanent.</Text>
              <Text size="T300">
                Anyone you have verified with will see security alerts and your encryption backup
                will be lost. You almost certainly do not want to do this, unless you have lost{' '}
                <b>Recovery Key</b> or <b>Recovery Passphrase</b> and every device you can verify
                from.
              </Text>
            </Box>
            <Button variant="Critical" onClick={() => setReset(true)}>
              <Text size="B400">Reset</Text>
            </Button>
          </Box>
        )}
      </Dialog>
    );
  }
);
