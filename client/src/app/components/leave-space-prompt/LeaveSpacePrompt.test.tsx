import { CoreError } from '@harrier/core';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { AsyncStatus } from '../../hooks/useAsyncCallback';
import { LeaveSpacePrompt, leaveSpace, notifyOnLeaveSpaceSuccess } from './LeaveSpacePrompt';

type MockProps = { children?: React.ReactNode } & Record<string, unknown>;

const { mockLeaveState } = vi.hoisted(() => ({
  mockLeaveState: {
    current: { status: 'idle' as string, error: undefined as unknown },
  },
}));

vi.mock('folds', () => {
  function Passthrough({ children, ...props }: MockProps) {
    return React.createElement('div', props, children);
  }
  return {
    __esModule: true,
    Dialog: Passthrough,
    Overlay: Passthrough,
    OverlayCenter: Passthrough,
    OverlayBackdrop: Passthrough,
    Header: Passthrough,
    Box: Passthrough,
    Text: Passthrough,
    Button: Passthrough,
    Icon: Passthrough,
    IconButton: Passthrough,
    Spinner: Passthrough,
    Icons: { Cross: 'Cross' },
    config: { space: { S200: '8px', S400: '16px' }, borderWidth: { B300: '1px' } },
    color: { Critical: { Main: 'red' } },
  };
});

vi.mock('focus-trap-react', () => ({
  __esModule: true,
  default: function FocusTrapMock({ children }: MockProps) {
    return React.createElement(React.Fragment, null, children);
  },
}));

vi.mock('../../hooks/useCore', () => ({
  useCore: () => ({
    rooms: {
      leave: vi.fn(async () => ({ ok: true, value: undefined })),
    },
  }),
}));

vi.mock('../../hooks/useAsyncCallback', () => ({
  AsyncStatus: {
    Idle: 'idle',
    Loading: 'loading',
    Success: 'success',
    Error: 'error',
  },
  useAsyncCallback: () => [mockLeaveState.current, vi.fn()],
}));

describe('leaveSpace helper', () => {
  it('leaves the room through core and resolves on success', async () => {
    const leave = vi.fn(async () => ({ ok: true, value: undefined }));
    const core = { rooms: { leave } } as unknown as import('@harrier/core').HarrierCore;

    await expect(leaveSpace(core, '!space:example.org')).resolves.toBeUndefined();
    expect(leave).toHaveBeenCalledWith('!space:example.org');
  });

  it('throws normalized CoreError on failure', async () => {
    const error = new CoreError('forbidden', 'Nope', false, 403, 'M_FORBIDDEN');
    const leave = vi.fn(async () => ({ ok: false, error }));
    const core = { rooms: { leave } } as unknown as import('@harrier/core').HarrierCore;

    await expect(leaveSpace(core, '!space:example.org')).rejects.toBe(error);
  });
});

describe('LeaveSpacePrompt behavior', () => {
  beforeEach(() => {
    mockLeaveState.current = { status: AsyncStatus.Idle, error: undefined };
  });

  it('renders confirmation before leaving', () => {
    const html = renderToString(
      React.createElement(LeaveSpacePrompt, {
        roomId: '!space:example.org',
        onDone: vi.fn(),
        onCancel: vi.fn(),
      })
    );

    expect(html).toContain('Leave Space');
    expect(html).toContain('Are you sure you want to leave this space?');
    expect(html).toContain('Leave');
  });

  it('calls onDone on successful leave navigation', () => {
    const onDone = vi.fn();
    notifyOnLeaveSpaceSuccess(AsyncStatus.Success, onDone);
    expect(onDone).toHaveBeenCalledTimes(1);

    const onDoneIdle = vi.fn();
    notifyOnLeaveSpaceSuccess(AsyncStatus.Idle, onDoneIdle);
    expect(onDoneIdle).not.toHaveBeenCalled();
  });

  it('renders error UI when leave fails', () => {
    mockLeaveState.current = {
      status: AsyncStatus.Error,
      error: new CoreError('forbidden', 'Nope', false, 403, 'M_FORBIDDEN'),
    };

    const html = renderToString(
      React.createElement(LeaveSpacePrompt, {
        roomId: '!space:example.org',
        onDone: vi.fn(),
        onCancel: vi.fn(),
      })
    );

    expect(html).toContain('Failed to leave space!');
    expect(html).toContain('Nope');
  });
});
