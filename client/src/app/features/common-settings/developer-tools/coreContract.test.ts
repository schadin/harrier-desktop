/* eslint-disable import/no-extraneous-dependencies */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const TARGET_FILES = [
  'src/app/features/common-settings/developer-tools/SendRoomEvent.tsx',
  'src/app/features/common-settings/general/RoomAddress.tsx',
  'src/app/features/create-room/CreateRoom.tsx',
  'src/app/features/create-space/CreateSpace.tsx',
  'src/app/features/ds-task-bot/helpers.ts',
  'src/app/features/room/jump-to-time/JumpToTime.tsx',
  'src/app/features/room/MembersDrawer.tsx',
  'src/app/components/emoji-board/components/Item.tsx',
  'src/app/hooks/useMemberPowerTag.ts',
  'src/app/features/settings/devices/Devices.tsx',
  'src/app/features/settings/devices/LocalBackup.tsx',
  'src/app/components/DeviceVerificationSetup.tsx',
  'src/client/initMatrix.ts',
  'src/app/features/common-settings/developer-tools/DevelopTools.tsx',
  'src/app/features/common-settings/developer-tools/StateEventEditor.tsx',
];

const readTarget = (path: string): string =>
  readFileSync(new URL(path, new URL('../../../../../', import.meta.url)), 'utf8');

const expectNoSdkImport = (source: string) => {
  expect(source).not.toMatch(/from\s+['"]matrix-js-sdk(?:\/[^'"]*)?['"]/);
};

