import { describe, expect, it } from 'vitest';
import { CoreEngineConfigError, parseCoreEngine, resolveCoreEngine } from './engine';

const captureError = (run: () => unknown): CoreEngineConfigError => {
  try {
    run();
  } catch (error) {
    if (error instanceof CoreEngineConfigError) return error;
    throw error;
  }
  throw new Error('Expected a core engine configuration error');
};

describe('parseCoreEngine', () => {
  it('defaults to js when the flag is missing', () => {
    expect(parseCoreEngine(undefined)).toBe('js');
  });

  it('defaults to js on an empty value', () => {
    expect(parseCoreEngine('')).toBe('js');
  });

  it('accepts the js engine', () => {
    expect(parseCoreEngine('js')).toBe('js');
  });

  it('accepts the rust engine', () => {
    expect(parseCoreEngine('rust')).toBe('rust');
  });

  it.each(['foo', 'Rust', '1'])('rejects the unknown value %s', (value) => {
    const error = captureError(() => parseCoreEngine(value));

    expect(error).toBeInstanceOf(CoreEngineConfigError);
    expect(error.name).toBe('CoreEngineConfigError');
    expect(error.code).toBe('unknown-engine');
    expect(error.message).toContain(value);
  });
});

describe('resolveCoreEngine', () => {
  it('allows rust in a dev build', () => {
    expect(resolveCoreEngine('rust', false)).toBe('rust');
  });

  it('returns the JS engine in a production build without the flag', () => {
    expect(resolveCoreEngine(undefined, true)).toBe('js');
  });

  it('rejects rust in a production build', () => {
    const error = captureError(() => resolveCoreEngine('rust', true));

    expect(error).toBeInstanceOf(CoreEngineConfigError);
    expect(error.code).toBe('rust-in-production');
    expect(error.message).toMatch(/production/i);
  });

  it('rejects an unknown value in a dev build', () => {
    expect(() => resolveCoreEngine('wasm', false)).toThrow(CoreEngineConfigError);
  });
});
