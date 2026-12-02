import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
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

describe('task 11.2i2 residual raw consumers boundary', () => {
  it.each([
    'src/app/features/settings/devices/Devices.tsx',
    'src/app/features/room/RoomTimeline.tsx',
    'src/app/features/room/message/Message.tsx',
  ])('%s has no raw useMatrixClient consumer', (rel) => {
    const source = read(rel);
    expect(source).not.toMatch(/\buseMatrixClient\b/);
  });

  it('src/app/components/user-profile/UserModeration.tsx has no raw useRoom() consumer', () => {
    const source = read('src/app/components/user-profile/UserModeration.tsx');
    expect(hasNamedImport(source, 'useRoom', /\/hooks\/useRoom$/)).toBe(false);
    expect(source).not.toMatch(/\buseRoom\(/);
  });

  it.each(['src/app/features/room/RoomViewHeader.tsx', 'src/app/features/room/RoomTimeline.tsx'])(
    '%s has no raw useSpaceOptionally() consumer',
    (rel) => {
      const source = read(rel);
      expect(hasNamedImport(source, 'useSpaceOptionally', /\/hooks\/useSpace$/)).toBe(false);
      expect(source).not.toMatch(/\buseSpaceOptionally\(/);
    }
  );

  it.each([
    'src/app/utils/room.ts',
    'src/app/components/editor/autocomplete/RoomMentionAutocomplete.tsx',
    'src/app/pages/client/space/Space.tsx',
    'src/app/features/room/RoomInput.tsx',
    'src/app/pages/client/inbox/Notifications.tsx',
  ])('%s has no legacyStructural import', (rel) => {
    const source = read(rel);
    expect(source).not.toMatch(/legacyStructural/);
  });
});
