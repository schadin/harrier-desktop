import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CoreCapabilities } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { RoomView } from './RoomView';

vi.hoisted(() => {
  (globalThis as { window: unknown }).window = {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
});

const capabilities = vi.hoisted(() => ({
  current: { calls: false, threads: false, crypto: false, readOnly: false } as CoreCapabilities,
}));

vi.mock('folds', () => {
  function Passthrough({
    children,
    ...props
  }: { children?: React.ReactNode } & Record<string, unknown>) {
    return React.createElement('div', props, children);
  }

  return {
    Box: Passthrough,
    Text: Passthrough,
    config: { space: { S100: '4px', S200: '8px', S400: '16px' } },
  };
});

vi.mock('slate-react', () => ({
  ReactEditor: { focus: vi.fn() },
}));

vi.mock('is-hotkey', () => ({
  isKeyHotkey: () => false,
}));

vi.mock('jotai', () => ({
  useAtomValue: () => 0,
}));

vi.mock('../../hooks/useCore', () => ({
  useCore: () => ({ capabilities: capabilities.current }),
}));

vi.mock('../../hooks/useCoreSession', () => ({
  useCoreSession: () => ({ userId: '@me:example.org', deviceId: 'device', ready: true }),
}));

vi.mock('../../hooks/useCoreRoomState', () => ({
  useCoreRoomState: () => undefined,
}));

vi.mock('../../hooks/usePowerLevels', () => ({
  usePowerLevelsContext: () => ({}),
}));

vi.mock('../../hooks/useRoomPermissions', () => ({
  useRoomPermissions: () => ({ event: () => true }),
}));

vi.mock('../../hooks/useRoomCreators', () => ({
  useRoomCreators: () => [],
}));

vi.mock('../../hooks/useRoom', () => ({
  useIsDirectRoom: () => false,
  useRequiredCoreRoomFromContext: () => ({}),
  useRoomId: () => '!room:example.org',
}));

vi.mock('../../hooks/useKeyDown', () => ({
  useKeyDown: () => undefined,
}));

vi.mock('../../state/hooks/settings', () => ({
  useSetting: () => [false, vi.fn()],
}));

vi.mock('../../state/settings', () => ({
  settingsAtom: {},
}));

vi.mock('../../state/messageInputFocus', () => ({
  messageInputFocusAtom: {},
}));

vi.mock('../../state/searchModal', () => ({
  searchModalAtom: {},
}));

vi.mock('../../utils/dom', () => ({
  editableActiveElement: () => false,
}));

vi.mock('../../components/editor', () => ({
  useEditor: () => ({}),
}));

vi.mock('../../components/page', () => ({
  Page: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children),
}));

vi.mock('./RoomTimeline', () => ({
  RoomTimeline: () => null,
}));

vi.mock('./RoomViewTyping', () => ({
  RoomViewTyping: () => null,
}));

vi.mock('./RoomTombstone', () => ({
  RoomTombstone: () => null,
}));

vi.mock('./RoomViewFollowing', () => ({
  RoomViewFollowing: () => null,
  RoomViewFollowingPlaceholder: () => null,
}));

vi.mock('./RoomInput', () => ({
  RoomInput: () => React.createElement('div', { 'data-room-input': 'true' }),
}));

vi.mock('./RoomInputPlaceholder', () => ({
  RoomInputPlaceholder: ({
    children,
    ...props
  }: { children?: React.ReactNode } & Record<string, unknown>) =>
    React.createElement('div', props, children),
}));

const renderRoomView = (readOnly: boolean) => {
  capabilities.current = { calls: false, threads: false, crypto: false, readOnly };
  return renderToStaticMarkup(React.createElement(RoomView, {}));
};

describe('read-only composer', () => {
  it('does not render the composer and explains read-only mode', () => {
    const markup = renderRoomView(true);

    expect(markup).not.toContain('data-room-input');
    expect(markup.toLowerCase()).toContain('read-only');
  });

  it('keeps the current composer when readOnly is false', () => {
    const markup = renderRoomView(false);

    expect(markup).toContain('data-room-input');
    expect(markup.toLowerCase()).not.toContain('read-only');
  });
});
