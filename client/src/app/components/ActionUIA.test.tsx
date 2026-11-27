/* eslint-disable import/no-extraneous-dependencies */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createSnapshotStore,
  type HarrierCore,
  type SessionView,
  type UIAChallengeView,
  type UIAFlowView,
} from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CoreProvider } from '../hooks/useCore';
import { ActionUIA } from './ActionUIA';

vi.mock('./UIAFlowOverlay', () => ({
  UIAFlowOverlay: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('./uia-stages', () => ({
  PasswordStage: ({ userId, stageData }: { userId: string; stageData: { session?: string } }) => (
    <div>{`password:${userId}:${stageData.session}`}</div>
  ),
  SSOStage: ({
    ssoRedirectURL,
    stageData,
  }: {
    ssoRedirectURL: string;
    stageData: { session?: string };
  }) => <div>{`sso:${ssoRedirectURL}:${stageData.session}`}</div>,
}));

const renderAction = (core: HarrierCore, authData: UIAChallengeView, ongoingFlow: UIAFlowView) =>
  renderToStaticMarkup(
    <CoreProvider value={core}>
      <ActionUIA
        authData={authData}
        ongoingFlow={ongoingFlow}
        action={() => undefined}
        onCancel={() => undefined}
      />
    </CoreProvider>
  );

const createCore = (fallbackAuthUrl: string | null): HarrierCore => {
  const session = createSnapshotStore<SessionView | null>({
    userId: '@tester:example.org',
    deviceId: 'DEVICE',
    ready: true,
  });
  return {
    auth: {
      session,
      fallbackAuthUrl: vi.fn(() => fallbackAuthUrl),
    },
  } as unknown as HarrierCore;
};

describe('ActionUIA core fallback integration', () => {
  it('uses the core fallback URL and preserves the special UIA session for SSO', () => {
    const session = 'uia session+/=&?';
    const fallback = `https://matrix.example.org/auth/m.login.sso/fallback?session=${encodeURIComponent(
      session
    )}`;
    const core = createCore(fallback);
    const markup = renderAction(
      core,
      { session, flows: [{ stages: ['m.login.sso'] }] },
      { stages: ['m.login.sso'] }
    );

    expect(core.auth.fallbackAuthUrl).toHaveBeenCalledWith('m.login.sso', session);
    expect(markup).toContain(`sso:${fallback}:uia session+/=&amp;?`);
  });

  it('hides SSO when the core cannot build a fallback URL', () => {
    const core = createCore(null);
    const markup = renderAction(
      core,
      { session: 'uia-session', flows: [{ stages: ['m.login.sso'] }] },
      { stages: ['m.login.sso'] }
    );

    expect(core.auth.fallbackAuthUrl).toHaveBeenCalledWith('m.login.sso', 'uia-session');
    expect(markup).not.toContain('sso:');
  });

  it('passes the core session user id to the password stage', () => {
    const core = createCore(null);
    const markup = renderAction(
      core,
      { session: 'uia-session', flows: [{ stages: ['m.login.password'] }] },
      { stages: ['m.login.password'] }
    );

    expect(markup).toContain('password:@tester:example.org:uia-session');
    expect(core.auth.fallbackAuthUrl).not.toHaveBeenCalled();
  });
});
