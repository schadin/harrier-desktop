/* eslint-disable jsx-a11y/media-has-caption */
import React, { ReactNode, useCallback, useEffect, useRef } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import FocusTrap from 'focus-trap-react';
import {
  Avatar,
  Box,
  Button,
  color,
  config,
  Dialog,
  Icon,
  Icons,
  Overlay,
  OverlayBackdrop,
  OverlayCenter,
  Text,
  toRem,
} from 'folds';
import type { EventId, IncomingCallView, RoomId } from '@harrier/core';
import {
  CallEmbedContextProvider,
  CallEmbedRefContextProvider,
  useCallHangupEvent,
  useCallJoined,
  useCallMemberSoundSync,
  useCallStart,
  useCallThemeSync,
} from '../hooks/useCallEmbed';
import { callChatAtom, callEmbedAtom } from '../state/callEmbed';
import { CallEmbed } from '../plugins/call';
import { useSelectedRoom } from '../hooks/router/useSelectedRoom';
import { ScreenSize, useScreenSizeContext } from '../hooks/useScreenSize';
import CallSound from '../../../public/sound/call.ogg';
import { hasCallSupport, useCoreCallSession, useCoreIncomingCall } from '../hooks/useCall';
import { useCoreRoom } from '../hooks/useCoreRoom';
import { toMediaRef, useMediaSource } from '../utils/coreMedia';
import { RoomAvatar, RoomIcon } from './room-avatar';
import { useRoomNavigate } from '../hooks/useRoomNavigate';
import { useLivekitSupport } from '../hooks/useLivekitSupport';
import { CallAvatarAnimation } from '../styles/Animations.css';
import { webRTCSupported } from '../utils/rtc';
import { useCore } from '../hooks/useCore';

type IncomingCallProps = {
  info: IncomingCallView;
  onIgnore: (refEventId: EventId) => void;
  onAnswer: (roomId: RoomId, refEventId: EventId, video: boolean) => void;
  onReject: (roomId: RoomId, refEventId: EventId) => void;
};

function IncomingCall({ info, onIgnore, onAnswer, onReject }: IncomingCallProps) {
  const room = useCoreRoom(info.roomId);
  const session = useCoreCallSession(info.roomId);
  const livekitSupported = useLivekitSupport();
  const rtcSupported = webRTCSupported();
  const canAnswer = livekitSupported && rtcSupported;

  const audioRef = useRef<HTMLAudioElement>(null);

  const dm = room?.isDirect ?? false;
  const roomName = room?.name ?? info.roomId;
  const roomAvatar = dm ? room?.dmAvatarMxc : room?.avatarMxc;
  const avatarUrl = useMediaSource(
    roomAvatar ? toMediaRef(roomAvatar, { width: 96, height: 96, resizeMethod: 'crop' }) : undefined
  );

  useEffect(() => {
    if (session && session.participants.length === 0) {
      onIgnore(info.refEventId);
    }
  }, [session, onIgnore, info.refEventId]);

  const playSound = useCallback(() => {
    const audioElement = audioRef.current;
    audioElement?.play();
  }, []);

  useEffect(() => {
    if (info.notificationType === 'ring') {
      playSound();
    }
  }, [playSound, info.notificationType]);

  if (!room) return null;

  return (
    <>
      <Overlay open backdrop={<OverlayBackdrop />}>
        <OverlayCenter>
          <FocusTrap
            focusTrapOptions={{
              initialFocus: false,
              onDeactivate: () => onIgnore(info.refEventId),
              clickOutsideDeactivates: false,
              escapeDeactivates: false,
            }}
          >
            <Dialog style={{ maxWidth: toRem(324) }}>
              <Box style={{ padding: config.space.S400 }} direction="Column" gap="700">
                <Text size="T200" align="Center">
                  {info.sender}
                </Text>
                <Box direction="Column" gap="500" alignItems="Center">
                  <Box shrink="No">
                    <Avatar size="500" className={CallAvatarAnimation}>
                      <RoomAvatar
                        roomId={room.roomId}
                        src={avatarUrl}
                        alt={roomName}
                        renderFallback={() => (
                          <RoomIcon
                            roomType={room.roomType}
                            size="400"
                            joinRule={room.joinRule}
                            filled
                          />
                        )}
                      />
                    </Avatar>
                  </Box>
                  <Box grow="Yes" direction="Column" gap="100" alignItems="Center">
                    <Text size="H3" align="Center" truncate>
                      {roomName}
                    </Text>
                    <Text size="T300" align="Center">
                      Incoming Call
                    </Text>
                  </Box>
                </Box>
                {!livekitSupported && (
                  <Text
                    style={{ margin: 'auto', color: color.Critical.Main }}
                    size="L400"
                    align="Center"
                  >
                    Your homeserver does not support calling.
                  </Text>
                )}
                {!webRTCSupported() && (
                  <Text
                    style={{ margin: 'auto', color: color.Critical.Main }}
                    size="L400"
                    align="Center"
                  >
                    Your browser does not support WebRTC, which is required for calling.
                  </Text>
                )}
                <Box direction="Column" gap="300">
                  <Button
                    style={{ flexGrow: 1 }}
                    variant="Success"
                    size="400"
                    radii="400"
                    onClick={() => onAnswer(info.roomId, info.refEventId, info.intent === 'video')}
                    before={
                      <Icon
                        size="200"
                        src={info.intent === 'video' ? Icons.VideoCamera : Icons.Phone}
                        filled
                      />
                    }
                    disabled={!canAnswer}
                  >
                    <Text as="span" size="B400">
                      Answer
                    </Text>
                  </Button>
                  <Button
                    style={{ flexGrow: 1 }}
                    variant="Success"
                    fill="Soft"
                    size="400"
                    radii="400"
                    onClick={() =>
                      dm ? onReject(info.roomId, info.refEventId) : onIgnore(info.refEventId)
                    }
                    before={<Icon size="200" src={Icons.Cross} filled />}
                  >
                    <Text as="span" size="B400">
                      {dm ? 'Reject' : 'Ignore'}
                    </Text>
                  </Button>
                </Box>
              </Box>
            </Dialog>
          </FocusTrap>
        </OverlayCenter>
      </Overlay>
      <audio ref={audioRef} loop style={{ display: 'none' }}>
        <source src={CallSound} type="audio/ogg" />
      </audio>
    </>
  );
}

