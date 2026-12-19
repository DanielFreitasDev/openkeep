/**
 * Instance configuration for the media engines, shared by the config that
 * boots the API and the specs that rely on it. OCR is the real Tesseract CLI
 * (a prerequisite of the e2e run, like Chromium); transcription goes to the
 * stub in `transcribe-stub.ts`, an OpenAI-compatible endpoint answering canned
 * words, since a speech model has no place in CI. Running the API on its own
 * (a reused local server)? Start the stub and the API with these variables.
 */
const apiPort = Number(process.env.OPENKEEP_API_PORT ?? '3000');

/** Next to the API's port, so a second worktree's stub stays out of the first one's way. */
export const TRANSCRIBE_STUB_PORT = Number(
  process.env.OPENKEEP_TRANSCRIBE_STUB_PORT ?? String(apiPort + 9),
);
export const TRANSCRIBE_STUB_URL = `http://127.0.0.1:${TRANSCRIBE_STUB_PORT}`;

/** What the stub "hears" in every recording. */
export const STUB_TRANSCRIPT = 'Comprar pitanga madura amanhã';

export const MEDIA_ENV = {
  OCR_ENGINE: 'tesseract',
  TRANSCRIBE_URL: `${TRANSCRIBE_STUB_URL}/v1/audio/transcriptions`,
};
