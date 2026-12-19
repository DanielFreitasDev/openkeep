---
name: OCR language order and speech-model size decide accuracy
description: Tesseract's first language pack is the primary model (eng first drops Portuguese diacritics); whisper.cpp base with auto-detect mishears synthetic pt-BR speech
type: project
category: gotcha
date: 2026-12-19
---
Order `OCR_LANGUAGES` with the language whose diacritics matter first, and test transcription with whisper `small` and an explicit language.

**Problem/Context:** on the Keep reference picture ("Café com pão de queijo / Açúcar, maçã e feijão"), Tesseract 5 with `eng+por+spa` read "pao", "Acucar, maca", "feijao"; `por+eng+spa` kept every accent with the tessdata_fast packs. Alpine's packs (the image's) with `por+eng+spa` still read "macá"; `por+eng` was exact there, but without `spa` "niño/señor/mañana" came out "nião/sefior/mafiana". For audio, whisper.cpp `ggml-base` with `-l auto` decided espeak-ng pt-BR speech was Thai; with `language=pt` it still garbled most words. `ggml-small` with `language=pt` returned the sentence nearly verbatim (one word off), from WAV and from WebM/Opus via `--convert`.

**Why it matters:** search folds accents, so it works either way, but "Grab image text" writes the OCR words into the note; and a transcription demo or test on the base model looks broken when the pipeline is fine.

**How to apply:** the default is `por+eng`, Spanish opt-in (DECISIONS #51); assertions that must hold on any pack set fold accents (`engines.test.ts`) or accept both spellings (`ocr.spec.ts`). For real transcription runs use `ggml-small` and `TRANSCRIBE_LANGUAGE`.

**Evidence:** measured 2026-12-19 with local tesseract 5.5.0 (tessdata_fast por/spa in a private `OCR_TESSDATA_DIR`), the production image's tesseract 5.5.5 (Alpine packs) and whisper.cpp built from source (commit c331e9c), on the fixtures in `apps/server/test/fixtures/media/`.
