/* eslint-disable import/no-extraneous-dependencies */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecoveryKeyDisplay } from './DeviceVerificationSetup';

const RECOVERY_KEY = 'recovery-key-secret-sentinel';

describe('RecoveryKeyDisplay', () => {
  it('masks the recovery key until the user explicitly reveals it', () => {
    const markup = renderToStaticMarkup(<RecoveryKeyDisplay recoveryKey={RECOVERY_KEY} />);

    expect(markup).not.toContain(RECOVERY_KEY);
    expect(markup).toContain('*'.repeat(RECOVERY_KEY.length));
    expect(markup).toContain('Show');
    expect(markup).not.toContain('Hide');
  });
});
