import { describe, expect, it } from 'vitest';
import { createCoreSessionStore, type CoreSession, type CoreStorage } from './sessionStore';

type FakeStorage = CoreStorage & { keys(): string[]; snapshot(): Map<string, string> };

const createStorage = (initial: Record<string, string> = {}): FakeStorage => {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    keys: () => [...map.keys()].sort(),
    snapshot: () => new Map(map),
  };
};

const session: CoreSession = {
  baseUrl: 'https://matrix.example.org',
  accessToken: 'syt_access_token',
  userId: '@alice:example.org',
  deviceId: 'HARRIERDEVICE',
};

const JS_KEYS = ['cinny_access_token', 'cinny_device_id', 'cinny_hs_base_url', 'cinny_user_id'];

const RUST_KEYS = [
  'harrier_rust_access_token',
  'harrier_rust_device_id',
  'harrier_rust_hs_base_url',
  'harrier_rust_user_id',
];

describe('createCoreSessionStore', () => {
  it('uses the cinny_* keys of the JS engine', () => {
    const storage = createStorage();
    const store = createCoreSessionStore('js', storage);

    store.save(session);

    expect(store.engine).toBe('js');
    expect(storage.keys()).toEqual(JS_KEYS);
    expect(storage.getItem('cinny_hs_base_url')).toBe(session.baseUrl);
    expect(storage.getItem('cinny_user_id')).toBe(session.userId);
    expect(storage.getItem('cinny_device_id')).toBe(session.deviceId);
    expect(storage.getItem('cinny_access_token')).toBe(session.accessToken);
    expect(store.read()).toEqual(session);
  });

  it('uses the harrier_rust_* keys of the Rust engine', () => {
    const storage = createStorage();
    const store = createCoreSessionStore('rust', storage);

    store.save(session);

    expect(store.engine).toBe('rust');
    expect(storage.keys()).toEqual(RUST_KEYS);
    expect(storage.getItem('harrier_rust_hs_base_url')).toBe(session.baseUrl);
    expect(storage.getItem('harrier_rust_access_token')).toBe(session.accessToken);
    expect(store.read()).toEqual(session);
  });

  it('exposes the keys of the active engine', () => {
    expect(createCoreSessionStore('js', createStorage()).keys).toEqual({
      baseUrl: 'cinny_hs_base_url',
      accessToken: 'cinny_access_token',
      userId: 'cinny_user_id',
      deviceId: 'cinny_device_id',
    });
    expect(createCoreSessionStore('rust', createStorage()).keys).toEqual({
      baseUrl: 'harrier_rust_hs_base_url',
      accessToken: 'harrier_rust_access_token',
      userId: 'harrier_rust_user_id',
      deviceId: 'harrier_rust_device_id',
    });
  });

  it('keeps the JS and Rust sessions apart', () => {
    const storage = createStorage();
    createCoreSessionStore('js', storage).save(session);

    const rustStore = createCoreSessionStore('rust', storage);
    expect(rustStore.read()).toBeUndefined();

    rustStore.save({ ...session, userId: '@bob:example.org' });

    expect(createCoreSessionStore('js', storage).read()).toEqual(session);
    expect(rustStore.read()?.userId).toBe('@bob:example.org');
    expect(storage.keys()).toEqual([...JS_KEYS, ...RUST_KEYS].sort());
  });

  it('returns undefined while a field is missing', () => {
    const storage = createStorage({
      cinny_hs_base_url: session.baseUrl,
      cinny_user_id: session.userId,
      cinny_device_id: session.deviceId,
    });

    expect(createCoreSessionStore('js', storage).read()).toBeUndefined();
  });

  it('clears only the keys of the active engine', () => {
    const storage = createStorage();
    createCoreSessionStore('js', storage).save(session);
    const rustStore = createCoreSessionStore('rust', storage);
    rustStore.save({ ...session, userId: '@bob:example.org' });

    rustStore.clear();

    expect(rustStore.read()).toBeUndefined();
    expect(storage.keys()).toEqual(JS_KEYS);
    expect(createCoreSessionStore('js', storage).read()).toEqual(session);
  });

  it('starts the Rust engine on a clean slate when only a JS session exists', () => {
    const storage = createStorage();
    createCoreSessionStore('js', storage).save(session);

    const rustStore = createCoreSessionStore('rust', storage);

    expect(rustStore.read()).toBeUndefined();
    expect(storage.keys()).toEqual(JS_KEYS);
    expect(createCoreSessionStore('js', storage).read()).toEqual(session);
  });
});
