import { spawn } from 'node:child_process';
import type { FastifyBaseLogger } from 'fastify';
import sharp from 'sharp';
import type { Config } from '../../config.js';

/** Reads the text in a picture. */
export interface OcrEngine {
  /** The language packs actually in use, in priority order. */
  readonly languages: readonly string[];
  recognize(image: Buffer): Promise<string>;
}

/** Turns a recording into words. */
export interface Transcriber {
  transcribe(audio: Buffer, mime: string): Promise<string>;
}

/**
 * The engines this instance runs. Both are instance configuration: absent
 * means the feature does not exist here, and no media is sent anywhere.
 */
export interface MediaEngines {
  ocr: OcrEngine | null;
  transcriber: Transcriber | null;
}

export const NO_ENGINES: MediaEngines = { ocr: null, transcriber: null };

/** Bytes of stdout a run may produce before it is treated as runaway. */
const MAX_OUTPUT_BYTES = 1024 * 1024;

interface RunResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

/**
 * One child process with a deadline: killed outright when it overstays, and
 * its output capped, so a wedged or pathological run costs one job, never
 * the server.
 */
function run(
  bin: string,
  args: string[],
  opts: { input?: Buffer; timeoutMs: number; env?: NodeJS.ProcessEnv },
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env: opts.env ?? process.env, stdio: 'pipe' });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(() => reject(new Error(`${bin} timed out after ${opts.timeoutMs} ms`)));
    }, opts.timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) {
        child.kill('SIGKILL');
        finish(() => reject(new Error(`${bin} produced too much output`)));
        return;
      }
      out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (err.length < 64) err.push(chunk);
    });
    child.on('error', (e) => finish(() => reject(e)));
    child.on('close', (code) =>
      finish(() =>
        resolve({
          stdout: Buffer.concat(out).toString('utf8'),
          stderr: Buffer.concat(err).toString('utf8'),
          code,
        }),
      ),
    );
    // EPIPE when the child exits before reading everything is reported by
    // 'close' with its exit code; it must not crash the process.
    child.stdin.on('error', () => {});
    child.stdin.end(opts.input ?? Buffer.alloc(0));
  });
}

/**
 * Engine output → the stored shape: one line per line read, trimmed, with
 * the blank lines between blocks dropped (Keep inserts one paragraph per
 * line and none for the gaps), capped at `max` characters.
 */
export function normalizeEngineText(raw: string, max: number): string {
  const lines = raw
    .replace(/\f/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l !== '');
  let text = lines.join('\n');
  if (text.length > max) {
    text = text.slice(0, max);
    const cut = text.lastIndexOf('\n');
    if (cut > 0) text = text.slice(0, cut);
  }
  return text;
}

export interface TesseractOptions {
  bin: string;
  languages: string[];
  tessdataDir: string | undefined;
  timeoutMs: number;
}

function tesseractEnv(): NodeJS.ProcessEnv {
  // One thread per run: OCR is a background chore, and Tesseract's OpenMP
  // default takes every core the API also needs to answer requests.
  return { ...process.env, OMP_THREAD_LIMIT: '1' };
}

/** `tesseract --list-langs`, or null when the binary cannot run at all. */
export async function listTesseractLanguages(
  bin: string,
  tessdataDir: string | undefined,
): Promise<string[] | null> {
  try {
    const args = [...(tessdataDir ? ['--tessdata-dir', tessdataDir] : []), '--list-langs'];
    const res = await run(bin, args, { timeoutMs: 10_000, env: tesseractEnv() });
    if (res.code !== 0) return null;
    // The first line is the "List of available languages in …" header.
    return `${res.stdout}\n${res.stderr}`
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^[A-Za-z0-9_]+$/.test(l));
  } catch {
    return null;
  }
}

/**
 * The Tesseract CLI. The picture is decoded by sharp first and handed over as
 * a flattened PNG on stdin: every format the upload accepts (WebP, an
 * animated GIF's first frame) arrives in the one format every Tesseract build
 * reads, and nothing is written to disk.
 */
