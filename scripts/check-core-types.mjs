#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(scriptDir, '..');
const committedPath = resolve(
  workspaceRoot,
  'client/packages/core/src/generated/core.ts'
);

const workDir = mkdtempSync(join(tmpdir(), 'harrier-core-types-'));
const generatedPath = join(workDir, 'core.ts');

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

try {
  const run = spawnSync(
    'cargo',
    [
      'run',
      '--quiet',
      '--package',
      'harrier-core',
      '--bin',
      'harrier-core-types',
      '--',
      generatedPath,
    ],
    { cwd: workspaceRoot, stdio: 'inherit' }
  );

  if (run.error) {
    fail(`не удалось запустить cargo: ${run.error.message}`);
  }
  if (run.status !== 0) {
    process.exit(run.status ?? 1);
  }

  let committed;
  try {
    committed = readFileSync(committedPath, 'utf8');
  } catch (error) {
    fail(`нет файла ${committedPath}: ${error.message}`);
  }

  const generated = readFileSync(generatedPath, 'utf8');
  if (committed !== generated) {
    const committedLines = committed.split('\n');
    const generatedLines = generated.split('\n');
    const index = generatedLines.findIndex(
      (line, position) => line !== committedLines[position]
    );
    const lineNumber = index === -1 ? 1 : index + 1;
    fail(
      [
        'Типы @harrier/core расходятся с Rust DTO.',
        `Файл: ${committedPath}`,
        `Строка: ${lineNumber}`,
        `Ожидалось: ${committedLines[lineNumber - 1] ?? '<конец файла>'}`,
        `Получено: ${generatedLines[lineNumber - 1] ?? '<конец файла>'}`,
        'Запустите npm run generate:core-types.',
      ].join('\n')
    );
  }

  process.stdout.write('Типы @harrier/core совпадают с Rust DTO.\n');
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
