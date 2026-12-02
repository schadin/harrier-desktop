import type { HarrierCore } from '@harrier/core';

import { clearNavToActivePathStore } from '../app/state/navToActivePath';
import { pushSessionToSW } from '../sw-session';
import { runtime } from './runtime/app';
import type { CoreSession } from './runtime/sessionStore';

/**
 * Restores the saved session through the runtime of the active engine.
 *
 * The JS adapter builds the client itself: `createMatrixJsCoreFromSession(session)`
 * owns crypto callbacks and persisted key loading, so this module never touches
 * them directly.
 */
export const initClient = (session: CoreSession): Promise<HarrierCore> =>
  runtime.initClient(session);

export const clearCacheAndReload = async (core: HarrierCore) => {
  const userId = core.auth.session.getSnapshot().value?.userId;
  await core.auth.clearCache();
  if (userId) clearNavToActivePathStore(userId);
  window.location.reload();
};

export const logoutClient = async (core: HarrierCore) => {
  pushSessionToSW();
  await core.auth.logout();
  runtime.sessionStore.clear();
  window.location.reload();
};

export const clearLoginData = async () => {
  const dbs = await window.indexedDB.databases();

  dbs.forEach((idbInfo) => {
    const { name } = idbInfo;
    if (name) {
      window.indexedDB.deleteDatabase(name);
    }
  });

  runtime.sessionStore.clear();
  window.location.reload();
};
