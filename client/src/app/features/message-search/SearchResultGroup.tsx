/* eslint-disable react/destructuring-assignment */
import React, { MouseEventHandler, useMemo } from 'react';
import { HTMLReactParserOptions } from 'html-react-parser';
import { Avatar, Box, Chip, Header, Icon, Icons, Text, config } from 'folds';
import { Opts as LinkifyOpts } from 'linkifyjs';
import type { TimelineItem } from '@harrier/core';
import { useCore } from '../../hooks/useCore';
import { useCoreRoom } from '../../hooks/useCoreRoom';
import { useRoomMembers } from '../../hooks/useRoomMembers';
import {
  factoryRenderLinkifyWithMention,
  getReactCustomHtmlParser,
  LINKIFY_OPTS,
  makeHighlightRegex,
  makeMentionCustomProps,
  renderMatrixMention,
} from '../../plugins/react-custom-html-parser';
import { getMxIdLocalPart } from '../../utils/matrix';
import { toMediaRef, useMediaSource } from '../../utils/coreMedia';
import {
  AvatarBase,
  ImageContent,
  MSticker,
  ModernLayout,
  RedactedContent,
  Reply,
  Time,
  Username,
  UsernameBold,
} from '../../components/message';
import { RenderMessageContent } from '../../components/RenderMessageContent';
import { Image } from '../../components/media';
import { ImageViewer } from '../../components/image-viewer';
import * as customHtmlCss from '../../styles/CustomHtml.css';
import { RoomAvatar, RoomIcon } from '../../components/room-avatar';
import { ResultItem } from './useMessageSearch';
import { SequenceCard } from '../../components/sequence-card';
import { UserAvatar } from '../../components/user-avatar';
import { useMentionClickHandler } from '../../hooks/useMentionClickHandler';
import { useSpoilerClickHandler } from '../../hooks/useSpoilerClickHandler';
import { useMediaAuthentication } from '../../hooks/useMediaAuthentication';
import { usePowerLevels } from '../../hooks/usePowerLevels';
import { usePowerLevelTags } from '../../hooks/usePowerLevelTags';
import { useTheme } from '../../hooks/useTheme';
import { PowerIcon } from '../../components/power';
import colorMXID from '../../../util/colorMXID';
import {
  getPowerTagIconSrc,
  useAccessiblePowerTagColors,
  useGetMemberPowerTag,
  type GetMemberPowerTag,
} from '../../hooks/useMemberPowerTag';
import { useRoomCreators } from '../../hooks/useRoomCreators';
import { useRoomCreatorsTag } from '../../hooks/useRoomCreatorsTag';
import { getSearchRedactionReason, useSearchRenderSource } from './searchResultModel';

function SearchResultUserAvatar({
  userId,
  avatarMxc,
  name,
}: {
  userId: string;
  avatarMxc?: string;
  name: string;
}) {
  const src = useMediaSource(
    avatarMxc ? toMediaRef(avatarMxc, { width: 48, height: 48, resizeMethod: 'crop' }) : undefined
  );
  return (
    <UserAvatar
      userId={userId}
      src={src}
      alt={name}
      renderFallback={() => <Icon size="200" src={Icons.User} filled />}
    />
  );
}

function SearchResultRoomAvatar({
  roomId,
  avatarMxc,
  name,
  roomType,
  joinRule,
}: {
  roomId: string;
  avatarMxc?: string;
  name: string;
  roomType?: string;
  joinRule?: string;
}) {
  const src = useMediaSource(
    avatarMxc ? toMediaRef(avatarMxc, { width: 96, height: 96, resizeMethod: 'crop' }) : undefined
  );
  return (
    <RoomAvatar
      roomId={roomId}
      src={src}
      alt={name}
      renderFallback={() => <RoomIcon size="50" roomType={roomType} joinRule={joinRule} filled />}
    />
  );
}

type SharedProps = {
  roomId: string;
  mediaAutoLoad?: boolean;
  urlPreview?: boolean;
  highlightRegex?: RegExp;
  htmlReactParserOptions: HTMLReactParserOptions;
  linkifyOpts: LinkifyOpts;
};