describe('core contract boundary', () => {
  it.each(TARGET_FILES)('%s does not import matrix-js-sdk', (path) => {
    expectNoSdkImport(readTarget(path));
  });

  it('uses the core crypto capability for device backup visibility', () => {
    const source = readTarget('src/app/features/settings/devices/Devices.tsx');
    expect(source).toContain('useCore()');
    expect(source).toContain('core.capabilities.crypto');
    expect(source).not.toContain('mx.getCrypto()');
  });

  it('routes local backup import and export through core commands', () => {
    const source = readTarget('src/app/features/settings/devices/LocalBackup.tsx');
    expect(source).toContain('exportLocalRoomKeys(');
    expect(source).toContain('importLocalRoomKeys(');
    expect(source).not.toContain('useMatrixClient');
    expect(source).not.toContain('getCrypto()');
    expect(source).not.toContain('exportRoomKeysAsJson');
    expect(source).not.toContain('importRoomKeysAsJson');
  });

  it('delegates resumable verification setup to adapter-owned core commands', () => {
    const setup = readTarget('src/app/components/DeviceVerificationSetup.tsx');
    const coordinator = readTarget('src/app/components/setupVerificationController.ts');
    expect(setup).toContain('useCore()');
    expect(setup).toContain('createSetupVerificationController');
    expect(setup).toContain('VerificationSetupOperationView');
    expect(coordinator).toContain('core.crypto.setupVerification(input)');
    expect(coordinator).toContain('core.crypto.submitSetupAuth(operationId, auth)');
    expect(coordinator).toContain('core.crypto.cancelSetup(');
    expect(`${setup}\n${coordinator}`).not.toMatch(
      /getCrypto|createRecoveryKeyFromPassphrase|bootstrapSecretStorage|bootstrapCrossSigning|resetKeyBackup|clearSecretStorageKeys|makeUIAAction|isUIAError|UIAuthCallback|useMatrixClient/
    );
    expect(
      existsSync(
        new URL('src/client/secretStorageKeys.js', new URL('../../../../../', import.meta.url))
      )
    ).toBe(false);
  });

  it('lets the adapter own client crypto callbacks and persisted key loading', () => {
    const source = readTarget('src/client/initMatrix.ts');
    expect(source).toContain('createMatrixJsCoreFromSession(session)');
    expect(source).not.toContain('createMatrixJsClient');
    expect(source).not.toContain('createMatrixJsCore(');
    expect(source).not.toContain('MatrixClient');
    expect(source).not.toContain('cryptoCallbacks');
    expect(source).not.toContain('loadSecretStorageKeys');
    expect(source).not.toContain('./secretStorageKeys');
  });

  it('sends developer message events through the core and surfaces CoreError', () => {
    const source = readTarget(TARGET_FILES[0]);
    expect(source).toContain('core.send.sendEvent(');
    expect(source).toMatch(/useAsyncCallback<\s*object,\s*CoreError/);
    expect(source).not.toContain('useMatrixClient');
  });

  it('reads room address failures from CoreError fields', () => {
    const source = readTarget(TARGET_FILES[1]);
    expect(source).toContain('addState.error.httpStatus === 409');
    expect(source).toContain('let error: CoreError | undefined');
    expect(source).not.toContain('as MatrixError');
  });

  it('formats room creation rate limits from CoreError', () => {
    const source = readTarget(TARGET_FILES[2]);
    expect(source).toContain('error.errcode === ErrorCode.M_LIMIT_EXCEEDED');
    expect(source).toContain("typeof retryAfterMs === 'number' ? retryAfterMs : 0");
    expect(source).not.toContain('MatrixError');
  });

  it('formats space creation rate limits from CoreError', () => {
    const source = readTarget(TARGET_FILES[3]);
    expect(source).toContain('error.errcode === ErrorCode.M_LIMIT_EXCEEDED');
    expect(source).toContain("typeof retryAfterMs === 'number' ? retryAfterMs : 0");
    expect(source).not.toContain('MatrixError');
  });

  it('uses local bot content types and core member snapshots', () => {
    const source = readTarget(TARGET_FILES[4]);
    expect(source).toContain("from '../../../types/matrix/protocol'");
    expect(source).toContain('members: readonly MemberView[]');
    expect(source).toContain('core.send.sendMessage(');
  });

  it('uses core timeline operations without legacy timeline directions', () => {
    const source = readTarget(TARGET_FILES[5]);
    expect(source).toContain('core.timeline.timeline(');
    expect(source).toContain('core.timeline.paginateBackward(');
    expect(source).not.toContain('EventTimelineDirection');
    expect(source).not.toContain('FORWARD_DIRECTION');
    expect(source).not.toMatch(/['"]f['"]/);
    expect(source).toContain('CoreError');
    expect(source).not.toContain('mx.timestampToEvent');
  });

  it('reads members drawer data from core room and member snapshots', () => {
    const source = readTarget(TARGET_FILES[6]);
    expect(source).toContain('useCoreRoom(');
    expect(source).toContain('coreRoom?.memberCount');
    expect(source).not.toContain('getJoinedMemberCount');
  });

  it('resolves emoji and sticker media through core', () => {
    const source = readTarget(TARGET_FILES[7]);
    expect(source).toContain('useMediaSource(');
    expect(source).toContain('toMediaRef(');
    expect(source).not.toContain('mxcUrlToHttp');
  });

  it('loads contact 3PIDs through core while rendering email addresses only', () => {
    const source = readTarget('src/app/features/settings/account/ContactInfo.tsx');
    expect(source).toContain('unwrapCoreResult(core.auth.threePids())');
    expect(source).toContain("id.medium === 'email'");
    expect(source).not.toContain('useMatrixClient');
    expect(source).not.toContain('mx.getThreePids');
    expect(source).not.toContain('.threepids');
  });

  it('routes user moderation through core while preserving local UI gates', () => {
    const source = readTarget('src/app/components/user-profile/UserModeration.tsx');
    expect(source).not.toMatch(/useMatrixClient|mx\.(?:kick|ban|unban|invite)/);
    expect(source).toContain('useCore()');
    expect(source).toContain('unwrapCoreResult(core.rooms.unban(roomId, userId))');
    expect(source).toContain('unwrapCoreResult(core.rooms.kick(roomId, userId))');
    expect(source).toContain('unwrapCoreResult(core.rooms.kick(roomId, userId, getReason()))');
    expect(source).toContain('unwrapCoreResult(core.rooms.ban(roomId, userId, getReason()))');
    expect(source).toContain('unwrapCoreResult(core.rooms.invite(roomId, userId, getReason()))');
    expect(source).toContain('const reason = reasonInputRef.current?.value.trim() || undefined;');
    expect(source).toContain("reasonInputRef.current.value = '';");
    expect(source).toContain('if (!canBan && !canKick && !canInvite) return null;');
    expect(source).toContain('const disabled =');
    expect(source.match(/disabled=\{disabled\}/g)).toHaveLength(4);
    expect(source.lastIndexOf('onClick={invite}')).toBeLessThan(
      source.lastIndexOf('onClick={kick}')
    );
    expect(source.lastIndexOf('onClick={kick}')).toBeLessThan(source.lastIndexOf('onClick={ban}'));
  });

  it('reports all spam invites sequentially through core without adding error UI', () => {
    const source = readTarget('src/app/pages/client/inbox/Invites.tsx');
    expect(source).not.toMatch(/useMatrixClient|mx\.reportRoom/);
    expect(source).toContain("unwrapCoreResult(core.rooms.reportRoom(roomId, 'Spam Invite'))");
    expect(source).toContain('await rateLimitedActions(roomIds, (roomId) =>');
    expect(source).toContain('useReportRoomSupported()');
    expect(source).toContain(
      'reportRoomSupported && reportAllStatus.status !== AsyncStatus.Success'
    );
    expect(source).toContain('const loading = blocking || reporting || declining;');
    expect(source.match(/disabled=\{loading\}/g)).toHaveLength(3);
    expect(source).not.toContain('reportAllStatus.error');
  });

  it('writes own profile fields through core without changing input or avatar timing', () => {
    const source = readTarget('src/app/features/settings/account/Profile.tsx');
    expect(source).toContain('core.presence.setOwnProfile({ avatarUrl: mxc })');
    expect(source).toContain('core.presence.setOwnProfile({ avatarUrl: null })');
    expect(source).toContain('core.presence.setOwnProfile({ displayName: name })');
    expect(source).toContain('changeDisplayName(name);');
    expect(source).not.toContain('changeDisplayName(name.trim())');
    expect(source).toContain('getSessionUserId(session)');
    expect(source).toContain('useUserProfile(userId)');
    expect(source).toContain("capabilities['m.set_avatar_url']?.enabled === false");
    expect(source).toContain("capabilities['m.set_displayname']?.enabled === false");
    expect(source).not.toContain('useMatrixClient');
    expect(source).not.toContain('mx.setAvatarUrl');
    expect(source).not.toContain('mx.setDisplayName');

    const uploadCall = source.indexOf('core.presence.setOwnProfile({ avatarUrl: mxc })');
    const uploadCleanup = source.indexOf('handleRemoveUpload();', uploadCall);
    expect(uploadCall).toBeGreaterThanOrEqual(0);
    expect(uploadCleanup).toBeGreaterThan(uploadCall);

    const removeCall = source.indexOf('core.presence.setOwnProfile({ avatarUrl: null })');
    const removeCleanup = source.indexOf('setAlertRemove(false);', removeCall);
    expect(removeCall).toBeGreaterThanOrEqual(0);
    expect(removeCleanup).toBeGreaterThan(removeCall);
  });

  it('keeps developer tools on room-id core hooks and writes', () => {
    const develop = readTarget(TARGET_FILES[13]);
    const send = readTarget(TARGET_FILES[0]);
    const editor = readTarget(TARGET_FILES[14]);

    expect(develop).toContain('useRoomId');
    expect(develop).toContain('core.rooms.setAccountData(');
    expect(send).toContain('useRoomId');
    expect(send).toContain('core.send.sendEvent(');
    expect(send).toContain('sendRoomState(');
    expect(editor).toContain('useRoomId');
    expect(editor).toContain('useStateEvent({ roomId }, type, stateKey)');
    expect(editor).not.toContain('as unknown as StateEvent');
    expect(editor).toContain('sendRoomState(');
    expect(editor).toContain('useCoreSession()');

    [develop, send, editor].forEach((source) => {
      expect(source).not.toContain('useRoom()');
      expect(source).not.toContain('useMatrixClient');
    });
  });
});
