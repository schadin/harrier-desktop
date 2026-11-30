/* eslint-disable react/destructuring-assignment */
import React, { MouseEventHandler, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Avatar,
  Box,
  Chip,
  Header,
  Icon,
  IconButton,
  Icons,
  Scroll,
  Text,
  config,
  toRem,
} from 'folds';
import { useSearchParams } from 'react-router-dom';
import type { NotificationView, TimelineItem } from '@harrier/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { HTMLReactParserOptions } from 'html-react-parser';
import { Opts as LinkifyOpts } from 'linkifyjs';
import { useAtomValue } from 'jotai';
import { JoinRule, RelationType } from '../../../../types/matrix/legacyStructural';
import { Page, PageContent, PageContentCenter, PageHeader } from '../../../components/page';
import { useCore } from '../../../hooks/useCore';
import { getMxIdLocalPart } from '../../../utils/matrix';
import { resolveMediaUrl, toMediaRef, useMediaUrl } from '../../../utils/coreMedia';
import { InboxNotificationsPathSearchParams } from '../../paths';
import { AsyncStatus, useAsyncCallback } from '../../../hooks/useAsyncCallback';
import { SequenceCard } from '../../../components/sequence-card';
import { RoomAvatar, RoomIcon } from '../../../components/room-avatar';
import { ScrollTopContainer } from '../../../components/scroll-top-container';
import { useInterval } from '../../../hooks/useInterval';
import {
  AvatarBase,
  ImageContent,
  MSticker,
  MessageNotDecryptedContent,
  ModernLayout,
  RedactedContent,
  Reply,
  Time,
  Username,
  UsernameBold,
} from '../../../components/message';
import {
  factoryRenderLinkifyWithMention,
  getReactCustomHtmlParser,
  LINKIFY_OPTS,
  makeMentionCustomProps,
  renderMatrixMention,
} from '../../../plugins/react-custom-html-parser';
import { RenderMessageContent } from '../../../components/RenderMessageContent';
import { requestRoomKey } from '../../../utils/keyRequest';
import { useSetting } from '../../../state/hooks/settings';
import { settingsAtom } from '../../../state/settings';
import { Image } from '../../../components/media';
import { ImageViewer } from '../../../components/image-viewer';
import * as customHtmlCss from '../../../styles/CustomHtml.css';
import { useRoomNavigate } from '../../../hooks/useRoomNavigate';
import { useRoomUnread } from '../../../state/hooks/unread';
import { roomToUnreadAtom } from '../../../state/room/roomToUnread';
import { markAsRead } from '../../../utils/notifications';
import { ContainerColor } from '../../../styles/ContainerColor.css';
import { VirtualTile } from '../../../components/virtualizer';
import { UserAvatar } from '../../../components/user-avatar';
import { useMentionClickHandler } from '../../../hooks/useMentionClickHandler';
import { useSpoilerClickHandler } from '../../../hooks/useSpoilerClickHandler';
import { ScreenSize, useScreenSizeContext } from '../../../hooks/useScreenSize';
import { BackRouteHandler } from '../../../components/BackRouteHandler';
import { useMediaAuthentication } from '../../../hooks/useMediaAuthentication';
import { allRoomsAtom } from '../../../state/room-list/roomList';
import { usePowerLevels } from '../../../hooks/usePowerLevels';
import { usePowerLevelTags } from '../../../hooks/usePowerLevelTags';
import { useTheme } from '../../../hooks/useTheme';
import { PowerIcon } from '../../../components/power';
import colorMXID from '../../../../util/colorMXID';
import { mDirectAtom } from '../../../state/mDirectList';
import {
  getPowerTagIconSrc,
  useAccessiblePowerTagColors,
  useGetMemberPowerTag,
  type GetMemberPowerTag,
} from '../../../hooks/useMemberPowerTag';
import { useRoomCreatorsTag } from '../../../hooks/useRoomCreatorsTag';
import { useRoomCreators } from '../../../hooks/useRoomCreators';
import { useCoreRoomMeta } from '../../../hooks/useCoreRoomMeta';
import { useCoreRoom } from '../../../hooks/useCoreRoom';
import { useRoomMembers } from '../../../hooks/useRoomMembers';
import { SettingsPages } from '../../../features/settings';
import { useOpenSettingsPage } from '../../../state/settingsNav';
import {
  getRedactionReason,
  getRelationFromContent,
  useNotificationRenderSource,
} from './notificationModel';

