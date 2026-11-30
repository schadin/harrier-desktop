import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const adapter = path.join(root, 'packages/core-matrix-js');
const contract = path.join(root, 'packages/core/src');
const errors = [];

const walk = (dir, visit) => {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(file, visit);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      visit(file);
    }
  });
};

const imports = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  const pattern = /(?:from\s*|import\s*)['"]([^'"]+)['"]/g;
  return Array.from(text.matchAll(pattern), (match) => match[1]);
};

const forbiddenLegacyIdentifiers = new Set(['EventTimelineSetHandlerMap']);

const legacyIdentifiers = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    if (ts.isIdentifier(node) && forbiddenLegacyIdentifiers.has(node.text)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      found.push({ identifier: node.text, line: line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

const checkLegacyIdentifiers = (file) => {
  legacyIdentifiers(file).forEach(({ identifier, line }) => {
    errors.push(`${path.relative(root, file)}: ${identifier} вне core-matrix-js (строка ${line})`);
  });
};

walk(path.join(root, 'src'), (file) => {
  imports(file).forEach((specifier) => {
    if (specifier === 'matrix-js-sdk' || specifier.startsWith('matrix-js-sdk/')) {
      errors.push(`${path.relative(root, file)}: SDK вне core-matrix-js (${specifier})`);
    }
  });
  checkLegacyIdentifiers(file);
});

walk(path.join(root, 'packages'), (file) => {
  if (!file.startsWith(`${adapter}${path.sep}`)) {
    imports(file).forEach((specifier) => {
      if (specifier === 'matrix-js-sdk' || specifier.startsWith('matrix-js-sdk/')) {
        errors.push(`${path.relative(root, file)}: SDK вне core-matrix-js (${specifier})`);
      }
    });
    checkLegacyIdentifiers(file);
  }
});

walk(contract, (file) => {
  imports(file).forEach((specifier) => {
    if (specifier === 'matrix-js-sdk' || specifier.startsWith('matrix-js-sdk/')) {
      errors.push(`${path.relative(root, file)}: SDK в публичном контракте (${specifier})`);
    }
  });
});

const scopedFiles = new Set([
  'src/app/pages/client/inbox/Notifications.tsx',
  'src/app/pages/client/ClientNonUIFeatures.tsx',
  'src/app/utils/notification.ts',
  'src/app/features/message-search/SearchResultGroup.tsx',
  'src/app/features/search/Search.tsx',
  'src/app/features/search/palette/unread.ts',
  'src/app/features/search/palette/usePaletteItems.ts',
]);

const noContextFiles = new Set([
  'src/app/pages/client/inbox/Notifications.tsx',
  'src/app/features/message-search/SearchResultGroup.tsx',
]);

const forbiddenScopedIdentifiers = [
  'MatrixEventLike',
  'RoomLike',
  'EventTimelineLike',
  'EventTimelineSetLike',
  'NotificationEvent',
  'UnreadClientLike',
  'UnreadRoomLike',
  'UnreadEventLike',
];

const forbiddenScopedImports = [
  'useMatrixClient',
  'useMatrixEventRenderer',
  'EncryptedContent',
  'getEditedEvent',
];

const forbiddenScopedCalls = [
  '.getRoom(',
  '.getRooms(',
  '.getTimelineForEvent(',
  '.getUnfilteredTimelineSet(',
  '.findEventById(',
  '.getUnsigned(',
  '.getContent(',
  '.isRedacted(',
  '.decryptionFailureReason',
];

const hasIdentifier = (file, name) => {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isIdentifier(node) && node.text === name) found = true;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

walk(path.join(root, 'src'), (file) => {
  const rel = path.relative(root, file).split(path.sep).join('/');
  if (!scopedFiles.has(rel)) return;
  const text = fs.readFileSync(file, 'utf8');

  forbiddenScopedImports.forEach((name) => {
    if (text.includes(name)) {
      errors.push(`${rel}: запрещённый raw/import ${name} в f3 scope`);
    }
  });

  forbiddenScopedIdentifiers.forEach((name) => {
    if (hasIdentifier(file, name)) {
      errors.push(`${rel}: запрещённый raw идентификатор ${name} в f3 scope`);
    }
  });

  forbiddenScopedCalls.forEach((call) => {
    if (text.includes(call)) {
      errors.push(`${rel}: запрещённый raw call ${call} в f3 scope`);
    }
  });

  if (noContextFiles.has(rel) && text.includes('core.timeline.event(')) {
    errors.push(`${rel}: core.timeline.event( запрещён в f3 inbox/search`);
  }
});

const deletedFiles = [
  'src/app/hooks/useMatrixEventRenderer.ts',
  'src/app/features/room/message/EncryptedContent.tsx',
];

deletedFiles.forEach((rel) => {
  if (fs.existsSync(path.join(root, rel))) {
    errors.push(`${rel}: файл должен быть удалён после f3`);
  }
});

walk(path.join(root, 'src'), (file) => {
  const rel = path.relative(root, file).split(path.sep).join('/');
  if (/\.test\.[tj]sx?$/.test(rel)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (
    /(?:from\s+['"][^'"]*useMatrixEventRenderer['"]|import\s+.*useMatrixEventRenderer)/.test(text)
  ) {
    errors.push(`${rel}: useMatrixEventRenderer должен иметь 0 consumers после f3`);
  }
  if (/(?:from\s+['"][^'"]*EncryptedContent['"]|\bEncryptedContent\b)/.test(text)) {
    errors.push(`${rel}: EncryptedContent должен иметь 0 consumers после f3`);
  }
});

if (errors.length > 0) {
  process.stderr.write(`Core boundary check failed:\n${errors.join('\n')}\n`);
  process.exit(1);
}

process.stdout.write('Core boundary check passed.\n');
