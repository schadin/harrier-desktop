import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';

const srcDir = fileURLToPath(new URL('.', import.meta.url));

const forbiddenFamilies = [
  '@tauri-apps/api',
  'react',
  'react-dom',
  'matrix-js-sdk',
  '@harrier/core-matrix-js',
  'matrix-widget-api',
];

const isForbidden = (specifier: string): boolean =>
  forbiddenFamilies.some((family) => specifier === family || specifier.startsWith(`${family}/`));

const importSpecifiers = (source: string): string[] => {
  const specifiers: string[] = [];
  const regex = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;
  let match = regex.exec(source);
  while (match) {
    specifiers.push(match[1]);
    match = regex.exec(source);
  }
  return specifiers;
};

describe('@harrier/core dependencies', () => {
  it('declares no runtime dependency on Matrix SDK, React, Tauri or widget API', () => {
    const deps = Object.keys({
      ...(pkg as { dependencies?: Record<string, string> }).dependencies,
    });
    const forbidden = deps.filter(
      (name) =>
        name.startsWith('matrix-js-sdk') ||
        name === 'react' ||
        name.startsWith('@tauri-apps') ||
        name === 'matrix-widget-api'
    );
    expect(forbidden).toEqual([]);
  });

  it('keeps public DTO sources free of Tauri, React, Matrix SDK and the JS engine', () => {
    const offenders: string[] = [];
    readdirSync(srcDir)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .forEach((file) => {
        const source = readFileSync(join(srcDir, file), 'utf8');
        importSpecifiers(source).forEach((specifier) => {
          if (isForbidden(specifier)) offenders.push(`${file}: ${specifier}`);
        });
      });
    expect(offenders).toEqual([]);
  });
});