type RoomNotificationsGroup = {
  roomId: string;
  notifications: NotificationView[];
};
type NotificationTimeline = {
  nextToken?: string;
  groups: RoomNotificationsGroup[];
};
type LoadTimeline = (from?: string) => Promise<void>;
type SilentReloadTimeline = () => Promise<void>;

const groupNotifications = (
  notifications: NotificationView[],
  allowRooms: Set<string>
): RoomNotificationsGroup[] => {
  const groups: RoomNotificationsGroup[] = [];
  notifications.forEach((notification) => {
    if (!allowRooms.has(notification.roomId)) return;
    const groupIndex = groups.length - 1;
    const lastAddedGroup: RoomNotificationsGroup | undefined = groups[groupIndex];
    if (lastAddedGroup && notification.roomId === lastAddedGroup.roomId) {
      lastAddedGroup.notifications.push(notification);
      return;
    }
    groups.push({ roomId: notification.roomId, notifications: [notification] });
  });
  return groups;
};

const useNotificationTimeline = (
  paginationLimit: number,
  onlyHighlight?: boolean
): [NotificationTimeline, LoadTimeline, SilentReloadTimeline] => {
  const core = useCore();
  const allRooms = useAtomValue(allRoomsAtom);
  const allJoinedRooms = useMemo(() => new Set(allRooms), [allRooms]);
  const [notificationTimeline, setNotificationTimeline] = useState<NotificationTimeline>({
    groups: [],
  });

  const fetchNotifications = useCallback(
    async (from?: string, limit?: number) => {
      const result = await core.notifications.list(from, limit, onlyHighlight);
      if (!result.ok) throw result.error;
      return result.value;
    },
    [core, onlyHighlight]
  );

  const loadTimeline: LoadTimeline = useCallback(
    async (from) => {
      if (!from) setNotificationTimeline({ groups: [] });
      const data = await fetchNotifications(from, paginationLimit);
      const groups = groupNotifications([...data.items], allJoinedRooms);
      setNotificationTimeline((currentTimeline) => {
        if (currentTimeline.nextToken === from) {
          return {
            nextToken: data.nextToken,
            groups: from ? currentTimeline.groups.concat(groups) : groups,
          };
        }
        return currentTimeline;
      });
    },
    [paginationLimit, fetchNotifications, allJoinedRooms]
  );

  const silentReloadTimeline: SilentReloadTimeline = useCallback(async () => {
    const data = await fetchNotifications(undefined, paginationLimit);
    const groups = groupNotifications([...data.items], allJoinedRooms);
    setNotificationTimeline({ nextToken: data.nextToken, groups });
  }, [paginationLimit, fetchNotifications, allJoinedRooms]);

  return [notificationTimeline, loadTimeline, silentReloadTimeline];
};

type SharedRenderProps = {
  roomId: string;
  mediaAutoLoad?: boolean;
  urlPreview?: boolean;
  htmlReactParserOptions: HTMLReactParserOptions;
  linkifyOpts: LinkifyOpts;
};

