import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = path.join(packageRoot, 'src');
const forbidden = ['matrix-js-sdk', '@harrier/core-matrix-js'];

const collect = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return collect(file);
    return /\.(ts|tsx|js|jsx)$/.test(entry.name) ? [file] : [];
  });

/** This test names the forbidden modules itself, so it stays out of the scan. */
const scanned = (): string[] =>
  collect(sourceRoot).filter((file) => path.basename(file) !== 'boundary.test.ts');

describe('core-tauri boundary', () => {
  it('never imports matrix-js-sdk', () => {
    const offenders = scanned().filter((file) =>
      fs.readFileSync(file, 'utf8').includes('matrix-js-sdk')
    );

    expect(offenders).toEqual([]);
  });

  it('never imports @harrier/core-matrix-js', () => {
    const offenders = scanned().filter((file) =>
      fs.readFileSync(file, 'utf8').includes('@harrier/core-matrix-js')
    );

    expect(offenders).toEqual([]);
  });

  it('does not declare Matrix SDK dependencies', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8')
    ) as Record<string, Record<string, string> | undefined>;
    const dependencyNames = Object.keys({
      ...manifest.dependencies,
      ...manifest.devDependencies,
    });

    forbidden.forEach((name) => {
      expect(dependencyNames).not.toContain(name);
    });
  });
});
