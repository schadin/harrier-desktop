import type { JsonObject, JsonValue } from '@harrier/core';

export const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

export const toPlainJson = (
  value: unknown,
  seen = new WeakSet<object>()
): JsonValue | undefined => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'object' || value === null || seen.has(value)) return undefined;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => toPlainJson(item, seen) ?? null);
    }
    if (!isPlainRecord(value)) return undefined;
    const result: JsonObject = {};
    Object.entries(value).forEach(([key, item]) => {
      const plain = toPlainJson(item, seen);
      if (plain === undefined) return;
      Object.defineProperty(result, key, {
        value: plain,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    });
    return result;
  } finally {
    seen.delete(value);
  }
};

export const toPlainJsonObject = (value: unknown): JsonObject => {
  const plain = toPlainJson(value);
  return typeof plain === 'object' && plain !== null && !Array.isArray(plain) ? plain : {};
};

export const stringOrUndefined = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

export const numberOrUndefined = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
