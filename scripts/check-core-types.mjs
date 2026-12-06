#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(scriptDir, '..');
const coreTypesPath = resolve(
  workspaceRoot,
  'client/packages/core/src/generated/core.ts'
);
const commandBindingsPath = resolve(
  workspaceRoot,
  'client/packages/core-tauri/src/generated/commands.ts'
);

const workDir = mkdtempSync(join(tmpdir(), 'harrier-core-types-'));

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function run(args) {
  const result = spawnSync('cargo', args, { cwd: workspaceRoot, stdio: 'inherit' });

  if (result.error) {
    fail(`не удалось запустить cargo: ${result.error.message}`);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function compare(committedPath, generatedPath, title) {
  let committed;
  try {
    committed = readFileSync(committedPath, 'utf8');
  } catch (error) {
    fail(`нет файла ${committedPath}: ${error.message}`);
  }

  const generated = readFileSync(generatedPath, 'utf8');
  if (committed === generated) return;

  const committedLines = committed.split('\n');
  const generatedLines = generated.split('\n');
  const index = generatedLines.findIndex(
    (line, position) => line !== committedLines[position]
  );
  const lineNumber = index === -1 ? 1 : index + 1;
  fail(
    [
      title,
      `Файл: ${committedPath}`,
      `Строка: ${lineNumber}`,
      `Ожидалось: ${committedLines[lineNumber - 1] ?? '<конец файла>'}`,
      `Получено: ${generatedLines[lineNumber - 1] ?? '<конец файла>'}`,
      'Запустите npm run generate:core-types.',
    ].join('\n')
  );
}

try {
  const generatedTypesPath = join(workDir, 'core.ts');
  run([
    'run',
    '--quiet',
    '--package',
    'harrier-core',
    '--bin',
    'harrier-core-types',
    '--',
    generatedTypesPath,
  ]);
  compare(
    coreTypesPath,
    generatedTypesPath,
    'Типы @harrier/core расходятся с Rust DTO.'
  );

  const generatedBindingsPath = join(workDir, 'commands.ts');
  run([
    'run',
    '--quiet',
    '--package',
    'harrier',
    '--bin',
    'export-core-bindings',
    '--',
    generatedBindingsPath,
  ]);
  compare(
    commandBindingsPath,
    generatedBindingsPath,
    'Привязки команд @harrier/core-tauri расходятся с Rust.'
  );

  process.stdout.write(
    'Типы @harrier/core и привязки команд совпадают с Rust.\n'
  );
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
