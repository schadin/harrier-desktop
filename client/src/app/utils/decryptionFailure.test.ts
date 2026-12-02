import type { DecryptionFailureCode } from '@harrier/core';
import { describe, expect, it } from 'vitest';
import {
  getDecryptionFailureActionLabelKey,
  getDecryptionFailureReason,
  isRetryableDecryptionFailureReason,
} from './decryptionFailure';

describe('getDecryptionFailureReason', () => {
  it('мапит MEGOLM_UNKNOWN_INBOUND_SESSION_ID в ожидание ключа + CTA «Запросить ключ»', () => {
    const reason = getDecryptionFailureReason('MEGOLM_UNKNOWN_INBOUND_SESSION_ID');
    expect(reason.titleKey).toBe('DecryptionFailure.Reason.KeyNotReceived');
    expect(reason.action).toBe('requestKey');
    expect(getDecryptionFailureActionLabelKey(reason.action!)).toBe(
      'DecryptionFailure.Action.RequestKey'
    );
  });

  it('мапит MEGOLM_KEY_WITHHELD_FOR_UNVERIFIED_DEVICE в CTA «Верифицировать устройство»', () => {
    const reason = getDecryptionFailureReason('MEGOLM_KEY_WITHHELD_FOR_UNVERIFIED_DEVICE');
    expect(reason.titleKey).toBe('DecryptionFailure.Reason.KeyWithheldUnverifiedDevice');
    expect(reason.action).toBe('verifyDevice');
    expect(getDecryptionFailureActionLabelKey(reason.action!)).toBe(
      'DecryptionFailure.Action.VerifyDevice'
    );
  });

  it('мапит HISTORICAL_MESSAGE_NO_KEY_BACKUP / BACKUP_UNCONFIGURED в CTA «Бэкап»', () => {
    const noBackup = getDecryptionFailureReason('HISTORICAL_MESSAGE_NO_KEY_BACKUP');
    const unconfigured = getDecryptionFailureReason('HISTORICAL_MESSAGE_BACKUP_UNCONFIGURED');
    expect(noBackup.action).toBe('restoreBackup');
    expect(unconfigured.action).toBe('restoreBackup');
    expect(getDecryptionFailureActionLabelKey(noBackup.action!)).toBe(
      'DecryptionFailure.Action.RestoreBackup'
    );
  });

  it('не даёт CTA для причин без эффективного действия', () => {
    const reason = getDecryptionFailureReason('SENDER_IDENTITY_PREVIOUSLY_VERIFIED');
    expect(reason.action).toBeUndefined();
  });

  it('деградирует на общий текст для null / UNKNOWN_ERROR / undefined', () => {
    [null, 'UNKNOWN_ERROR', undefined].forEach((code) => {
      expect(getDecryptionFailureReason(code).titleKey).toBe('DecryptionFailure.Reason.Unknown');
      expect(getDecryptionFailureReason(code).action).toBeUndefined();
    });
  });
});

describe('core DecryptionFailureCode (no duplicate drift)', () => {
  it('maps every core DecryptionFailureCode', () => {
    const codes: DecryptionFailureCode[] = [
      'MEGOLM_UNKNOWN_INBOUND_SESSION_ID',
      'MEGOLM_KEY_WITHHELD',
      'MEGOLM_KEY_WITHHELD_FOR_UNVERIFIED_DEVICE',
      'OLM_UNKNOWN_MESSAGE_INDEX',
      'HISTORICAL_MESSAGE_NO_KEY_BACKUP',
      'HISTORICAL_MESSAGE_BACKUP_UNCONFIGURED',
      'HISTORICAL_MESSAGE_WORKING_BACKUP',
      'HISTORICAL_MESSAGE_USER_NOT_JOINED',
      'SENDER_IDENTITY_PREVIOUSLY_VERIFIED',
      'UNSIGNED_SENDER_DEVICE',
      'UNKNOWN_SENDER_DEVICE',
      'UNKNOWN_ERROR',
    ];
    codes.forEach((code) => {
      expect(
        getDecryptionFailureReason(code).titleKey.startsWith('DecryptionFailure.Reason.')
      ).toBe(true);
    });
  });

  it('retryable detection consumes core code', () => {
    const code: DecryptionFailureCode = 'MEGOLM_UNKNOWN_INBOUND_SESSION_ID';
    expect(isRetryableDecryptionFailureReason(code)).toBe(true);
    expect(isRetryableDecryptionFailureReason('UNKNOWN_ERROR')).toBe(false);
  });
});
