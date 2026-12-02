import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const adapterDir = path.join(root, 'packages/core-matrix-js');
const adapterIndex = path.join(adapterDir, 'src/index.ts');
const errors = [];

const rel = (file) => path.relative(root, file).split(path.sep).join('/');

const walk = (dir, visit) => {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(file, visit);
    } else if (/\.(ts|tsx|js|jsx|mts|cts)$/.test(entry.name)) {
      visit(file);
    }
  });
};

const isAdapterFile = (file) => file.startsWith(`${adapterDir}${path.sep}`);
const isTestFile = (file) =>
  /\.test\.[tj]sx?$/.test(rel(file)) || /(^|\/)__tests__\//.test(rel(file));

const parse = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  return { text, source };
};

const getModuleSpecifier = (node) => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
      ? node.moduleSpecifier.text
      : null;
  }
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
  ) {
    const [arg] = node.arguments;
    return arg && ts.isStringLiteral(arg) ? arg.text : null;
  }
  return null;
};

const collectImports = (file, source) => {
  const found = [];
  const visit = (node) => {
    const specifier = getModuleSpecifier(node);
    if (specifier) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      found.push({ specifier, line: line + 1, node });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

const rawIdentifiers = new Set([
  'getMatrixClient',
  'registerMatrixClient',
  'useMatrixClient',
  'createMatrixJsClient',
  'createMatrixJsCore',
  'CallWidgetDriver',
  'MatrixClientLike',
  'MatrixClientCommandsLike',
  'MatrixClientCallLike',
  'MatrixClientCallEventEmitterLike',
  'MatrixCryptoLike',
  'MatrixEventLike',
  'RoomLike',
  'RoomMemberLike',
  'RoomStateLike',
  'RelationsLike',
  'RelationsContainerLike',
  'EventTimelineSetLike',
  'EventTimelineLike',
  'TimelineEventHandler',
  'MatrixClientCallEventMap',
  'EventTimelineSetHandlerMap',
  'GeneratedSecretStorageKeyLike',
  'UploadProgressLike',
  'UploadResponseLike',
  'UploadOptionsLike',
  'MatrixHttpLike',
  'MatrixErrorLike',
  'MatrixErrorData',
  'LegacyMatrixError',
  'MatrixContent',
  'ClientEvent',
  'RoomEvent',
  'MatrixEventEvent',
  'RoomStateEvent',
  'NotificationCountType',
  'EventTimelineDirection',
]);

const sdkEventMapKeys = new Set([
  'Room.timeline',
  'RoomState.events',
  'Event.decrypted',
  'toDeviceEvent',
]);

const forbiddenStructuralMethods = new Set([
  'getLiveTimeline',
  'getTimelineForEvent',
  'getUnfilteredTimelineSet',
  'findEventById',
  'getEffectiveEvent',
  'attemptDecryption',
  'decryptEventIfNeeded',
  'authedRequest',
  'createMessagesRequest',
  'timestampToEvent',
  'getSortedAnnotationsByKey',
  'getChildEventsForEvent',
]);

const checkRawIdentifiers = (file, source) => {
  const visit = (node) => {
    if (ts.isIdentifier(node) && rawIdentifiers.has(node.text)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      errors.push(`${rel(file)}: raw идентификатор ${node.text} вне adapter (строка ${line})`);
    }
    if (
      ts.isLiteralTypeNode(node) &&
      ts.isStringLiteral(node.literal) &&
      sdkEventMapKeys.has(node.literal.text)
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      errors.push(
        `${rel(file)}: raw event map key ${node.literal.text} вне adapter (строка ${line})`
      );
    }
    if (
      ts.isPropertySignature(node) &&
      ts.isStringLiteral(node.name) &&
      sdkEventMapKeys.has(node.name.text)
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      errors.push(`${rel(file)}: raw event map key ${node.name.text} вне adapter (строка ${line})`);
    }
    if (ts.isMethodSignature(node) || ts.isPropertySignature(node)) {
      const name = node.name;
      const textName =
        ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)
          ? name.text
          : null;
      if (textName && forbiddenStructuralMethods.has(textName)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        errors.push(`${rel(file)}: raw structural method ${textName} вне adapter (строка ${line})`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
};

const isSdkSpecifier = (specifier) =>
  specifier === 'matrix-js-sdk' || specifier.startsWith('matrix-js-sdk/');

const isWidgetApiSpecifier = (specifier) =>
  specifier === 'matrix-widget-api' || specifier.startsWith('matrix-widget-api/');

const checkImports = (file, source) => {
  const records = collectImports(file, source);
  records.forEach(({ specifier, line }) => {
    if (isSdkSpecifier(specifier) && !isAdapterFile(file)) {
      errors.push(`${rel(file)}: SDK вне core-matrix-js (${specifier}, строка ${line})`);
    }
    if (isWidgetApiSpecifier(specifier) && rel(file).startsWith('packages/core/src/')) {
      errors.push(
        `${rel(file)}: matrix-widget-api в публичном core (${specifier}, строка ${line})`
      );
    }
  });
};

const authFactoryAllowlist = new Set([
  'src/app/components/AuthFlowsLoader.tsx',
  'src/app/hooks/usePasswordEmail.ts',
  'src/app/hooks/useRegisterEmail.ts',
  'src/app/pages/auth/SSOLogin.tsx',
  'src/app/pages/auth/login/loginUtil.ts',
  'src/app/pages/auth/register/registerUtil.ts',
  'src/app/pages/auth/reset-password/resetPasswordUtil.ts',
  'src/app/pages/client/AutoDiscovery.tsx',
]);

const checkCoreMatrixJsImportsInSrc = (file, source) => {
  const fileRel = rel(file);
  if (!fileRel.startsWith('src/')) return;
  collectImports(file, source).forEach(({ specifier, line, node }) => {
    const isCoreMatrixJs =
      specifier === '@harrier/core-matrix-js' || specifier.startsWith('@harrier/core-matrix-js/');
    const isRelativeAdapter =
      specifier.includes('packages/core-matrix-js/src') || specifier.includes('core-matrix-js/src');
    if (!isCoreMatrixJs && !isRelativeAdapter) return;

    if (specifier !== '@harrier/core-matrix-js') {
      errors.push(`${fileRel}: запрещённый deep/relative import ${specifier} (строка ${line})`);
      return;
    }

    if (!ts.isImportDeclaration(node)) {
      errors.push(
        `${fileRel}: запрещённый non-import use of @harrier/core-matrix-js (строка ${line})`
      );
      return;
    }

    const clause = node.importClause;
    if (
      !clause ||
      clause.name ||
      !clause.namedBindings ||
      !ts.isNamedImports(clause.namedBindings)
    ) {
      errors.push(
        `${fileRel}: запрещённый default/namespace import @harrier/core-matrix-js (строка ${line})`
      );
      return;
    }

    clause.namedBindings.elements.forEach((element) => {
      const imported = (element.propertyName ?? element.name).text;
      const ok =
        (imported === 'createMatrixJsCoreFromSession' ||
          imported === 'MatrixJsSession' ||
          imported === 'MatrixJsCoreOptions') &&
        fileRel === 'src/client/initMatrix.ts';
      const okAuth = imported === 'createAuthOperations' && authFactoryAllowlist.has(fileRel);
      if (!ok && !okAuth) {
        errors.push(
          `${fileRel}: запрещённый import ${imported} из @harrier/core-matrix-js (строка ${line})`
        );
      }
    });
  });
};

const expectedIndex = new Map([
  [
    './session',
    new Map([
      ['createMatrixJsCoreFromSession', 'value'],
      ['MatrixJsSession', 'type'],
      ['MatrixJsCoreOptions', 'type'],
    ]),
  ],
  ['./auth', new Map([['createAuthOperations', 'value']])],
]);

const checkAdapterIndex = () => {
  if (!fs.existsSync(adapterIndex)) {
    if (fs.existsSync(adapterDir)) {
      errors.push(`${rel(adapterIndex)}: отсутствует public index адаптера`);
    }
    return;
  }
  const { source } = parse(adapterIndex);
  const actual = new Map();
  source.statements.forEach((statement) => {
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.moduleSpecifier ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      errors.push(`${rel(adapterIndex)}: запрещённый export в public index`);
      return;
    }
    if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
      errors.push(`${rel(adapterIndex)}: запрещённый export * / namespace в public index`);
      return;
    }
    const from = statement.moduleSpecifier.text;
    const bySource = actual.get(from) ?? new Map();
    statement.exportClause.elements.forEach((element) => {
      if (element.propertyName) {
        errors.push(`${rel(adapterIndex)}: запрещённый alias export ${element.name.text}`);
        return;
      }
      const name = element.name.text;
      const kind = statement.isTypeOnly || element.isTypeOnly ? 'type' : 'value';
      bySource.set(name, kind);
    });
    actual.set(from, bySource);
  });

  expectedIndex.forEach((names, from) => {
    const actualNames = actual.get(from) ?? new Map();
    names.forEach((kind, name) => {
      if (!actualNames.has(name))
        errors.push(`${rel(adapterIndex)}: отсутствует обязательный export ${name}`);
      else if (actualNames.get(name) !== kind)
        errors.push(`${rel(adapterIndex)}: неверный kind для ${name}`);
    });
  });
  actual.forEach((names, from) => {
    const expectedNames = expectedIndex.get(from);
    if (!expectedNames) {
      names.forEach((_kind, name) =>
        errors.push(`${rel(adapterIndex)}: запрещённый export ${name} из ${from}`)
      );
      return;
    }
    names.forEach((_kind, name) => {
      if (!expectedNames.has(name)) errors.push(`${rel(adapterIndex)}: запрещённый export ${name}`);
    });
  });
};

walk(path.join(root, 'src'), (file) => {
  if (isTestFile(file)) return;
  const { source } = parse(file);
  checkImports(file, source);
  checkRawIdentifiers(file, source);
  checkCoreMatrixJsImportsInSrc(file, source);
});

walk(path.join(root, 'packages'), (file) => {
  if (isTestFile(file)) return;
  const { source } = parse(file);
  checkImports(file, source);
  if (!isAdapterFile(file)) checkRawIdentifiers(file, source);
  if (isAdapterFile(file) && rel(file) === 'packages/core-matrix-js/src/index.ts') {
    // index is checked separately for exact allowlist
  }
});

checkAdapterIndex();

// f3 scoped checks preserved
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
  const { source } = parse(file);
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
  const fileRel = rel(file);
  if (isTestFile(file)) return;
  if (!scopedFiles.has(fileRel)) return;
  const text = fs.readFileSync(file, 'utf8');

  forbiddenScopedImports.forEach((name) => {
    if (text.includes(name)) {
      errors.push(`${fileRel}: запрещённый raw/import ${name} в f3 scope`);
    }
  });

  forbiddenScopedIdentifiers.forEach((name) => {
    if (hasIdentifier(file, name)) {
      errors.push(`${fileRel}: запрещённый raw идентификатор ${name} в f3 scope`);
    }
  });

  forbiddenScopedCalls.forEach((call) => {
    if (text.includes(call)) {
      errors.push(`${fileRel}: запрещённый raw call ${call} в f3 scope`);
    }
  });

  if (noContextFiles.has(fileRel) && text.includes('core.timeline.event(')) {
    errors.push(`${fileRel}: core.timeline.event( запрещён в f3 inbox/search`);
  }
});

const deletedFiles = [
  'src/app/hooks/useMatrixEventRenderer.ts',
  'src/app/features/room/message/EncryptedContent.tsx',
];

deletedFiles.forEach((fileRel) => {
  if (fs.existsSync(path.join(root, fileRel))) {
    errors.push(`${fileRel}: файл должен быть удалён после f3`);
  }
});

walk(path.join(root, 'src'), (file) => {
  const fileRel = rel(file);
  if (isTestFile(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (
    /(?:from\s+['"][^'"]*useMatrixEventRenderer['"]|import\s+.*useMatrixEventRenderer)/.test(text)
  ) {
    errors.push(`${fileRel}: useMatrixEventRenderer должен иметь 0 consumers после f3`);
  }
  if (/(?:from\s+['"][^'"]*EncryptedContent['"]|\bEncryptedContent\b)/.test(text)) {
    errors.push(`${fileRel}: EncryptedContent должен иметь 0 consumers после f3`);
  }
});

if (errors.length > 0) {
  process.stderr.write(`Core boundary check failed:\n${errors.join('\n')}\n`);
  process.exit(1);
}

process.stdout.write('Core boundary check passed.\n');
