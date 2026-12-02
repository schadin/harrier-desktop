#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(scriptDir, '..');
const outputPath = resolve(
  workspaceRoot,
  'client/packages/core/src/generated/core.ts'
);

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
    outputPath,
  ],
  { cwd: workspaceRoot, stdio: 'inherit' }
);

if (run.error) {
  process.stderr.write(`не удалось запустить cargo: ${run.error.message}\n`);
  process.exit(1);
}

process.exit(run.status ?? 1);
