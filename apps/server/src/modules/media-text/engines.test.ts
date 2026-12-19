import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testConfig } from '../../../test/helpers.js';
import {
  createMediaEngines,
  createOpenAiTranscriber,
  createTesseractOcr,
  listTesseractLanguages,
  normalizeEngineText,
} from './engines.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/media/${name}`, import.meta.url));

/** Accents folded, for assertions that must hold with or without the Portuguese pack. */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const silentLog = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('normalizeEngineText', () => {
  it('keeps one line per line read, trimmed, without blank lines or form feeds', () => {
    expect(normalizeEngineText('  OKP  teste\n\n\nCafé com pão \r\n\f', 100)).toBe(
      'OKP teste\nCafé com pão',
    );
  });

  it('is empty for an engine that found nothing', () => {
    expect(normalizeEngineText('\f\n  \n', 100)).toBe('');
  });

  it('caps the text on a line boundary', () => {
    expect(normalizeEngineText('aaaa\nbbbb\ncccc', 11)).toBe('aaaa\nbbbb');
    // A single overlong line is cut at the cap itself.
    expect(normalizeEngineText('abcdefghij', 4)).toBe('abcd');
  });
});

/**
 * The real Tesseract CLI — a prerequisite of the test suite like Docker is
 * (CI installs it; see docs/DEPLOYMENT.md). Assertions fold accents so they
 * hold with the English pack alone; the Portuguese pack is what keeps them.
 */
describe('tesseract engine', () => {
  it('lists the installed language packs', async () => {
    const langs = await listTesseractLanguages('tesseract', undefined);
    expect(langs).toContain('eng');
  });

  it('drops a pack that is not installed, and reads with the rest', async () => {
    const log = silentLog();
    const engines = await createMediaEngines(
      testConfig({ OCR_ENGINE: 'tesseract', OCR_LANGUAGES: 'zzz+eng' }),
      log,
    );
    expect(engines.ocr?.languages).toEqual(['eng']);
    expect(log.warn).toHaveBeenCalledOnce();
    expect(engines.transcriber).toBeNull();
  });

  it('stays off, with an error, when the binary does not run or no pack is there', async () => {
    const noBinary = silentLog();
    const a = await createMediaEngines(
      testConfig({ OCR_ENGINE: 'tesseract', OCR_TESSERACT_PATH: '/nonexistent/tesseract' }),
      noBinary,
    );
    expect(a.ocr).toBeNull();
    expect(noBinary.error).toHaveBeenCalledOnce();

    const noPack = silentLog();
    const b = await createMediaEngines(
      testConfig({ OCR_ENGINE: 'tesseract', OCR_LANGUAGES: 'zzz' }),
      noPack,
    );
    expect(b.ocr).toBeNull();
    expect(noPack.error).toHaveBeenCalledOnce();
  });

  it('is off unless configured', async () => {
    const engines = await createMediaEngines(testConfig(), silentLog());
    expect(engines).toEqual({ ocr: null, transcriber: null });
  });

  it('reads multiline text out of a picture, and nothing out of a blank one', async () => {
    const engines = await createMediaEngines(testConfig({ OCR_ENGINE: 'tesseract' }), silentLog());
    const ocr = engines.ocr!;
    const read = async (name: string) =>
      normalizeEngineText(await ocr.recognize(fixture(name)), 20_000);

    expect(await read('ocr-search.png')).toBe('Xilofone azulado\nQuiabo 2026');
    expect(fold(await read('ocr-pt.png'))).toBe(
      'OKP teste OCR\nCafe com pao de queijo\nAcucar, maca e feijao\nTotal: R$ 42,50',
    );
    expect(await read('no-text.png')).toBe('');
  }, 30_000);

  it('gives up on a run that overstays its deadline', async () => {
    // A stand-in binary that never answers, the way a wedged engine would not.
    const dir = mkdtempSync(path.join(os.tmpdir(), 'okp-ocr-'));
    const bin = path.join(dir, 'wedged-tesseract');
    writeFileSync(bin, '#!/bin/sh\nsleep 10\n', { mode: 0o755 });
    const ocr = createTesseractOcr({
      bin,
      languages: ['eng'],
      tessdataDir: undefined,
      timeoutMs: 300,
    });
    await expect(ocr.recognize(fixture('no-text.png'))).rejects.toThrow(/timed out/);
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports a failing run with its exit code', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'okp-ocr-'));
    const bin = path.join(dir, 'broken-tesseract');
    writeFileSync(bin, '#!/bin/sh\necho "Error opening data file" >&2\nexit 1\n', { mode: 0o755 });
    const ocr = createTesseractOcr({
      bin,
      languages: ['eng'],
      tessdataDir: undefined,
      timeoutMs: 5_000,
    });
    await expect(ocr.recognize(fixture('no-text.png'))).rejects.toThrow(
      /exited with 1: Error opening/,
    );
    rmSync(dir, { recursive: true, force: true });
  });
});

