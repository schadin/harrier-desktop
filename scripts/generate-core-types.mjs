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

function run(args) {
  const result = spawnSync('cargo', args, {
    cwd: workspaceRoot,
    stdio: 'inherit',
  });

  if (result.error) {
    process.stderr.write(`не удалось запустить cargo: ${result.error.message}\n`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run([
  'run',
  '--quiet',
  '--package',
  'harrier-core',
  '--bin',
  'harrier-core-types',
  '--',
  outputPath,
]);

run(['run', '--quiet', '--package', 'harrier', '--bin', 'export-core-bindings']);
