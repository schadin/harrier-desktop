import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const clientRoot = fileURLToPath(new URL('../../../', import.meta.url));
const runtimePrefix = 'src/client/runtime/';
const jsAdapter = '@harrier/core-matrix-js';
const matrixSdk = 'matrix-js-sdk';

const sourceFile = /\.(ts|tsx)$/;
const testFile = /\.test\.(ts|tsx)$/;

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) return walk(file);
    return sourceFile.test(entry.name) ? [file] : [];
  });

const toPosix = (file: string) => relative(clientRoot, file).split(sep).join('/');

const readText = (file: string) => readFileSync(file, 'utf8');

const escapeSpecifier = (specifier: string) => specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const importsFrom = (file: string, specifier: string): boolean =>
  new RegExp(`from\\s+['"]${escapeSpecifier(specifier)}['"]`).test(readText(file));

const importsNamed = (file: string, specifier: string, name: string): boolean =>
  new RegExp(
    `import\\s+(?:type\\s+)?\\{[\\s\\S]*?\\b${escapeSpecifier(
      name
    )}\\b[\\s\\S]*?\\}\\s+from\\s+['"]${escapeSpecifier(specifier)}['"]`
  ).test(readText(file));

const srcFiles = walk(join(clientRoot, 'src')).filter((file) => !testFile.test(file));

describe('runtime boundary in src', () => {
  it('imports createAuthOperations from the JS adapter only inside the runtime', () => {
    const direct = srcFiles
      .filter((file) => importsNamed(file, jsAdapter, 'createAuthOperations'))
      .map(toPosix);

    expect(direct).toEqual(direct.filter((file) => file.startsWith(runtimePrefix)));
  });

  it('keeps the JS adapter away from app code', () => {
    const appFiles = srcFiles.filter((file) => toPosix(file).startsWith('src/app/'));
    const violations = appFiles.filter((file) => importsFrom(file, jsAdapter)).map(toPosix);

    expect(violations).toEqual([]);
  });
});

describe('runtime boundary of the Rust branch', () => {
  it('keeps matrix-js-sdk out of the runtime', () => {
    const runtimeFiles = srcFiles.filter((file) => toPosix(file).startsWith(runtimePrefix));
    const violations = runtimeFiles.filter((file) => importsFrom(file, matrixSdk)).map(toPosix);

    expect(violations).toEqual([]);
  });

  it('keeps matrix-js-sdk out of the Tauri adapter', () => {
    const adapterFiles = walk(join(clientRoot, 'packages', 'core-tauri', 'src')).filter(
      (file) => !testFile.test(file)
    );
    const violations = adapterFiles.filter((file) => importsFrom(file, matrixSdk)).map(toPosix);

    expect(violations).toEqual([]);
  });
});

describe('core boundary allowlist', () => {
  it('drops the translated auth pages from the createAuthOperations allowlist', () => {
    const script = readText(join(clientRoot, 'scripts', 'check-core-boundary.mjs'));
    const block = /const authFactoryAllowlist = new Set\(\[([\s\S]*?)\]\)/.exec(script)?.[1] ?? '';
    const entries = [...block.matchAll(/'([^']+)'/g)].map((match) => match[1]);

    expect(entries.filter((entry) => entry.startsWith('src/app/'))).toEqual([]);
  });
});
