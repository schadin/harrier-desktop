import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const boundaryScript = fileURLToPath(
  new URL('../../../scripts/check-core-boundary.mjs', import.meta.url)
);
const sdkPackage = ['matrix', 'js-sdk'].join('-');
const sdkClientImport = `import { MatrixClient } from '${sdkPackage}';\n`;

const runBoundary = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'harrier-core-boundary-'));
  try {
    Object.entries(files).forEach(([relativePath, content]) => {
      const file = join(root, relativePath);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content, 'utf8');
    });
    return spawnSync(process.execPath, [boundaryScript], { cwd: root, encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const expectAccepted = (result: ReturnType<typeof runBoundary>) => {
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  expect(result.stdout).toBe('Core boundary check passed.\n');
  expect(result.stderr).toBe('');
};

const expectRejected = (result: ReturnType<typeof runBoundary>) => {
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('Core boundary check failed:');
};

describe('core boundary CLI', () => {
  it('rejects matrix-js-sdk imports in src', () => {
    const result = runBoundary({
      'src/legacy.ts': `${sdkClientImport}export type Client = MatrixClient;\n`,
    });

    expectRejected(result);
    expect(result.stderr).toContain('src/legacy.ts: SDK вне core-matrix-js (matrix-js-sdk');
  });

  it('accepts matrix-js-sdk imports in the core-matrix-js adapter', () => {
    const result = runBoundary({
      'packages/core-matrix-js/src/adapter.ts': `${sdkClientImport}export type Client = MatrixClient;\n`,
      'packages/core-matrix-js/src/index.ts':
        "export { createMatrixJsCoreFromSession } from './session';\nexport { createAuthOperations } from './auth';\nexport type { MatrixJsSession, MatrixJsCoreOptions } from './session';\n",
    });

    expectAccepted(result);
  });

  it('rejects EventTimelineSetHandlerMap in src', () => {
    const result = runBoundary({
      'src/legacy.ts': 'export type Handlers = EventTimelineSetHandlerMap;\n',
    });

    expectRejected(result);
    expect(result.stderr).toContain('src/legacy.ts');
    expect(result.stderr).toContain('EventTimelineSetHandlerMap');
  });

  it('accepts plain core view types in src', () => {
    const result = runBoundary({
      'src/view.ts':
        "import type { RoomView } from '@harrier/core';\nexport type View = RoomView;\n",
    });

    expectAccepted(result);
  });

  it('accepts EventTimelineSetHandlerMap in the core-matrix-js adapter', () => {
    const result = runBoundary({
      'packages/core-matrix-js/src/adapter.ts':
        'export type Handlers = EventTimelineSetHandlerMap;\n',
      'packages/core-matrix-js/src/index.ts':
        "export { createMatrixJsCoreFromSession } from './session';\nexport { createAuthOperations } from './auth';\nexport type { MatrixJsSession, MatrixJsCoreOptions } from './session';\n",
    });

    expectAccepted(result);
  });

  it('rejects EventTimelineSetHandlerMap in non-adapter packages', () => {
    const result = runBoundary({
      'packages/core/src/legacy.ts': 'export type Handlers = EventTimelineSetHandlerMap;\n',
    });

    expectRejected(result);
    expect(result.stderr).toContain('packages/core/src/legacy.ts');
    expect(result.stderr).toContain('EventTimelineSetHandlerMap');
  });

  it('rejects raw identifiers in f3 scoped files', () => {
    const result = runBoundary({
      'src/app/pages/client/inbox/Notifications.tsx':
        'export type X = MatrixEventLike | RoomLike | EventTimelineLike | EventTimelineSetLike;\n',
    });
    expectRejected(result);
    expect(result.stderr).toContain('MatrixEventLike');
  });

  it('rejects raw imports/hooks in f3 scoped files', () => {
    const result = runBoundary({
      'src/app/features/message-search/SearchResultGroup.tsx':
        "import { useMatrixEventRenderer } from '../../hooks/useMatrixEventRenderer';\nexport const x = useMatrixEventRenderer;\n",
    });
    expectRejected(result);
    expect(result.stderr).toContain('useMatrixEventRenderer');
  });

  it('rejects raw property calls in f3 scoped files', () => {
    const result = runBoundary({
      'src/app/pages/client/inbox/Notifications.tsx':
        'export const x = (room: any) => room.getTimelineForEvent("e");\n',
    });
    expectRejected(result);
    expect(result.stderr).toContain('.getTimelineForEvent(');
  });

  it('rejects core.timeline.event in inbox/search scoped files', () => {
    const result = runBoundary({
      'src/app/features/message-search/SearchResultGroup.tsx':
        'export const x = (core: any) => core.timeline.event("r","e");\n',
    });
    expectRejected(result);
    expect(result.stderr).toContain('core.timeline.event(');
  });

  it('accepts plain core types in f3 scoped files', () => {
    const result = runBoundary({
      'src/app/features/search/palette/unread.ts':
        "import type { RoomView, TimelineItem, NotificationView, SessionView } from '@harrier/core';\nexport type X = RoomView | TimelineItem | NotificationView | SessionView;\n",
    });
    expectAccepted(result);
  });

  it('rejects forbidden raw identifiers in src', () => {
    const result = runBoundary({
      'src/legacy.ts': 'export const x = (core: any) => getMatrixClient(core);\n',
    });
    expectRejected(result);
    expect(result.stderr).toContain('getMatrixClient');
  });

  it('rejects forbidden raw structural types in src', () => {
    const result = runBoundary({
      'src/legacy.ts': 'export type X = RoomLike;\n',
    });
    expectRejected(result);
    expect(result.stderr).toContain('RoomLike');
  });

  it('rejects renamed raw structural method signatures in src', () => {
    const result = runBoundary({
      'src/legacy.ts':
        'export interface RenamedTimeline {\n  getLiveTimeline(): unknown;\n  getTimelineForEvent(id: string): unknown;\n  findEventById(id: string): unknown;\n}\n',
    });
    expectRejected(result);
    expect(result.stderr).toContain('getLiveTimeline');
  });

  it('accepts adapter-internal raw identifiers outside public index', () => {
    const result = runBoundary({
      'packages/core-matrix-js/src/internal.ts': `${sdkClientImport}export const x = (client: MatrixClient) => client;\n`,
      'packages/core-matrix-js/src/index.ts':
        "export { createMatrixJsCoreFromSession } from './session';\nexport { createAuthOperations } from './auth';\nexport type { MatrixJsSession, MatrixJsCoreOptions } from './session';\n",
    });
    expectAccepted(result);
  });

  it('rejects adapter public index exports outside allowlist', () => {
    const result = runBoundary({
      'packages/core-matrix-js/src/index.ts':
        "export { createMatrixJsCoreFromSession } from './session';\nexport { createAuthOperations } from './auth';\nexport { createMatrixJsClient } from './session';\nexport type { MatrixJsSession, MatrixJsCoreOptions } from './session';\n",
    });
    expectRejected(result);
    expect(result.stderr).toContain('createMatrixJsClient');
  });

  it('accepts exact adapter public index allowlist', () => {
    const result = runBoundary({
      'packages/core-matrix-js/src/index.ts':
        "export { createMatrixJsCoreFromSession } from './session';\nexport { createAuthOperations } from './auth';\nexport type { MatrixJsSession, MatrixJsCoreOptions } from './session';\n",
    });
    expectAccepted(result);
  });

  it('rejects missing adapter public index when adapter exists', () => {
    const result = runBoundary({
      'packages/core-matrix-js/src/adapter.ts': `${sdkClientImport}export type Client = MatrixClient;\n`,
    });
    expectRejected(result);
    expect(result.stderr).toContain('отсутствует public index адаптера');
  });

  it('allows only documented core-matrix-js factory imports in src', () => {
    const result = runBoundary({
      'src/client/initMatrix.ts':
        "import { createMatrixJsCoreFromSession } from '@harrier/core-matrix-js';\nexport const init = createMatrixJsCoreFromSession;\n",
      'src/app/pages/auth/login/loginUtil.ts':
        "import { createAuthOperations } from '@harrier/core-matrix-js';\nexport const auth = createAuthOperations;\n",
      'src/app/other.ts':
        "import { createMatrixJsCoreFromSession } from '@harrier/core-matrix-js';\nexport const x = createMatrixJsCoreFromSession;\n",
    });
    expectRejected(result);
    expect(result.stderr).toContain('src/app/other.ts');
  });

  it('rejects matrix-widget-api in public core package', () => {
    const result = runBoundary({
      'packages/core/src/widget.ts':
        "import { WidgetApi } from 'matrix-widget-api';\nexport type W = WidgetApi;\n",
      'packages/core-matrix-js/src/index.ts':
        "export { createMatrixJsCoreFromSession } from './session';\nexport { createAuthOperations } from './auth';\nexport type { MatrixJsSession, MatrixJsCoreOptions } from './session';\n",
    });
    expectRejected(result);
    expect(result.stderr).toContain('matrix-widget-api');
  });

  it('ignores raw identifiers in comments and strings', () => {
    const result = runBoundary({
      'src/view.ts': "// getMatrixClient RoomLike\nexport const x = 'getMatrixClient RoomLike';\n",
    });
    expectAccepted(result);
  });
});
