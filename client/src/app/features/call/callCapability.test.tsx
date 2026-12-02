import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HarrierCore } from '@harrier/core';
import { CoreProvider } from '../../hooks/useCore';

import { PrescreenControls } from './PrescreenControls';

vi.hoisted(() => {
  (globalThis as any).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

vi.mock('folds', () => {
  function P({ children, ...p }: any) {
    return React.createElement('div', p, children);
  }
  function Btn({ children, disabled, ...p }: any) {
    return React.createElement('button', { type: 'button', disabled, ...p }, children);
  }
  return { Box: P, Button: Btn, Icon: P, Icons: { Phone: 'p' }, Spinner: P, Text: P };
});
vi.mock('../../hooks/useRoom', () => ({
  useRoomId: () => '!r:ex',
  useRequiredCoreRoomFromContext: () => ({}),
}));
vi.mock('../../hooks/useCallEmbed', () => ({
  useCallEmbed: () => undefined,
  useCallJoined: () => false,
  useCallStart: () => vi.fn(),
}));
vi.mock('../../state/hooks/callPreferences', () => ({
  useCallPreferences: () => ({
    microphone: true,
    video: false,
    sound: true,
    toggleMicrophone: vi.fn(),
    toggleVideo: vi.fn(),
    toggleSound: vi.fn(),
  }),
}));
vi.mock('../../components/sequence-card', () => ({
  SequenceCard: ({ children, ...p }: any) => React.createElement('div', p, children),
}));
vi.mock('./Controls', () => ({
  ChatButton: () => null,
  ControlDivider: () => null,
  MicrophoneButton: () => null,
  SoundButton: () => null,
  VideoButton: () => null,
}));
vi.mock('./styles.css', () => ({ ControlCard: 'cc' }));

describe('call capability gating', () => {
  it('PrescreenControls Join is disabled when canJoin is false', () => {
    const core = { capabilities: { calls: false }, calls: undefined } as unknown as HarrierCore;
    const html = renderToStaticMarkup(
      <CoreProvider value={core}>
        <PrescreenControls canJoin={false} />
      </CoreProvider>
    );
    expect(html).toContain('disabled');
  });
});