const renderTimelineItemContent = (
  item: TimelineItem,
  displayName: string,
  shared: SharedRenderProps,
  core: ReturnType<typeof useCore>,
  openSettingsPage: (page: SettingsPages) => void
) => {
  if (item.kind === 'redacted') {
    return <RedactedContent reason={item.redactionReason} />;
  }
  if (item.kind === 'message') {
    return (
      <RenderMessageContent
        displayName={displayName}
        msgType={item.content.msgtype}
        ts={item.timestamp}
        edited={item.edited}
        getContent={() => item.content.raw as any}
        mediaAutoLoad={shared.mediaAutoLoad}
        urlPreview={shared.urlPreview}
        htmlReactParserOptions={shared.htmlReactParserOptions}
        linkifyOpts={shared.linkifyOpts}
        outlineAttachment
      />
    );
  }
  if (item.kind === 'sticker') {
    return (
      <MSticker
        content={item.content as any}
        renderImageContent={(props) => (
          <ImageContent
            {...(props as any)}
            autoPlay={shared.mediaAutoLoad}
            renderImage={(p) => <Image {...p} loading="lazy" />}
            renderViewer={(p) => <ImageViewer {...p} />}
          />
        )}
      />
    );
  }
  if (item.kind === 'encrypted') {
    const content = item.content as { msgtype?: unknown; body?: unknown };
    if (content.msgtype === 'm.bad.encrypted') {
      return (
        <RenderMessageContent
          displayName={displayName}
          msgType="m.bad.encrypted"
          ts={item.timestamp}
          getContent={() => item.content as any}
          mediaAutoLoad={shared.mediaAutoLoad}
          urlPreview={shared.urlPreview}
          htmlReactParserOptions={shared.htmlReactParserOptions}
          linkifyOpts={shared.linkifyOpts}
          outlineAttachment
          decryptionFailureReason={item.failureCode ?? null}
          onRequestKey={() => requestRoomKey(core, shared.roomId, item.eventId)}
          onVerifyDevice={() => openSettingsPage(SettingsPages.DevicesPage)}
          onRestoreBackup={() => openSettingsPage(SettingsPages.DevicesPage)}
        />
      );
    }
    return (
      <Text>
        <MessageNotDecryptedContent />
      </Text>
    );
  }
  if (item.kind === 'state') {
    if (item.eventType === 'm.room.tombstone') {
      const body = typeof item.content.body === 'string' ? item.content.body : undefined;
      return (
        <Box grow="Yes" direction="Column">
          <Text size="T400" priority="300">
            Room Tombstone. {body}
          </Text>
        </Box>
      );
    }
  }
  return (
    <Box grow="Yes" direction="Column">
      <Text size="T400" priority="300">
        <code className={customHtmlCss.Code}>{item.eventType}</code>
        {' event'}
      </Text>
    </Box>
  );
};

const renderRawEventContent = (
  event: NotificationView['event'],
  displayName: string,
  shared: SharedRenderProps
) => {
  const reason = getRedactionReason(event);
  if (reason !== undefined || event.unsigned?.redacted_because) {
    return <RedactedContent reason={reason} />;
  }
  if (event.type === 'm.room.message') {
    return (
      <RenderMessageContent
        displayName={displayName}
        msgType={typeof event.content.msgtype === 'string' ? event.content.msgtype : ''}
        ts={event.origin_server_ts}
        getContent={() => event.content as any}
        mediaAutoLoad={shared.mediaAutoLoad}
        urlPreview={shared.urlPreview}
        htmlReactParserOptions={shared.htmlReactParserOptions}
        linkifyOpts={shared.linkifyOpts}
        outlineAttachment
      />
    );
  }
  if (event.type === 'm.sticker') {
    return (
      <MSticker
        content={event.content as any}
        renderImageContent={(props) => (
          <ImageContent
            {...(props as any)}
            autoPlay={shared.mediaAutoLoad}
            renderImage={(p) => <Image {...p} loading="lazy" />}
            renderViewer={(p) => <ImageViewer {...p} />}
          />
        )}
      />
    );
  }
  if (event.type === 'm.room.tombstone') {
    return (
      <Box grow="Yes" direction="Column">
        <Text size="T400" priority="300">
          Room Tombstone. {typeof event.content.body === 'string' ? event.content.body : undefined}
        </Text>
      </Box>
    );
  }
  return (
    <Box grow="Yes" direction="Column">
      <Text size="T400" priority="300">
        <code className={customHtmlCss.Code}>{event.type}</code>
        {' event'}
      </Text>
    </Box>
  );
};

type NotificationCardProps = {
  notification: NotificationView;
  roomId: string;
  membersByUserId: Map<string, { rawDisplayName?: string; avatarMxc?: string }>;
  mediaAutoLoad?: boolean;
  urlPreview?: boolean;
  legacyUsernameColor?: boolean;
  hour24Clock: boolean;
  dateFormatString: string;
  htmlReactParserOptions: HTMLReactParserOptions;
  linkifyOpts: LinkifyOpts;
  getMemberPowerTag: GetMemberPowerTag;
  accessibleTagColors?: Map<string, string>;
  useAuthentication: boolean;
  onOpen: MouseEventHandler;
};

