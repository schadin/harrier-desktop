/**
 * Build-time engine of the Harrier core.
 *
 * `VITE_HARRIER_CORE_ENGINE` accepts `js` or `rust`. A missing value means the
 * JS engine, so every existing release keeps its current behaviour.
 */
export type CoreEngine = 'js' | 'rust';

/** Reason why the build configuration cannot be used. */
export type CoreEngineConfigCode = 'unknown-engine' | 'rust-in-production';

/**
 * Configuration error raised before any adapter is created.
 *
 * `unknown-engine` marks a value outside `js` and `rust`. `rust-in-production`
 * blocks shipping the read-only engine before phase 5.
 */
export class CoreEngineConfigError extends Error {
  readonly code: CoreEngineConfigCode;

  constructor(code: CoreEngineConfigCode, message: string) {
    super(message);
    this.name = 'CoreEngineConfigError';
    this.code = code;
  }
}

/**
 * Reads `VITE_HARRIER_CORE_ENGINE`.
 *
 * Missing and empty values fall back to `js`. Any other value except `js` and
 * `rust` is a configuration error.
 */
export function parseCoreEngine(value: string | undefined): CoreEngine {
  if (value === undefined || value === '') return 'js';
  if (value === 'js' || value === 'rust') return value;
  throw new CoreEngineConfigError(
    'unknown-engine',
    `Unknown core engine "${value}": expected "js" or "rust".`
  );
}

/**
 * Rejects the pair of a production build and the `rust` engine.
 *
 * Dev builds may use `rust`. The check runs before any adapter is created.
 */
export function assertCoreEngineBuild(engine: CoreEngine, prod: boolean): CoreEngine {
  if (prod && engine === 'rust') {
    throw new CoreEngineConfigError(
      'rust-in-production',
      'The rust core engine is not allowed in a production build: phase 1 ships the read-only engine in development builds only.'
    );
  }
  return engine;
}

/**
 * Parses the build flag and checks the build mode.
 *
 * Defaults come from `import.meta.env`, so Vite replaces them at build time.
 */
export function resolveCoreEngine(
  value: string | undefined = import.meta.env.VITE_HARRIER_CORE_ENGINE,
  prod: boolean = import.meta.env.PROD
): CoreEngine {
  return assertCoreEngineBuild(parseCoreEngine(value), prod);
}