const renderTimelineItem = (
  item: TimelineItem,
  displayName: string,
  ts: number,
  shared: SharedProps
) => {
  if (item.kind === 'redacted') return <RedactedContent reason={item.redactionReason} />;
  if (item.kind === 'message') {
    return (
      <RenderMessageContent
        displayName={displayName}
        msgType={item.content.msgtype}
        ts={ts}
        edited={item.edited}
        getContent={() => item.content.raw as any}
        mediaAutoLoad={shared.mediaAutoLoad}
        urlPreview={shared.urlPreview}
        htmlReactParserOptions={shared.htmlReactParserOptions}
        linkifyOpts={shared.linkifyOpts}
        highlightRegex={shared.highlightRegex}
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
    const content = item.content as { msgtype?: unknown };
    if (content.msgtype === 'm.bad.encrypted') {
      return (
        <RenderMessageContent
          displayName={displayName}
          msgType="m.bad.encrypted"
          ts={ts}
          getContent={() => item.content as any}
          mediaAutoLoad={shared.mediaAutoLoad}
          urlPreview={shared.urlPreview}
          htmlReactParserOptions={shared.htmlReactParserOptions}
          linkifyOpts={shared.linkifyOpts}
          highlightRegex={shared.highlightRegex}
          outlineAttachment
          decryptionFailureReason={item.failureCode ?? null}
        />
      );
    }
    return (
      <Text size="T400" priority="300">
        <code className={customHtmlCss.Code}>{item.eventType}</code>
        {' event'}
      </Text>
    );
  }
  if (item.kind === 'state' && item.eventType === 'm.room.tombstone') {
    return (
      <Box grow="Yes" direction="Column">
        <Text size="T400" priority="300">
          Room Tombstone. {typeof item.content.body === 'string' ? item.content.body : ''}
        </Text>
      </Box>
    );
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

const renderSearchFallback = (
  event: ResultItem['event'],
  content: ResultItem['event']['content'],
  displayName: string,
  shared: SharedProps
) => {
  const reason = getSearchRedactionReason(event);
  if (reason !== undefined || event.unsigned?.redacted_because) {
    return <RedactedContent reason={reason} />;
  }
  if (event.type === 'm.room.message') {
    return (
      <RenderMessageContent
        displayName={displayName}
        msgType={typeof content.msgtype === 'string' ? content.msgtype : ''}
        ts={event.origin_server_ts}
        getContent={() => content as any}
        mediaAutoLoad={shared.mediaAutoLoad}
        urlPreview={shared.urlPreview}
        htmlReactParserOptions={shared.htmlReactParserOptions}
        linkifyOpts={shared.linkifyOpts}
        highlightRegex={shared.highlightRegex}
        outlineAttachment
      />
    );
  }
  // Preserve existing fallback quirk: m.reaction maps to sticker, m.sticker falls to generic.
  if (event.type === 'm.reaction') {
    return (
      <MSticker
        content={content as any}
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
          Room Tombstone. {typeof content.body === 'string' ? content.body : ''}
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

type SearchResultCardProps = {
  item: ResultItem;
  roomId: string;
  membersByUserId: Map<string, { rawDisplayName?: string; avatarMxc?: string }>;
  mediaAutoLoad?: boolean;
  urlPreview?: boolean;
  highlightRegex?: RegExp;
  htmlReactParserOptions: HTMLReactParserOptions;
  linkifyOpts: LinkifyOpts;
  legacyUsernameColor?: boolean;
  hour24Clock: boolean;
  dateFormatString: string;
  getMemberPowerTag: GetMemberPowerTag;
  accessibleTagColors?: Map<string, string>;
  useAuthentication: boolean;
  onOpen: MouseEventHandler;
};

function SearchResultCard({
  item,
  roomId,
  membersByUserId,
  mediaAutoLoad,
  urlPreview,
  highlightRegex,
  htmlReactParserOptions,
  linkifyOpts,
  legacyUsernameColor,
  hour24Clock,
  dateFormatString,
  getMemberPowerTag,
  accessibleTagColors,
  useAuthentication,
  onOpen,
}: SearchResultCardProps) {
  const core = useCore();
  const source = useSearchRenderSource(item);
  const { event } = item;

  const member = membersByUserId.get(event.sender);
  const rawDisplayName = member?.rawDisplayName;
  const displayName =
    rawDisplayName !== undefined && rawDisplayName !== event.sender
      ? rawDisplayName
      : getMxIdLocalPart(event.sender) ?? event.sender;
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
    replyEventId = source.replyEventId;
    threadRootId = source.threadRootId;
  }

  const memberPowerTag = getMemberPowerTag(event.sender);
  const tagColor = memberPowerTag?.color
    ? accessibleTagColors?.get(memberPowerTag.color)
    : undefined;
  const tagIconSrc = memberPowerTag?.icon
    ? getPowerTagIconSrc(core, useAuthentication, memberPowerTag.icon)
    : undefined;
  const usernameColor = legacyUsernameColor ? colorMXID(event.sender) : tagColor;

  const shared: SharedProps = {
    roomId,
    mediaAutoLoad,
    urlPreview,
    highlightRegex,
    htmlReactParserOptions,
    linkifyOpts,
  };

  return (
    <SequenceCard
      key={event.event_id}
      style={{ padding: config.space.S400 }}
      variant="SurfaceVariant"
      direction="Column"
    >
      <ModernLayout
        before={
          <AvatarBase>
            <Avatar size="300">
              <SearchResultUserAvatar
                userId={event.sender}
                avatarMxc={senderAvatarMxc}
                name={displayName}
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
            <Time
              ts={event.origin_server_ts}
              hour24Clock={hour24Clock}
              dateFormatString={dateFormatString}
            />
          </Box>
          <Box shrink="No" gap="200" alignItems="Center">
            <Chip
              data-event-id={source.mainEventId}
              onClick={onOpen}
              variant="Secondary"
              radii="400"
            >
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
          ? renderTimelineItem(source.item, displayName, event.origin_server_ts, shared)
          : renderSearchFallback(source.event, source.content, displayName, shared)}
      </ModernLayout>
    </SequenceCard>
  );
}

type SearchResultGroupProps = {
  roomId: string;
  highlights: string[];
  items: ResultItem[];
  mediaAutoLoad?: boolean;
  urlPreview?: boolean;
  onOpen: (roomId: string, eventId: string) => void;
  legacyUsernameColor?: boolean;
  hour24Clock: boolean;
  dateFormatString: string;
};
export function SearchResultGroup({
  roomId,
  highlights,
  items,
  mediaAutoLoad,
  urlPreview,
  onOpen,
  legacyUsernameColor,
  hour24Clock,
  dateFormatString,
}: SearchResultGroupProps) {
  const core = useCore();
  const room = useCoreRoom(roomId);
  const members = useRoomMembers(roomId);
  const membersByUserId = useMemo(
    () => new Map(members.map((member) => [member.userId, member])),
    [members]
  );
  const useAuthentication = useMediaAuthentication();
  const highlightRegex = useMemo(() => makeHighlightRegex(highlights), [highlights]);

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
        highlightRegex,
        useAuthentication,
        handleSpoilerClick: spoilerClickHandler,
        handleMentionClick: mentionClickHandler,
      }),
    [
      core,
      roomId,
      linkifyOpts,
      highlightRegex,
      mentionClickHandler,
      spoilerClickHandler,
      useAuthentication,
    ]
  );

  if (!room) return null;

  const handleOpenClick: MouseEventHandler = (evt) => {
    const eventId = evt.currentTarget.getAttribute('data-event-id');
    if (!eventId) return;
    onOpen(roomId, eventId);
  };

  return (
    <Box direction="Column" gap="200">
      <Header size="300">
        <Box gap="200" grow="Yes">
          <Avatar size="200" radii="300">
            <SearchResultRoomAvatar
              roomId={roomId}
              avatarMxc={room?.avatarMxc}
              name={room?.name ?? roomId}
              roomType={room?.roomType}
              joinRule={room?.joinRule ?? 'restricted'}
            />
          </Avatar>
          <Text size="H4" truncate>
            {room?.name ?? roomId}
          </Text>
        </Box>
      </Header>
      <Box direction="Column" gap="100">
        {items.map((item) => (
          <SearchResultCard
            key={item.event.event_id}
            item={item}
            roomId={roomId}
            membersByUserId={membersByUserId}
            mediaAutoLoad={mediaAutoLoad}
            urlPreview={urlPreview}
            highlightRegex={highlightRegex}
            htmlReactParserOptions={htmlReactParserOptions}
            linkifyOpts={linkifyOpts}
            legacyUsernameColor={legacyUsernameColor}
            hour24Clock={hour24Clock}
            dateFormatString={dateFormatString}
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