function NotificationCard({
  notification,
  roomId,
  membersByUserId,
  mediaAutoLoad,
  urlPreview,
  legacyUsernameColor,
  hour24Clock,
  dateFormatString,
  htmlReactParserOptions,
  linkifyOpts,
  getMemberPowerTag,
  accessibleTagColors,
  useAuthentication,
  onOpen,
}: NotificationCardProps) {
  const core = useCore();
  const openSettingsPage = useOpenSettingsPage();
  const source = useNotificationRenderSource(notification);
  const { event } = notification;

  const sender = source.kind === 'timeline' ? source.item.sender : event.sender;
  const ts = source.kind === 'timeline' ? source.item.timestamp : event.origin_server_ts;
  const eventId = source.kind === 'timeline' ? source.item.eventId : event.event_id;

  const member = membersByUserId.get(sender);
  const displayName =
    (member?.rawDisplayName !== sender ? member?.rawDisplayName : undefined) ??
    getMxIdLocalPart(sender) ??
    sender;
  const senderAvatarMxc = member?.avatarMxc;

  let replyEventId: string | undefined;
  let threadRootId: string | undefined;
  if (source.kind === 'timeline') {
    if (source.item.kind === 'message') {
      replyEventId = source.item.replyTo;
      threadRootId = source.item.threadRoot;
    } else {
      const { relation } = source.item;
      replyEventId = relation?.inReplyTo;
      threadRootId = relation?.relType === 'm.thread' ? relation.eventId : undefined;
    }
  } else {
    const relation = getRelationFromContent(event.content);
    replyEventId = relation?.['m.in_reply_to']?.event_id;
    threadRootId = relation?.rel_type === RelationType.Thread ? relation.event_id : undefined;
  }

  const memberPowerTag = getMemberPowerTag(sender);
  const tagColor = memberPowerTag?.color
    ? accessibleTagColors?.get(memberPowerTag.color)
    : undefined;
  const tagIconSrc = memberPowerTag?.icon
    ? getPowerTagIconSrc(core, useAuthentication, memberPowerTag.icon)
    : undefined;
  const usernameColor = legacyUsernameColor ? colorMXID(sender) : tagColor;

  const shared: SharedRenderProps = {
    roomId,
    mediaAutoLoad,
    urlPreview,
    htmlReactParserOptions,
    linkifyOpts,
  };

  return (
    <SequenceCard
      key={notification.id}
      style={{ padding: config.space.S400 }}
      variant="SurfaceVariant"
      direction="Column"
    >
      <ModernLayout
        before={
          <AvatarBase>
            <Avatar size="300">
              <UserAvatar
                userId={sender}
                src={
                  senderAvatarMxc
                    ? resolveMediaUrl(
                        core,
                        toMediaRef(senderAvatarMxc, {
                          width: 48,
                          height: 48,
                          resizeMethod: 'crop',
                        }),
                        { useAuthentication }
                      ) ?? undefined
                    : undefined
                }
                alt={displayName}
                renderFallback={() => <Icon size="200" src={Icons.User} filled />}
              />
            </Avatar>
          </AvatarBase>
        }
      >
        <Box gap="300" justifyContent="SpaceBetween" alignItems="Center" grow="Yes">
          <Box gap="200" alignItems="Baseline">
            <Box alignItems="Center" gap="200">
              <Username style={{ color: usernameColor }}>
                <Text as="span" truncate>
                  <UsernameBold>{displayName}</UsernameBold>
                </Text>
              </Username>
              {tagIconSrc && <PowerIcon size="100" iconSrc={tagIconSrc} />}
            </Box>
            <Time ts={ts} hour24Clock={hour24Clock} dateFormatString={dateFormatString} />
          </Box>
          <Box shrink="No" gap="200" alignItems="Center">
            <Chip data-event-id={eventId} onClick={onOpen} variant="Secondary" radii="400">
              <Text size="T200">Open</Text>
            </Chip>
          </Box>
        </Box>
        {replyEventId && (
          <Reply
            roomId={roomId}
            replyEventId={replyEventId}
            threadRootId={threadRootId}
            onClick={onOpen}
            getMemberPowerTag={getMemberPowerTag}
            accessibleTagColors={accessibleTagColors}
            legacyUsernameColor={legacyUsernameColor}
          />
        )}
        {source.kind === 'timeline'
          ? renderTimelineItemContent(source.item, displayName, shared, core, openSettingsPage)
          : renderRawEventContent(source.event, displayName, shared)}
      </ModernLayout>
    </SequenceCard>
  );
}

