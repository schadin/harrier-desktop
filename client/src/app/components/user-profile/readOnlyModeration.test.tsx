import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CoreCapabilities } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { UserModeration } from './UserModeration';

const state = vi.hoisted(() => ({
  capabilities: {
    calls: false,
    threads: false,
    crypto: false,
    readOnly: false,
  } as CoreCapabilities,
}));

type Props = Record<string, unknown>;
type ContainerProps = Props & { children?: React.ReactNode };

vi.mock('folds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('folds')>();
  function Passthrough({ children, ...props }: ContainerProps) {
    return React.createElement('div', props, children);
  }
  function Button({ children, disabled, ...props }: ContainerProps) {
    return React.createElement('button', { type: 'button', ...props, disabled }, children);
  }
  function Input(props: Props) {
    return React.createElement('input', props);
  }

  return {
    ...actual,
    Box: Passthrough,
    Text: Passthrough,
    Input,
    Button,
    Icon: Passthrough,
    Spinner: Passthrough,
    config: { space: { S200: '8px' } },
    color: { Critical: { Main: 'red' } },
  };
});

vi.mock('../../hooks/useCore', () => ({
  useCore: () => ({ capabilities: state.capabilities, rooms: {} }),
}));

vi.mock('../../hooks/useRoom', () => ({
  useRoomId: () => '!room:example.org',
}));

vi.mock('../../hooks/useAsyncCallback', () => ({
  AsyncStatus: { Idle: 'idle', Loading: 'loading', Success: 'success', Error: 'error' },
  useAsyncCallback: () => [{ status: 'idle' }, vi.fn()],
}));

vi.mock('../../state/hooks/settings', () => ({
  useSetting: () => [false, vi.fn()],
}));

vi.mock('../../state/settings', () => ({
  settingsAtom: {},
}));

vi.mock('../../styles/Text.css', () => ({
  BreakWord: 'break-word',
}));

vi.mock('../cutout-card', () => ({
  CutoutCard: ({ children }: ContainerProps) => React.createElement('div', null, children),
}));

vi.mock('../setting-tile', () => ({
  SettingTile: ({ children }: ContainerProps) => React.createElement('div', null, children),
}));

const render = (readOnly: boolean) => {
  state.capabilities = { calls: false, threads: false, crypto: false, readOnly };
  return renderToStaticMarkup(
    React.createElement(UserModeration, {
      userId: '@user:example.org',
      canKick: true,
      canBan: true,
      canInvite: true,
    })
  );
};

describe('read-only moderation actions', () => {
  it('does not expose enabled moderation actions when readOnly is true', () => {
    const markup = render(true);

    if (markup.includes('Kick')) {
      expect(markup).toContain('disabled=""');
    }
    expect(markup).not.toContain('>Kick</button>');
  });

  it('keeps moderation actions enabled when readOnly is false', () => {
    const markup = render(false);

    expect(markup).toContain('Kick');
    expect(markup).not.toContain('disabled=""');
  });
});
