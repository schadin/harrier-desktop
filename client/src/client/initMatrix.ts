import type { HarrierCore } from '@harrier/core';
import { createMatrixJsCoreFromSession, type MatrixJsSession } from '@harrier/core-matrix-js';

import { clearNavToActivePathStore } from '../app/state/navToActivePath';
import { pushSessionToSW } from '../sw-session';

export const initClient = async (session: MatrixJsSession): Promise<HarrierCore> =>
  createMatrixJsCoreFromSession(session);

export const clearCacheAndReload = async (core: HarrierCore) => {
  const userId = core.auth.session.getSnapshot().value?.userId;
  await core.auth.clearCache();
  if (userId) clearNavToActivePathStore(userId);
  window.location.reload();
};

export const logoutClient = async (core: HarrierCore) => {
  pushSessionToSW();
  await core.auth.logout();
  window.localStorage.clear();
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

  window.localStorage.clear();
  window.location.reload();
};
