import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const files = [
  'src/app/plugins/call/CallEmbed.ts',
  'src/app/plugins/call/WidgetDriverAdapter.ts',
  'src/app/plugins/call/widgetEventMapper.ts',
  'src/app/plugins/call/types.ts',
  'src/app/hooks/useCallEmbed.ts',
  'src/app/hooks/useCall.ts',
  'src/app/hooks/useCallSpeakers.ts',
  'src/app/state/callEmbed.ts',
  'src/app/components/CallEmbedProvider.tsx',
  'src/app/features/call/CallView.tsx',
  'src/app/features/call/CallMemberCard.tsx',
  'src/app/features/call/PrescreenControls.tsx',
  'src/app/features/call-status/CallStatus.tsx',
  'src/app/features/room/Room.tsx',
  'src/app/features/room/RoomViewHeader.tsx',
  'src/app/features/room-nav/RoomNavItem.tsx',
  'src/app/pages/CallStatusRenderer.tsx',
].map((p) => path.join(root, p));

const forbiddenImports = new Set(['matrix-js-sdk', '@harrier/core-matrix-js']);

const forbiddenNames = new Set([
  'getMatrixClient',
  'useMatrixClient',
  'CallWidgetDriver',
  'MatrixClientLike',
  'MatrixClientCallLike',
  'MatrixClientCallEventEmitterLike',
  'MatrixClientCallEventMap',
  'RoomLike',
  'MatrixEventLike',
  'TimelineEventHandler',
  'ClientEvent',
  'RoomEvent',
  'MatrixEventEvent',
  'RoomStateEvent',
  'EventType',
  'RelationType',
]);

function collectViolations(sourceText: string, fileName: string): string[] {
  const sf = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const violations: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const mod = node.moduleSpecifier.text;
      if (forbiddenImports.has(mod) || mod.startsWith('matrix-js-sdk/')) {
        violations.push(`import:${mod}`);
      }
      if (node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
        node.importClause.namedBindings.elements.forEach((el) => {
          const name = el.propertyName?.text ?? el.name.text;
          if (forbiddenNames.has(name)) violations.push(`named:${name}`);
        });
      }
      if (node.importClause?.name && forbiddenNames.has(node.importClause.name.text)) {
        violations.push(`default:${node.importClause.name.text}`);
      }
    }
    if (ts.isIdentifier(node) && forbiddenNames.has(node.text)) {
      const { parent } = node;
      if (!ts.isImportSpecifier(parent) && !ts.isImportClause(parent)) {
        violations.push(`id:${node.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return violations;
}

describe('call UI boundary', () => {
  it('call UI/atom/context files contain no raw SDK/call-driver imports or identifiers', () => {
    const missing: string[] = [];
    const bad: Array<{ file: string; violations: string[] }> = [];
    files.forEach((file) => {
      if (!fs.existsSync(file)) {
        missing.push(path.relative(root, file));
        return;
      }
      const source = fs.readFileSync(file, 'utf8');
      const violations = collectViolations(source, file);
      if (violations.length > 0)
        bad.push({ file: path.relative(root, file), violations: [...new Set(violations)] });
    });
    expect(missing).toEqual([]);
    expect(bad).toEqual([]);
  });

  it('AST gate has positive/negative fixtures', () => {
    const badSource = `import { CallWidgetDriver } from '@harrier/core-matrix-js';\nconst x: RoomLike = null as any;`;
    const okSource = `import { type CallView } from '@harrier/core';\nconst roomId: string = '!r:ex';`;
    expect(collectViolations(badSource, 'bad.ts').length).toBeGreaterThan(0);
    expect(collectViolations(okSource, 'ok.ts')).toEqual([]);
  });
});
