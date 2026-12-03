import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CoreCapabilities } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { RoomProfileEdit } from './RoomProfile';

vi.hoisted(() => {
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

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
    Avatar: Passthrough,
    Box: Passthrough,
    Text: Passthrough,
    Button,
    Input,
    TextArea: Input,
    Icon: Passthrough,
    Spinner: Passthrough,
    config: { space: { S300: '12px' } },
    color: { Critical: { Main: 'red' } },
  };
});

vi.mock('../../../hooks/useCore', () => ({
  useCore: () => ({
    capabilities: state.capabilities,
    rooms: { sendState: vi.fn() },
  }),
}));

vi.mock('../../../hooks/useRoom', () => ({
  useRequiredCoreRoomFromContext: () => ({ roomId: '!room:example.org' }),
}));

vi.mock('../../../hooks/useCoreRoomMeta', () => ({
  useCoreRoomMeta: () => ({ joinRule: 'invite' }),
}));

vi.mock('../../../hooks/useCoreSession', () => ({
  useCoreSession: () => ({ userId: '@me:example.org', deviceId: 'device', ready: true }),
}));

vi.mock('../../../hooks/useCoreRoomState', () => ({
  sendRoomState: vi.fn(),
}));

vi.mock('../../../hooks/useMediaAuthentication', () => ({
  useMediaAuthentication: () => false,
}));

vi.mock('../../../hooks/useObjectURL', () => ({
  useObjectURL: () => undefined,
}));

vi.mock('../../../hooks/useFilePicker', () => ({
  useFilePicker: () => vi.fn(),
}));

vi.mock('../../../hooks/useAlive', () => ({
  useAlive: () => () => true,
}));

vi.mock('../../../hooks/useAsyncCallback', () => ({
  AsyncStatus: { Idle: 'idle', Loading: 'loading', Success: 'success', Error: 'error' },
  useAsyncCallback: () => [{ status: 'idle' }, vi.fn()],
}));

vi.mock('../../../utils/coreMedia', () => ({
  toMediaRef: () => '',
  useMediaUrl: () => undefined,
}));

vi.mock('../../../plugins/react-custom-html-parser', () => ({
  LINKIFY_OPTS: {},
}));

vi.mock('../../../components/sequence-card', () => ({
  SequenceCard: ({ children }: ContainerProps) => React.createElement('div', null, children),
}));

vi.mock('../../../components/upload-card', () => ({
  CompactUploadCardRenderer: () => null,
}));

vi.mock('../../../components/room-avatar', () => ({
  RoomAvatar: () => null,
  RoomIcon: () => null,
}));

vi.mock('../../../state/upload', () => ({
  createUploadAtom: vi.fn(),
}));

vi.mock('../../room-settings/styles.css', () => ({
  SequenceCardStyle: 'sequence-card',
}));

const render = (readOnly: boolean) => {
  state.capabilities = { calls: false, threads: false, crypto: false, readOnly };
  return renderToStaticMarkup(
    React.createElement(RoomProfileEdit, {
      canEditAvatar: true,
      canEditName: true,
      canEditTopic: true,
      name: 'Room',
      topic: 'Topic',
      onClose: vi.fn(),
    })
  );
};

describe('read-only room settings', () => {
  it('makes profile fields read-only and disables save when readOnly is true', () => {
    const markup = render(true);
    const lower = markup.toLowerCase();

    expect(lower).toContain('readonly');
    expect(lower).toContain('disabled=""');
  });

  it('keeps profile editing available when readOnly is false', () => {
    const markup = render(false);
    const lower = markup.toLowerCase();

    expect(lower).not.toContain('readonly');
    expect(lower).not.toContain('disabled=""');
  });
});