export function createTesseractOcr(opts: TesseractOptions): OcrEngine {
  return {
    languages: opts.languages,
    async recognize(image) {
      const png = await sharp(image, { animated: false, failOn: 'none' })
        .flatten({ background: '#ffffff' })
        .png()
        .toBuffer();
      const args = [
        ...(opts.tessdataDir ? ['--tessdata-dir', opts.tessdataDir] : []),
        'stdin',
        'stdout',
        '-l',
        opts.languages.join('+'),
      ];
      const res = await run(opts.bin, args, {
        input: png,
        timeoutMs: opts.timeoutMs,
        env: tesseractEnv(),
      });
      if (res.code !== 0) {
        throw new Error(`tesseract exited with ${res.code}: ${res.stderr.trim().slice(0, 300)}`);
      }
      return res.stdout;
    },
  };
}

/** What the recording is called in the upload: servers pick the decoder by extension. */
const AUDIO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/3gpp': '3gp',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/amr': 'amr',
};

export interface OpenAiTranscriberOptions {
  url: string;
  apiKey: string | undefined;
  model: string;
  language: string | undefined;
  timeoutMs: number;
  fetch?: typeof fetch;
}

/**
 * An OpenAI-compatible `POST …/audio/transcriptions`: multipart `file` +
 * `model`, `response_format=json`, answering `{ "text": … }`. whisper.cpp's
 * server speaks the same form on its inference path, as do
 * faster-whisper-server, LocalAI and the hosted APIs.
 */
export function createOpenAiTranscriber(opts: OpenAiTranscriberOptions): Transcriber {
  const doFetch = opts.fetch ?? fetch;
  return {
    async transcribe(audio, mime) {
      const form = new FormData();
      const ext = AUDIO_EXT[mime] ?? 'bin';
      form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `recording.${ext}`);
      form.append('model', opts.model);
      form.append('response_format', 'json');
      if (opts.language) form.append('language', opts.language);
      const res = await doFetch(opts.url, {
        method: 'POST',
        body: form,
        headers: opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {},
        signal: AbortSignal.timeout(opts.timeoutMs),
        redirect: 'error',
      });
      const body = await res.text();
      if (!res.ok) {
        throw new Error(`transcription endpoint answered ${res.status}: ${body.slice(0, 300)}`);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(body);
      } catch {
        throw new Error('transcription endpoint did not answer JSON');
      }
      const text = (parsed as { text?: unknown } | null)?.text;
      if (typeof text !== 'string') {
        throw new Error('transcription endpoint answered without a "text" field');
      }
      return text;
    },
  };
}

/**
 * Build the engines named in the configuration, checking what can be checked
 * at boot. A configured engine that cannot work (no binary, no language pack)
 * is logged as an error and left off — the notes stay reachable, and the
 * feature is simply not offered, rather than the server refusing to start
 * over an optional reader.
 */
export async function createMediaEngines(
  config: Config,
  log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>,
): Promise<MediaEngines> {
  let ocr: OcrEngine | null = null;
  if (config.OCR_ENGINE === 'tesseract') {
    const wanted = config.OCR_LANGUAGES.split('+');
    const installed = await listTesseractLanguages(
      config.OCR_TESSERACT_PATH,
      config.OCR_TESSDATA_DIR,
    );
    if (installed === null) {
      log.error(
        { bin: config.OCR_TESSERACT_PATH },
        'OCR_ENGINE=tesseract but the tesseract binary does not run; OCR is off',
      );
    } else {
      const languages = wanted.filter((l) => installed.includes(l));
      const missing = wanted.filter((l) => !installed.includes(l));
      if (missing.length > 0) {
        log.warn({ missing, installed }, 'OCR language packs not installed; reading without them');
      }
      if (languages.length === 0) {
        log.error({ wanted, installed }, 'no requested OCR language pack is installed; OCR is off');
      } else {
        ocr = createTesseractOcr({
          bin: config.OCR_TESSERACT_PATH,
          languages,
          tessdataDir: config.OCR_TESSDATA_DIR,
          timeoutMs: config.OCR_TIMEOUT_SECONDS * 1000,
        });
        log.info({ languages }, 'OCR on (tesseract)');
      }
    }
  }
  let transcriber: Transcriber | null = null;
  if (config.TRANSCRIBE_URL) {
    transcriber = createOpenAiTranscriber({
      url: config.TRANSCRIBE_URL,
      apiKey: config.TRANSCRIBE_API_KEY,
      model: config.TRANSCRIBE_MODEL,
      language: config.TRANSCRIBE_LANGUAGE,
      timeoutMs: config.TRANSCRIBE_TIMEOUT_SECONDS * 1000,
    });
    log.info({ host: new URL(config.TRANSCRIBE_URL).host }, 'audio transcription on');
  }
  return { ocr, transcriber };
}
