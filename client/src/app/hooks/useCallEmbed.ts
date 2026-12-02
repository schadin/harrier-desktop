import { createContext, RefObject, useCallback, useContext, useEffect, useState } from 'react';
import { useSetAtom } from 'jotai';
import type { CallWidgetLaunch, HarrierCore } from '@harrier/core';
import { CallEmbed, ElementWidgetActions, useClientWidgetApiEvent } from '../plugins/call';
import { ThemeKind, useTheme } from './useTheme';
import { callEmbedAtom } from '../state/callEmbed';
import { useResizeObserver } from './useResizeObserver';
import { CallControlState } from '../plugins/call/CallControlState';
import { hasCallSupport, useCoreCallSession } from './useCall';
import { CallPreferences } from '../state/callPreferences';
import { useCore } from './useCore';
import { trimTrailingSlash } from '../utils/common';

const CallEmbedContext = createContext<CallEmbed | undefined>(undefined);

export const CallEmbedContextProvider = CallEmbedContext.Provider;

export const useCallEmbed = (): CallEmbed | undefined => {
  const callEmbed = useContext(CallEmbedContext);

  return callEmbed;
};

const CallEmbedRefContext = createContext<RefObject<HTMLDivElement> | undefined>(undefined);
export const CallEmbedRefContextProvider = CallEmbedRefContext.Provider;
export const useCallEmbedRef = (): RefObject<HTMLDivElement> => {
  const ref = useContext(CallEmbedRefContext);
  if (!ref) {
    throw new Error('CallEmbedRef is not provided!');
  }
  return ref;
};

export const buildCallEntryUrl = (): string =>
  new URL(
    `${trimTrailingSlash(import.meta.env.BASE_URL)}/public/element-call/index.html`,
    window.location.origin
  ).href;

export const createCallEmbed = (
  core: HarrierCore,
  launch: CallWidgetLaunch,
  container: HTMLElement,
  pref?: CallPreferences
): CallEmbed => {
  const result = core.calls?.openWidget(launch);
  if (!result) {
    throw new Error('Calls are not supported');
  }
  if (!result.ok) {
    throw result.error;
  }

  const controlState = pref
    ? new CallControlState(pref.microphone, pref.video, pref.sound)
    : undefined;

  try {
    return new CallEmbed(launch.roomId, result.value, container, controlState);
  } catch (error) {
    result.value.dispose();
    throw error;
  }
};

export const useCallStart = () => {
  const core = useCore();
  const theme = useTheme();
  const setCallEmbed = useSetAtom(callEmbedAtom);
  const callEmbedRef = useCallEmbedRef();

  return useCallback(
    (roomId: string, pref?: CallPreferences): void => {
      if (!hasCallSupport(core)) return;

      const container = callEmbedRef.current;
      if (!container) {
        throw new Error('Failed to start call, No embed container element found!');
      }

      const launch: CallWidgetLaunch = {
        roomId,
        video: pref?.video ?? false,
        theme: theme.kind === ThemeKind.Dark ? 'dark' : 'light',
        entryUrl: buildCallEntryUrl(),
      };

      const embed = createCallEmbed(core, launch, container, pref);
      setCallEmbed(embed);
    },
    [core, theme.kind, setCallEmbed, callEmbedRef]
  );
};

export const useCallJoined = (embed?: CallEmbed): boolean => {
  const [joined, setJoined] = useState(embed?.joined ?? false);

  useClientWidgetApiEvent(
    embed?.call,
    ElementWidgetActions.JoinCall,
    useCallback(() => {
      setJoined(true);
    }, [])
  );

  useEffect(() => {
    if (!embed) {
      setJoined(false);
    }
  }, [embed]);

  return joined;
};

export const useCallHangupEvent = (embed: CallEmbed, callback: () => void) => {
  useClientWidgetApiEvent(embed.call, ElementWidgetActions.HangupCall, callback);
  useClientWidgetApiEvent(embed.call, ElementWidgetActions.Close, callback);
};

export const useCallMemberSoundSync = (embed: CallEmbed) => {
  const callSession = useCoreCallSession(embed.roomId);
  useEffect(() => {
    embed.control.applySound();
  }, [embed, callSession?.participants.length]);
};

export const useCallThemeSync = (embed: CallEmbed) => {
  const theme = useTheme();

  useEffect(() => {
    const name = theme.kind === ThemeKind.Dark ? 'dark' : 'light';

    embed.setTheme(name);
  }, [theme.kind, embed]);
};

export const useCallEmbedPlacementSync = (containerViewRef: RefObject<HTMLDivElement>): void => {
  const callEmbedRef = useCallEmbedRef();

  const syncCallEmbedPlacement = useCallback(() => {
    const embedEl = callEmbedRef.current;
    const container = containerViewRef.current;
    if (!embedEl || !container) return;

    embedEl.style.top = `${container.offsetTop}px`;
    embedEl.style.left = `${container.offsetLeft}px`;
    embedEl.style.width = `${container.clientWidth}px`;
    embedEl.style.height = `${container.clientHeight}px`;
  }, [callEmbedRef, containerViewRef]);

  useResizeObserver(
    syncCallEmbedPlacement,
    useCallback(() => containerViewRef.current, [containerViewRef])
  );
};
