import { FAKE_CLIENT_ID, FAKE_CLIENT_SECRET } from '../../apps/server/test/fake-google.js';

/**
 * The e2e instance has a Google client — a fake one. The API is booted with
 * these variables, and google.spec.ts starts the fake Google they point at
 * (apps/server/test/fake-google.ts) on FAKE_GOOGLE_PORT. Test-only values.
 * Running the API on its own (a reused local server)? Start it with these
 * variables set, and never point it at a real Google client while the suite
 * runs: the spec drives the consent screen of the fake.
 *
 * The port follows the API's, so a second checkout's run does not collide.
 */
export const FAKE_GOOGLE_PORT = Number(
  process.env.OPENKEEP_FAKE_GOOGLE_PORT ?? Number(process.env.OPENKEEP_API_PORT ?? '3000') + 1100,
);

export const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: FAKE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: FAKE_CLIENT_SECRET,
  GOOGLE_TEST_ORIGIN: `http://127.0.0.1:${FAKE_GOOGLE_PORT}`,
};