type RoomNotificationsGroupProps = {
  roomId: string;
  notifications: NotificationView[];
  mediaAutoLoad?: boolean;
  urlPreview?: boolean;
  hideActivity: boolean;
  onOpen: (roomId: string, eventId: string) => void;
  legacyUsernameColor?: boolean;
  hour24Clock: boolean;
  dateFormatString: string;
};
function RoomNotificationsGroupComp({
  roomId,
  notifications,
  mediaAutoLoad,
  urlPreview,
  hideActivity,
  onOpen,
  legacyUsernameColor,
  hour24Clock,
  dateFormatString,
}: RoomNotificationsGroupProps) {
  const core = useCore();
  const room = useCoreRoom(roomId);
  const useAuthentication = useMediaAuthentication();
  const unread = useRoomUnread(roomId, roomToUnreadAtom);
  const { name, avatarMxc, roomType, joinRule } = useCoreRoomMeta(roomId);
  const roomAvatarUrl =
    useMediaUrl(toMediaRef(avatarMxc ?? '', { width: 96, height: 96, resizeMethod: 'crop' }), {
      useAuthentication,
      allowRedirects: false,
    }) ?? undefined;
  const members = useRoomMembers(roomId);
  const membersByUserId = useMemo(
    () => new Map(members.map((member) => [member.userId, member])),
    [members]
  );

  const roomRef = useMemo(() => ({ roomId }), [roomId]);
  const powerLevels = usePowerLevels(roomRef);
  const creators = useRoomCreators(roomRef);
  const creatorsTag = useRoomCreatorsTag();
  const powerLevelTags = usePowerLevelTags(roomRef, powerLevels);
  const getMemberPowerTag = useGetMemberPowerTag(roomRef, creators, powerLevels);
  const theme = useTheme();
  const accessibleTagColors = useAccessiblePowerTagColors(theme.kind, creatorsTag, powerLevelTags);
  const mentionClickHandler = useMentionClickHandler(roomId);
  const spoilerClickHandler = useSpoilerClickHandler();

  const linkifyOpts = useMemo<LinkifyOpts>(
    () => ({
      ...LINKIFY_OPTS,
      render: factoryRenderLinkifyWithMention((href) =>
        renderMatrixMention(core, roomId, href, makeMentionCustomProps(mentionClickHandler))
      ),
    }),
    [core, roomId, mentionClickHandler]
  );
  const htmlReactParserOptions = useMemo<HTMLReactParserOptions>(
    () =>
      getReactCustomHtmlParser(core, roomId, {
        linkifyOpts,
        useAuthentication,
        handleSpoilerClick: spoilerClickHandler,
        handleMentionClick: mentionClickHandler,
      }),
    [core, roomId, linkifyOpts, mentionClickHandler, spoilerClickHandler, useAuthentication]
  );

  if (!room) return null;

  const handleOpenClick: MouseEventHandler = (evt) => {
    const eventId = evt.currentTarget.getAttribute('data-event-id');
    if (!eventId) return;
    onOpen(roomId, eventId);
  };
  const handleMarkAsRead = () => {
    markAsRead(core, roomId, hideActivity);
  };

  return (
    <Box direction="Column" gap="200">
      <Header size="300">
        <Box gap="200" grow="Yes">
          <Avatar size="200" radii="300">
            <RoomAvatar
              roomId={roomId}
              src={roomAvatarUrl}
              alt={name}
              renderFallback={() => (
                <RoomIcon
                  size="50"
                  roomType={roomType}
                  joinRule={joinRule ?? JoinRule.Restricted}
                  filled
                />
              )}
            />
          </Avatar>
          <Text size="H4" truncate>
            {name}
          </Text>
        </Box>
        <Box shrink="No">
          {unread && (
            <Chip
              variant="Primary"
              radii="Pill"
              onClick={handleMarkAsRead}
              before={<Icon size="100" src={Icons.CheckTwice} />}
            >
              <Text size="T200">Mark as Read</Text>
            </Chip>
          )}
        </Box>
      </Header>
      <Box direction="Column" gap="100">
        {notifications.map((notification) => (
          <NotificationCard
            key={notification.id}
            notification={notification}
            roomId={roomId}
            membersByUserId={membersByUserId}
            mediaAutoLoad={mediaAutoLoad}
            urlPreview={urlPreview}
            legacyUsernameColor={legacyUsernameColor}
            hour24Clock={hour24Clock}
            dateFormatString={dateFormatString}
            htmlReactParserOptions={htmlReactParserOptions}
            linkifyOpts={linkifyOpts}
            getMemberPowerTag={getMemberPowerTag}
            accessibleTagColors={accessibleTagColors}
            useAuthentication={useAuthentication}
            onOpen={handleOpenClick}
          />
        ))}
      </Box>
    </Box>
  );
}