/** A minimal OpenAI-compatible endpoint, to see exactly what is sent and how answers are read. */
describe('OpenAI-compatible transcriber', () => {
  let url: string;
  let last: { headers: IncomingMessage['headers']; body: string } | null = null;
  let answer: { status: number; body: string; delayMs?: number } = { status: 200, body: '{}' };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      last = { headers: req.headers, body: Buffer.concat(chunks).toString('latin1') };
      setTimeout(() => {
        res.writeHead(answer.status, { 'content-type': 'application/json' });
        res.end(answer.body);
      }, answer.delayMs ?? 0);
    });
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/audio/transcriptions`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const transcriber = (over: Partial<Parameters<typeof createOpenAiTranscriber>[0]> = {}) =>
    createOpenAiTranscriber({
      url,
      apiKey: undefined,
      model: 'whisper-1',
      language: undefined,
      timeoutMs: 2_000,
      ...over,
    });

  it('posts the recording as multipart with the model and json format, and reads `text`', async () => {
    answer = { status: 200, body: JSON.stringify({ text: ' Comprar abacaxi amanhã. ' }) };
    const text = await transcriber({ apiKey: 'sk-local', language: 'pt' }).transcribe(
      Buffer.from('OggS fake audio'),
      'audio/ogg',
    );
    expect(text).toBe(' Comprar abacaxi amanhã. ');
    expect(last?.headers.authorization).toBe('Bearer sk-local');
    expect(last?.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(last?.body).toContain('name="file"; filename="recording.ogg"');
    expect(last?.body).toContain('OggS fake audio');
    expect(last?.body).toMatch(/name="model"\r\n\r\nwhisper-1/);
    expect(last?.body).toMatch(/name="response_format"\r\n\r\njson/);
    expect(last?.body).toMatch(/name="language"\r\n\r\npt/);
  });

  it('sends no credentials and no language when none are configured', async () => {
    answer = { status: 200, body: JSON.stringify({ text: 'ok' }) };
    await transcriber().transcribe(Buffer.from('x'), 'audio/webm');
    expect(last?.headers.authorization).toBeUndefined();
    expect(last?.body).not.toContain('name="language"');
    expect(last?.body).toContain('filename="recording.webm"');
  });

  it('fails on an error status, a non-JSON answer, a missing text and a slow server', async () => {
    answer = { status: 500, body: '{"error":"model not loaded"}' };
    await expect(transcriber().transcribe(Buffer.from('x'), 'audio/wav')).rejects.toThrow(/500/);
    answer = { status: 200, body: 'plain words' };
    await expect(transcriber().transcribe(Buffer.from('x'), 'audio/wav')).rejects.toThrow(/JSON/);
    answer = { status: 200, body: '{"segments":[]}' };
    await expect(transcriber().transcribe(Buffer.from('x'), 'audio/wav')).rejects.toThrow(/text/);
    answer = { status: 200, body: '{"text":"late"}', delayMs: 1_000 };
    await expect(
      transcriber({ timeoutMs: 100 }).transcribe(Buffer.from('x'), 'audio/wav'),
    ).rejects.toThrow();
  });

  it('is built from TRANSCRIBE_URL', async () => {
    const engines = await createMediaEngines(testConfig({ TRANSCRIBE_URL: url }), silentLog());
    expect(engines.transcriber).not.toBeNull();
    expect(engines.ocr).toBeNull();
  });
});
