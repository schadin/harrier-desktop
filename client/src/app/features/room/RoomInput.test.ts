/* eslint-disable import/no-extraneous-dependencies */
import type { MemberView } from '@harrier/core';
import type { Editor } from 'slate';
import { describe, expect, it } from 'vitest';

import { BlockType } from '../../components/editor/types';
import { getMentions, type MentionsData } from '../../components/editor/output';
import { addReplyMention, resolveReplyDisplayName } from './roomInputModel';

const ALICE = '@alice:example.org';
const BOB = '@bob:example.org';

const mention = (userId: string, name = userId) => ({
  type: BlockType.Mention,
  id: userId,
  name,
  children: [],
});

const editorWith = (children: unknown[]): Editor => ({ children } as unknown as Editor);

const mentionsOf = (myUserId: string | null | undefined, children: unknown[]): MentionsData =>
  getMentions(myUserId, editorWith(children));

const member = (userId: string, rawDisplayName?: string): MemberView =>
  ({
    userId,
    displayName: rawDisplayName ?? userId,
    rawDisplayName,
    membership: 'join',
    powerLevel: 0,
  } as MemberView);

describe('RoomInput mention rules', () => {
  it('collects valid user mentions and excludes self', () => {
    const data = mentionsOf(ALICE, [mention(BOB), mention(ALICE)]);
    expect(Array.from(data.users)).toEqual([BOB]);
    expect(data.room).toBe(false);
  });

  it('marks @room mentions', () => {
    const data = mentionsOf(ALICE, [mention('@room')]);
    expect(data.room).toBe(true);
    expect(data.users.size).toBe(0);
  });

  it('ignores mentions inside code blocks', () => {
    const data = mentionsOf(ALICE, [
      { type: BlockType.CodeBlock, children: [mention(BOB)] },
      mention(BOB),
    ]);
    expect(Array.from(data.users)).toEqual([BOB]);
  });

  it('deduplicates repeated user mentions', () => {
    const data = mentionsOf(ALICE, [mention(BOB), mention(BOB)]);
    expect(Array.from(data.users)).toEqual([BOB]);
  });

  it('treats a null session id as a real value', () => {
    const data = mentionsOf(null, [mention(BOB)]);
    expect(Array.from(data.users)).toEqual([BOB]);
  });
});

describe('RoomInput reply rules', () => {
  it('adds a reply mention for another user', () => {
    const data = mentionsOf(ALICE, []);
    addReplyMention(data, BOB, ALICE);
    expect(Array.from(data.users)).toEqual([BOB]);
  });

  it('does not add a reply mention for self', () => {
    const data = mentionsOf(ALICE, []);
    addReplyMention(data, ALICE, ALICE);
    expect(data.users.size).toBe(0);
  });

  it('adds a reply mention when the session is null', () => {
    const data = mentionsOf(null, []);
    addReplyMention(data, BOB, null);
    expect(Array.from(data.users)).toEqual([BOB]);
  });

  it('resolves the reply name from rawDisplayName, localpart then MXID', () => {
    expect(resolveReplyDisplayName([member(BOB, 'Bob')], BOB)).toBe('Bob');
    expect(resolveReplyDisplayName([member(BOB, BOB)], BOB)).toBe('bob');
    expect(resolveReplyDisplayName([], BOB)).toBe('bob');
  });
});
