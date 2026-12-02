import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CoreCapabilities } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { JoinAddressPrompt } from '../../components/join-address-prompt';
import { LeaveRoomPrompt } from '../../components/leave-room-prompt';

const state = vi.hoisted(() => ({
  capabilities: {
    calls: false,
    threads: false,
    crypto: false,
    readOnly: false,
  } as CoreCapabilities,
}));

type Props = { children?: React.ReactNode } & Record<string, unknown>;

vi.mock('folds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('folds')>();
  function Passthrough({ children, ...props }: Props) {
    return React.createElement('div', props, children);
  }
  function Button({ children, disabled, ...props }: Props) {
    return React.createElement('button', { type: 'button', ...props, disabled }, children);
  }

  return {
    ...actual,
    Box: Passthrough,
    Text: Passthrough,
    Input: Passthrough,
    Button,
    Icon: Passthrough,
    IconButton: Passthrough,
    Spinner: Passthrough,
    Overlay: Passthrough,
    OverlayBackdrop: Passthrough,
    OverlayCenter: Passthrough,
    Dialog: Passthrough,
    Header: Passthrough,
    config: { space: { S200: '8px', S400: '16px' }, borderWidth: { B300: '1px' } },
    color: { Critical: { Main: 'red' } },
  };
});

vi.mock('focus-trap-react', () => ({
  default: ({ children }: Props) => React.createElement(React.Fragment, null, children),
}));

vi.mock('../../hooks/useCore', () => ({
  useCore: () => ({
    capabilities: state.capabilities,
    rooms: { leave: vi.fn(async () => ({ ok: true, value: undefined })) },
  }),
}));

vi.mock('../../hooks/useAsyncCallback', () => ({
  AsyncStatus: { Idle: 'idle', Loading: 'loading', Success: 'success', Error: 'error' },
  useAsyncCallback: () => [{ status: 'idle' }, vi.fn()],
}));

vi.mock('../../utils/keyboard', () => ({
  stopPropagation: vi.fn(),
}));

const render = (readOnly: boolean, node: React.ReactElement) => {
  state.capabilities = { calls: false, threads: false, crypto: false, readOnly };
  return renderToStaticMarkup(node);
};

describe('read-only room join and leave actions', () => {
  it('disables joining a room by address when readOnly is true', () => {
    const node = React.createElement(JoinAddressPrompt, { onOpen: vi.fn(), onCancel: vi.fn() });

    expect(render(true, node)).toContain('disabled=""');
    expect(render(false, node)).not.toContain('disabled=""');
  });

  it('disables leaving a room when readOnly is true', () => {
    const node = React.createElement(LeaveRoomPrompt, {
      roomId: '!room:example.org',
      onDone: vi.fn(),
      onCancel: vi.fn(),
    });

    expect(render(true, node)).toContain('disabled=""');
    expect(render(false, node)).not.toContain('disabled=""');
  });
});