type IncomingCallListenerProps = {
  callEmbed?: CallEmbed;
  joined?: boolean;
};

function IncomingCallListener({ callEmbed, joined }: IncomingCallListenerProps) {
  const core = useCore();
  const incoming = useCoreIncomingCall();
  const startCall = useCallStart();
  const { navigateRoom } = useRoomNavigate();

  const handleIgnore = useCallback(
    (refEventId: EventId) => {
      core.calls?.dismissIncoming(refEventId).catch(() => undefined);
    },
    [core]
  );

  const handleReject = useCallback(
    async (roomId: RoomId, refEventId: EventId) => {
      try {
        await core.calls?.decline(roomId, refEventId);
      } catch {
        /* contain decline failure; dismiss still attempted */
      } finally {
        try {
          await core.calls?.dismissIncoming(refEventId);
        } catch {
          /* contain dismiss failure */
        }
      }
    },
    [core]
  );

  const handleAnswer = useCallback(
    async (roomId: RoomId, refEventId: EventId, video: boolean) => {
      try {
        startCall(roomId, { microphone: true, video, sound: true });
      } catch {
        /* contain start failure */
      }
      try {
        await core.calls?.dismissIncoming(refEventId);
      } catch {
        /* contain dismiss failure */
      }
      try {
        navigateRoom(roomId);
      } catch {
        /* contain navigation failure */
      }
    },
    [core, startCall, navigateRoom]
  );

  if (!hasCallSupport(core) || !incoming || joined || callEmbed?.roomId === incoming.roomId) {
    return null;
  }

  return (
    <IncomingCall
      info={incoming}
      onIgnore={handleIgnore}
      onAnswer={handleAnswer}
      onReject={handleReject}
    />
  );
}

function CallUtils({ embed }: { embed: CallEmbed }) {
  const setCallEmbed = useSetAtom(callEmbedAtom);

  useCallMemberSoundSync(embed);
  useCallThemeSync(embed);
  useCallHangupEvent(
    embed,
    useCallback(() => {
      setCallEmbed(undefined);
    }, [setCallEmbed])
  );

  return null;
}

type CallEmbedProviderProps = {
  children?: ReactNode;
};

export function CallEmbedProvider({ children }: CallEmbedProviderProps) {
  const callEmbed = useAtomValue(callEmbedAtom);
  const callEmbedRef = useRef<HTMLDivElement>(null);
  const joined = useCallJoined(callEmbed);

  const selectedRoom = useSelectedRoom();
  const chat = useAtomValue(callChatAtom);
  const screenSize = useScreenSizeContext();

  const chatOnlyView = chat && screenSize !== ScreenSize.Desktop;

  const callVisible = callEmbed && selectedRoom === callEmbed.roomId && joined && !chatOnlyView;

  return (
    <CallEmbedContextProvider value={callEmbed}>
      {callEmbed && <CallUtils embed={callEmbed} />}
      <CallEmbedRefContextProvider value={callEmbedRef}>
        <IncomingCallListener callEmbed={callEmbed} joined={joined} />
        {children}
      </CallEmbedRefContextProvider>
      <div
        data-call-embed-container
        style={{
          visibility: callVisible ? undefined : 'hidden',
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '50%',
        }}
        ref={callEmbedRef}
      />
    </CallEmbedContextProvider>
  );
}
