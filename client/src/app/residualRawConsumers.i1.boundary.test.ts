import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const files = [
  'src/app/components/user-profile/PowerChip.tsx',
  'src/app/components/create-room/CreateRoomAliasInput.tsx',
  'src/app/components/LogoutDialog.tsx',
  'src/app/components/emoji-board/EmojiBoard.tsx',
  'src/app/components/image-pack-view/ImagePackView.tsx',
  'src/app/features/lobby/HierarchyItemMenu.tsx',
  'src/app/components/leave-space-prompt/LeaveSpacePrompt.tsx',
  'src/app/components/user-profile/UserChips.tsx',
  'src/app/features/settings/account/IgnoredUserList.tsx',
  'src/app/hooks/useSpaceHierarchy.ts',
  'src/app/components/event-readers/EventReaders.tsx',
  'src/app/features/room/reaction-viewer/ReactionViewer.tsx',
  'src/app/features/common-settings/general/RoomJoinRules.tsx',
  'src/app/features/lobby/LobbyHeader.tsx',
];

const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const hasNamedImport = (source: string, name: string, modulePattern: RegExp) => {
  const importRe = /import\s+(?:type\s+)?\{([\s\S]*?)\}\s+from\s+['"][^'"]+['"]/g;
  return Array.from(source.matchAll(importRe)).some((match) => {
    const full = match[0];
    const mod = full.match(/from\s+['"]([^'"]+)['"]/);
    if (!mod || !modulePattern.test(mod[1])) return false;
    const names = match[1]
      .split(',')
      .map((n) =>
        n
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)[0]
          .trim()
      )
      .filter(Boolean);
    return names.includes(name);
  });
};

describe('task 11.2i1 residual raw consumers boundary', () => {
  it.each(files)('%s has no forbidden raw imports/handles', (rel) => {
    const source = read(rel);
    expect(source).not.toMatch(/\buseMatrixClient\b/);
    expect(source).not.toMatch(/\bgetMatrixClient\b/);
    expect(hasNamedImport(source, 'useRoom', /\/hooks\/useRoom$/)).toBe(false);
    expect(hasNamedImport(source, 'useSpaceOptionally', /\/hooks\/useSpace$/)).toBe(false);
    expect(source).not.toMatch(/\bMatrixErrorLike\b/);
    expect(source).not.toMatch(/legacyStructural/);
  });
});
