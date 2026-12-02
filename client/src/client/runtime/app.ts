import { createRuntime } from './index';

/**
 * Runtime of the running build.
 *
 * The module creates it once, so auth operations and the session store always
 * belong to one engine. A reload rebuilds the runtime from the saved session.
 */
export const runtime = createRuntime();
