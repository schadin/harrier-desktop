import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sourceOf = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8');

const collect = (source: string, pattern: RegExp): string[] => {
  const names: string[] = [];
  const regex = new RegExp(pattern.source, `${pattern.flags}g`);
  let match = regex.exec(source);
  while (match) {
    names.push(match[1]);
    match = regex.exec(source);
  }
  return names;
};

const generatedNames = new Set(
  collect(sourceOf('generated/core.ts'), /export type ([A-Za-z0-9_$]+)/)
);

const viewsSource = sourceOf('views.ts');

const localDeclarations = new Set(
  collect(viewsSource, /^(?:export\s+)?(?:type|interface|class|enum)\s+([A-Za-z0-9_$]+)/m)
);

const generatedReexports = new Set<string>();
collect(viewsSource, /export\s+type\s*\{([^}]*)\}\s*from\s*['"]\.\/generated\/core['"]/).forEach(
  (block) => {
    block.split(',').forEach((name) => {
      const trimmed = name.trim();
      if (trimmed.length > 0) generatedReexports.add(trimmed);
    });
  }
);

const phaseOneNames = [
  'SessionView',
  'SyncView',
  'RoomSummaryView',
  'RoomView',
  'TimelineView',
  'TimelineItem',
] as const;

const handwrittenNames = [
  'MemberView',
  'NotificationView',
  'CallWidgetView',
  'UploadView',
] as const;

describe('views module and generated DTO', () => {
  it('reads the phase 1 DTO set from the generated file', () => {
    expect(generatedNames.size).toBeGreaterThan(0);
    phaseOneNames.forEach((name) => expect(generatedNames.has(name)).toBe(true));
  });

  it('declares no local name that the generated file already owns', () => {
    const duplicated = [...localDeclarations].filter((name) => generatedNames.has(name));
    expect(duplicated, `views.ts дублирует generated-имена: ${duplicated.join(', ')}`).toEqual([]);
  });

  it('reexports the phase 1 views from the generated file', () => {
    const missing = phaseOneNames.filter((name) => !generatedReexports.has(name));
    expect(missing, `views.ts не реэкспортирует: ${missing.join(', ')}`).toEqual([]);
  });

  it('does not hide the generated file behind an export star', () => {
    expect(viewsSource).not.toMatch(/export\s+\*\s+from\s+['"]\.\/generated\/core['"]/);
  });

  it('keeps the handwritten future domains in place', () => {
    const missing = handwrittenNames.filter((name) => !localDeclarations.has(name));
    expect(missing, `views.ts потерял рукописные типы: ${missing.join(', ')}`).toEqual([]);
  });
});
