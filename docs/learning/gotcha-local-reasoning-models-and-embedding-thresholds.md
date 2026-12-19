---
name: Local AI models — reasoning tokens, slow first calls, model-specific thresholds
description: qwen3:4b on Ollama always reasons before answering and ignores the token cap; similarity floors differ per embedding model and must be measured
type: project
category: gotcha
date: 2026-12-19
---
Give chat calls a generous ceiling and timeout, and tune `AI_SEMANTIC_MIN_SCORE` / `AI_LABEL_MIN_SCORE` per embedding model.

**Problem/Context:** through Ollama 0.40's `/v1/chat/completions`, `qwen3:4b` puts its reasoning in a separate `reasoning` field and the answer in `content`; it reasons even with `think: false`, `/no_think` or `reasoning_effort`, and a low `max_tokens`/`reasoning_effort: low` can leave `content` empty. Ollama ignores `max_completion_tokens` (560 tokens generated with a cap of 50). The first call on a cold model took 93 s; warm calls 4–37 s.

**Why it matters:** an empty `content` is a "no text" failure, and a 60 s default timeout fails local setups. OpenAI rejects `max_tokens` on its newer models, so the server sends `max_completion_tokens: 4096` and strips any inline `<think>` block.

**Thresholds measured with `embeddinggemma` (with its `task: search result | query: ` / `title: none | text: ` prefixes):** query→note, related 0.29–0.43, unrelated ≤ 0.20 → default floor 0.25; note→note, related 0.47–0.53, unrelated 0.29–0.37 → label floor 0.45. Other models sit elsewhere (nomic-embed-text scores unrelated text much higher).

**How to apply:** when changing the default models or adding one to the docs, re-measure with a handful of related/unrelated pairs before changing a floor.

**Evidence:** probes against the local Ollama on 2026-12-19; the real-provider run in the AI work package report.
