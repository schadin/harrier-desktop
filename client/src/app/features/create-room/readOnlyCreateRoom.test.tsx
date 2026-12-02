import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CoreCapabilities } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CreateRoomForm } from './CreateRoom';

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
    TextArea: Passthrough,
    Switch: Passthrough,
    Chip: Passthrough,
    Button,
    Icon: Passthrough,
    Spinner: Passthrough,
    config: { space: { S300: '12px', S500: '20px' } },
    color: { Critical: { Main: 'red' } },
  };
});

vi.mock('../../hooks/useCore', () => ({
  useCore: () => ({ capabilities: state.capabilities, rooms: {} }),
}));

vi.mock('../../hooks/useCapabilities', () => ({
  useCapabilities: () => ({}),
}));

vi.mock('../../hooks/useAlive', () => ({
  useAlive: () => () => true,
}));

vi.mock('../../hooks/useAsyncCallback', () => ({
  AsyncStatus: { Idle: 'idle', Loading: 'loading', Success: 'success', Error: 'error' },
  useAsyncCallback: () => [{ status: 'idle' }, vi.fn()],
}));

vi.mock('../../components/create-room', () => ({
  AdditionalCreatorInput: () => null,
  createRoom: vi.fn(),
  CreateRoomAliasInput: () => null,
  CreateRoomAccess: { Private: 'private', Restricted: 'restricted', Public: 'public' },
  CreateRoomAccessSelector: () => null,
  CreateRoomType: { TextRoom: 'text', VoiceRoom: 'voice' },
  RoomVersionSelector: () => null,
  useAdditionalCreators: () => ({
    additionalCreators: [],
    addAdditionalCreator: vi.fn(),
    removeAdditionalCreator: vi.fn(),
  }),
}));

vi.mock('../../components/create-room/CreateRoomTypeSelector', () => ({
  CreateRoomTypeSelector: () => null,
}));

vi.mock('../../components/setting-tile', () => ({
  SettingTile: ({ children }: Props) => React.createElement('div', null, children),
}));

vi.mock('../../components/sequence-card', () => ({
  SequenceCard: ({ children }: Props) => React.createElement('div', null, children),
}));

vi.mock('../../utils/matrix', () => ({
  creatorsSupported: () => false,
  knockRestrictedSupported: () => false,
  knockSupported: () => false,
  restrictedSupported: () => false,
}));

vi.mock('../../utils/room', () => ({
  getRoomIconSrc: () => 'icon',
}));

vi.mock('../../utils/coreRoomActions', () => ({
  getCoreErrorData: () => undefined,
}));

const render = (readOnly: boolean) => {
  state.capabilities = { calls: false, threads: false, crypto: false, readOnly };
  return renderToStaticMarkup(React.createElement(CreateRoomForm, {}));
};

describe('read-only room creation', () => {
  it('disables the create action when readOnly is true', () => {
    const markup = render(true);

    expect(markup).toContain('Create');
    expect(markup).toContain('disabled=""');
  });

  it('keeps the create action enabled when readOnly is false', () => {
    const markup = render(false);

    expect(markup).toContain('Create');
    expect(markup).not.toContain('disabled=""');
  });
});
