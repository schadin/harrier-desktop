/* eslint-disable import/no-extraneous-dependencies */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const readTarget = (path: string): string =>
  readFileSync(new URL(path, new URL('../../../../', import.meta.url)), 'utf8');

const readSource = (path: string): string => readTarget(`src/app/${path}`);

describe('room core contract', () => {
  it('keeps RoomInput on core hooks without raw room or client handles', () => {
    const source = readSource('features/room/RoomInput.tsx');
    expect(source).not.toContain('useMatrixClient');
    expect(source).not.toContain('RoomLike');
    expect(source).not.toContain('useCommands(mx');
    expect(source).not.toContain('getMemberDisplayName(room');
    expect(source).not.toContain('room.hasEncryptionStateEvent()');
    expect(source).toContain('useCoreSession()');
    expect(source).toContain('useCoreRoom(roomId)');
    expect(source).toContain('useRoomMembers(roomId)');
    expect(source).toContain('useCommands(core, roomId)');
    expect(source).toContain('coreRoom?.encrypted === true');
  });

  it('builds all commands from core operations without raw SDK calls', () => {
    const source = readSource('hooks/useCommands.ts');
    expect(source).not.toContain('MatrixClientCommandsLike');
    expect(source).not.toContain('RoomLike');
    expect(source).not.toContain('RoomMemberLike');
    expect(source).not.toMatch(/\bmx\./);
    expect(source).not.toContain('timestampToEvent');
    expect(source).not.toContain('createMessagesRequest');
    expect(source).not.toContain('http.authedRequest');
    expect(source).not.toContain('IContextResponse');
    expect(source).not.toContain('EventTimelineDirection');
    expect(source).not.toContain('Preset');
    expect(source).not.toContain('Visibility');
    expect(source).toContain('createCommandRecord');
  });

  it('keeps the command builder on core writes only', () => {
    const source = readSource('hooks/commands/createCommandRecord.ts');
    expect(source).not.toMatch(/\bmx\./);
    expect(source).not.toContain('useMatrixClient');
    expect(source).not.toContain('RoomLike');
    expect(source).not.toContain('RoomMemberLike');
    expect(source).not.toContain('timestampToEvent');
    expect(source).not.toContain('createMessagesRequest');
    expect(source).not.toContain('http.authedRequest');
    expect(source).not.toContain('IContextResponse');
    expect(source).not.toContain('EventTimelineDirection');
    expect(source).toContain('core.rooms.kick(');
    expect(source).toContain('core.rooms.ban(');
    expect(source).toContain('core.rooms.unban(');
    expect(source).toContain('core.rooms.createDm(');
    expect(source).toContain('core.rooms.sendState(');
    expect(source).toContain('core.timeline.eventsRange(');
    expect(source).toContain('core.send.redactConfirmed(');
  });

  it('removes the raw room lookup from RoomView', () => {
    const source = readSource('features/room/RoomView.tsx');
    expect(source).not.toContain('getMatrixClient');
    expect(source).not.toContain('getRoom(roomId)');
    expect(source).not.toContain('room={room}');
  });

  it('keeps developer tools on core writes without raw room handle or cast', () => {
    const develop = readSource('features/common-settings/developer-tools/DevelopTools.tsx');
    const send = readSource('features/common-settings/developer-tools/SendRoomEvent.tsx');
    const editor = readSource('features/common-settings/developer-tools/StateEventEditor.tsx');
    [develop, send, editor].forEach((source) => {
      expect(source).not.toContain('useRoom()');
      expect(source).not.toContain('useMatrixClient');
    });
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
  });
});
