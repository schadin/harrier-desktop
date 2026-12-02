import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSnapshotStore, type HarrierCore, type IncomingCallView } from '@harrier/core';
import { CoreProvider } from '../hooks/useCore';

import { CallEmbedProvider } from './CallEmbedProvider';

const startCall = vi.fn();
const navigateRoom = vi.fn();
const dismissIncoming = vi.fn(async () => ({ ok: true, value: undefined }));
const decline = vi.fn(async () => ({ ok: true, value: undefined }));
const buttonClicks: Array<() => void | Promise<void>> = [];
let roomIsDirect = false;
let joinedMock = false;

vi.mock('../hooks/useCallEmbed', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const MockReact = require('react');
  const Ctx = MockReact.createContext(undefined);
  const RefCtx = MockReact.createContext(undefined);
  return {
    CallEmbedContextProvider: ({ value, children }: any) =>
      MockReact.createElement(Ctx.Provider, { value }, children),
    CallEmbedRefContextProvider: ({ value, children }: any) =>
      MockReact.createElement(RefCtx.Provider, { value }, children),
    useCallEmbed: () => MockReact.useContext(Ctx),
    useCallEmbedRef: () => {
      const ref = MockReact.useContext(RefCtx);
      if (!ref) throw new Error('no ref');
      return ref;
    },
    useCallStart: () => startCall,
    useCallJoined: () => joinedMock,
    useCallMemberSoundSync: () => undefined,
    useCallThemeSync: () => undefined,
    useCallHangupEvent: () => undefined,
  };
});

vi.mock('../hooks/useRoomNavigate', () => ({
  useRoomNavigate: () => ({ navigateRoom }),
}));

vi.mock('../hooks/useCoreRoom', () => ({
  useCoreRoom: (roomId: string) => ({
    roomId,
    name: roomIsDirect ? 'DM' : 'Room',
    isDirect: roomIsDirect,
    roomType: roomIsDirect ? 'dm' : 'room',
    joinRule: 'invite',
  }),
}));

vi.mock('../hooks/router/useSelectedRoom', () => ({ useSelectedRoom: () => undefined }));
vi.mock('../hooks/useScreenSize', () => ({
  ScreenSize: { Desktop: 'Desktop', Mobile: 'Mobile' },
  useScreenSizeContext: () => 'Desktop',
}));
vi.mock('../hooks/useLivekitSupport', () => ({ useLivekitSupport: () => true }));
vi.mock('../utils/rtc', () => ({ webRTCSupported: () => true }));
vi.mock('../utils/coreMedia', () => ({
  toMediaRef: () => undefined,
  useMediaSource: () => undefined,
}));
vi.mock('./room-avatar', () => ({ RoomAvatar: () => null, RoomIcon: () => null }));
vi.mock('../styles/Animations.css', () => ({ CallAvatarAnimation: 'anim' }));
vi.mock('../../../public/sound/call.ogg', () => ({ default: 'call.ogg' }));
vi.mock('focus-trap-react', () => ({ default: ({ children }: any) => children }));

vi.mock('folds', () => {
  function Passthrough({ children, ...props }: any) {
    return React.createElement('div', props, children);
  }
  function Btn({ children, onClick, ...props }: any) {
    if (onClick) buttonClicks.push(onClick);
    return React.createElement('button', { type: 'button', ...props }, children);
  }
  return {
    Avatar: Passthrough,
    Box: Passthrough,
    Button: Btn,
    Dialog: Passthrough,
    Overlay: Passthrough,
    OverlayBackdrop: Passthrough,
    OverlayCenter: Passthrough,
    Text: Passthrough,
    Icon: Passthrough,
    color: { Critical: { Main: 'red' } },
    config: { space: { S400: '1rem' } },
    Icons: { Cross: 'x', Phone: 'p', VideoCamera: 'v' },
    toRem: (n: number) => `${n}rem`,
  };
});

const makeIncoming = (overrides: Partial<IncomingCallView> = {}): IncomingCallView => ({
  roomId: '!r:ex',
  sender: '@a:ex',
  senderTs: 1,
  lifetime: 60000,
  notificationType: 'notification',
  intent: 'video',
  refEventId: '$ref',
  ...overrides,
});

const makeCore = (incoming: IncomingCallView | null, capabilitiesCalls = true): HarrierCore =>
  ({
    capabilities: { calls: capabilitiesCalls, threads: true, crypto: true },
    calls: capabilitiesCalls
      ? {
          active: createSnapshotStore([]),
          incoming: createSnapshotStore(incoming),
          session: () => createSnapshotStore(null),
          openWidget: vi.fn(),
          decline,
          dismissIncoming,
        }
      : undefined,
  } as unknown as HarrierCore);

describe('CallEmbedProvider incoming', () => {
  beforeEach(() => {
    roomIsDirect = false;
    joinedMock = false;
    startCall.mockClear();
    navigateRoom.mockClear();
    dismissIncoming.mockClear();
    decline.mockClear();
    buttonClicks.length = 0;
  });

  it('capability unavailable hides popup and does not call commands', () => {
    const core = makeCore(makeIncoming(), false);
    const html = renderToStaticMarkup(
      <CoreProvider value={core}>
        <CallEmbedProvider />
      </CoreProvider>
    );
    expect(html).not.toContain('Incoming Call');
    expect(dismissIncoming).not.toHaveBeenCalled();
    expect(decline).not.toHaveBeenCalled();
  });

  it('answer starts call, dismisses captured ref, and navigates', async () => {
    const core = makeCore(makeIncoming({ intent: 'video', refEventId: '$refA' }), true);
    renderToStaticMarkup(
      <CoreProvider value={core}>
        <CallEmbedProvider />
      </CoreProvider>
    );
    expect(buttonClicks.length).toBe(2);
    await buttonClicks[0]();
    expect(startCall).toHaveBeenCalledWith('!r:ex', { microphone: true, video: true, sound: true });
    expect(dismissIncoming).toHaveBeenCalledWith('$refA');
    expect(navigateRoom).toHaveBeenCalledWith('!r:ex');
  });

  it('group ignore only dismisses; dm reject declines then dismisses', async () => {
    roomIsDirect = false;
    let core = makeCore(makeIncoming({ refEventId: '$refG' }), true);
    renderToStaticMarkup(
      <CoreProvider value={core}>
        <CallEmbedProvider />
      </CoreProvider>
    );
    await buttonClicks[1](); // ignore
    expect(dismissIncoming).toHaveBeenCalledWith('$refG');
    expect(decline).not.toHaveBeenCalled();

    roomIsDirect = true;
    startCall.mockClear();
    navigateRoom.mockClear();
    dismissIncoming.mockClear();
    decline.mockClear();
    buttonClicks.length = 0;
    core = makeCore(makeIncoming({ refEventId: '$refD' }), true);
    renderToStaticMarkup(
      <CoreProvider value={core}>
        <CallEmbedProvider />
      </CoreProvider>
    );
    await buttonClicks[1](); // reject for DM
    expect(decline).toHaveBeenCalledWith('!r:ex', '$refD');
    expect(dismissIncoming).toHaveBeenCalledWith('$refD');
  });

  it('joined call hides incoming popup', () => {
    joinedMock = true;
    const core = makeCore(makeIncoming({ refEventId: '$refJ' }), true);
    const html = renderToStaticMarkup(
      <CoreProvider value={core}>
        <CallEmbedProvider />
      </CoreProvider>
    );
    expect(html).not.toContain('Incoming Call');
    expect(buttonClicks.length).toBe(0);
  });
});