const useNotificationsSearchParams = (
  searchParams: URLSearchParams
): InboxNotificationsPathSearchParams =>
  useMemo(
    () => ({
      only: searchParams.get('only') ?? undefined,
    }),
    [searchParams]
  );

const DEFAULT_REFRESH_MS = 7000;

export function Notifications() {
  const [hideActivity] = useSetting(settingsAtom, 'hideActivity');
  const [mediaAutoLoad] = useSetting(settingsAtom, 'mediaAutoLoad');
  const [urlPreview] = useSetting(settingsAtom, 'urlPreview');
  const [legacyUsernameColor] = useSetting(settingsAtom, 'legacyUsernameColor');
  const [hour24Clock] = useSetting(settingsAtom, 'hour24Clock');
  const [dateFormatString] = useSetting(settingsAtom, 'dateFormatString');
  const screenSize = useScreenSizeContext();
  const mDirects = useAtomValue(mDirectAtom);

  const { navigateRoom } = useRoomNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const notificationsSearchParams = useNotificationsSearchParams(searchParams);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollTopAnchorRef = useRef<HTMLDivElement>(null);
  const [refreshIntervalTime, setRefreshIntervalTime] = useState(DEFAULT_REFRESH_MS);

  const onlyHighlight = notificationsSearchParams.only === 'highlight';
  const setOnlyHighlighted = (highlight: boolean) => {
    if (highlight) {
      setSearchParams(new URLSearchParams({ only: 'highlight' }));
      return;
    }
    setSearchParams();
  };

  const [notificationTimeline, _loadTimeline, silentReloadTimeline] = useNotificationTimeline(
    24,
    onlyHighlight
  );
  const [timelineState, loadTimeline] = useAsyncCallback(_loadTimeline);

  const virtualizer = useVirtualizer({
    count: notificationTimeline.groups.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 40,
    overscan: 4,
  });
  const vItems = virtualizer.getVirtualItems();

  useInterval(
    useCallback(() => {
      silentReloadTimeline();
    }, [silentReloadTimeline]),
    refreshIntervalTime
  );

  const handleScrollTopVisibility = useCallback(
    (onTop: boolean) => setRefreshIntervalTime(onTop ? DEFAULT_REFRESH_MS : -1),
    []
  );

  useEffect(() => {
    loadTimeline();
  }, [loadTimeline]);

  const lastVItem = vItems[vItems.length - 1];
  const lastVItemIndex: number | undefined = lastVItem?.index;
  useEffect(() => {
    if (
      timelineState.status === AsyncStatus.Success &&
      notificationTimeline.groups.length - 1 === lastVItemIndex &&
      notificationTimeline.nextToken
    ) {
      loadTimeline(notificationTimeline.nextToken);
    }
  }, [timelineState, notificationTimeline, lastVItemIndex, loadTimeline]);

  return (
    <Page>
      <PageHeader balance>
        <Box grow="Yes" gap="200">
          <Box grow="Yes" basis="No">
            {screenSize === ScreenSize.Mobile && (
              <BackRouteHandler>
                {(onBack) => (
                  <IconButton onClick={onBack}>
                    <Icon src={Icons.ArrowLeft} />
                  </IconButton>
                )}
              </BackRouteHandler>
            )}
          </Box>
          <Box alignItems="Center" gap="200">
            {screenSize !== ScreenSize.Mobile && <Icon size="400" src={Icons.Message} />}
            <Text size="H3" truncate>
              Notification Messages
            </Text>
          </Box>
          <Box grow="Yes" basis="No" />
        </Box>
      </PageHeader>

      <Box style={{ position: 'relative' }} grow="Yes">
        <Scroll ref={scrollRef} hideTrack visibility="Hover">
          <PageContent>
            <PageContentCenter>
              <Box direction="Column" gap="200">
                <Box ref={scrollTopAnchorRef} direction="Column" gap="100">
                  <span data-spacing-node />
                  <Text size="L400">Filter</Text>
                  <Box gap="200">
                    <Chip
                      onClick={() => setOnlyHighlighted(false)}
                      variant={!onlyHighlight ? 'Success' : 'Surface'}
                      aria-pressed={!onlyHighlight}
                      before={!onlyHighlight && <Icon size="100" src={Icons.Check} />}
                      outlined
                    >
                      <Text size="T200">All Notifications</Text>
                    </Chip>
                    <Chip
                      onClick={() => setOnlyHighlighted(true)}
                      variant={onlyHighlight ? 'Success' : 'Surface'}
                      aria-pressed={onlyHighlight}
                      before={onlyHighlight && <Icon size="100" src={Icons.Check} />}
                      outlined
                    >
                      <Text size="T200">Highlighted</Text>
                    </Chip>
                  </Box>
                </Box>
                <ScrollTopContainer
                  scrollRef={scrollRef}
                  anchorRef={scrollTopAnchorRef}
                  onVisibilityChange={handleScrollTopVisibility}
                >
                  <IconButton
                    onClick={() => virtualizer.scrollToOffset(0)}
                    variant="SurfaceVariant"
                    radii="Pill"
                    outlined
                    size="300"
                    aria-label="Scroll to Top"
                  >
                    <Icon src={Icons.ChevronTop} size="300" />
                  </IconButton>
                </ScrollTopContainer>
                <div
                  style={{
                    position: 'relative',
                    height: virtualizer.getTotalSize(),
                  }}
                >
                  {vItems.map((vItem) => {
                    const group = notificationTimeline.groups[vItem.index];
                    if (!group) return null;

                    return (
                      <VirtualTile
                        virtualItem={vItem}
                        style={{ paddingTop: config.space.S500 }}
                        ref={virtualizer.measureElement}
                        key={vItem.index}
                      >
                        <RoomNotificationsGroupComp
                          roomId={group.roomId}
                          notifications={group.notifications}
                          mediaAutoLoad={mediaAutoLoad}
                          urlPreview={urlPreview}
                          hideActivity={hideActivity}
                          onOpen={navigateRoom}
                          legacyUsernameColor={legacyUsernameColor || mDirects.has(group.roomId)}
                          hour24Clock={hour24Clock}
                          dateFormatString={dateFormatString}
                        />
                      </VirtualTile>
                    );
                  })}
                </div>

                {timelineState.status === AsyncStatus.Success &&
                  notificationTimeline.groups.length === 0 && (
                    <Box
                      className={ContainerColor({ variant: 'SurfaceVariant' })}
                      style={{
                        padding: config.space.S300,
                        borderRadius: config.radii.R400,
                      }}
                      direction="Column"
                      gap="200"
                    >
                      <Text>No Notifications</Text>
                      <Text size="T200">
                        You don&apos;t have any new notifications to display yet.
                      </Text>
                    </Box>
                  )}

                {timelineState.status === AsyncStatus.Loading && (
                  <Box direction="Column" gap="100">
                    {[...Array(8).keys()].map((key) => (
                      <SequenceCard
                        variant="SurfaceVariant"
                        key={key}
                        style={{ minHeight: toRem(80) }}
                      />
                    ))}
                  </Box>
                )}
                {timelineState.status === AsyncStatus.Error && (
                  <Box
                    className={ContainerColor({ variant: 'Critical' })}
                    style={{
                      padding: config.space.S300,
                      borderRadius: config.radii.R400,
                    }}
                    direction="Column"
                    gap="200"
                  >
                    <Text size="L400">{(timelineState.error as Error).name}</Text>
                    <Text size="T300">{(timelineState.error as Error).message}</Text>
                  </Box>
                )}
              </Box>
            </PageContentCenter>
          </PageContent>
        </Scroll>
      </Box>
    </Page>
  );
}
