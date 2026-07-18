# Model & environment configuration

Intentry routes LLM work through a provider-agnostic config loaded at process
startup (`loadModelConfig()` in `@intentry/core`). Illegal verifier self-maps
fail immediately so a misconfigured deploy never silently rubber-stamps claims.

## Why extraction and verification stay on different providers

Claim extraction (and the optional falsifiability probe) ask a model to invent
behavioral claims about a diff. Verification later asks a model to explain why
a property test failed. If the **same** provider authors and then explains
failures, shared blind spots (tokenizer quirks, preference for certain APIs,
systematic under-specification) can hide bugs: the verifier “agrees” with the
author for the wrong reasons.

By default Intentry therefore:

| Authoring provider   | Verifies with |
|----------------------|---------------|
| `anthropic`          | `openai`      |
| `openai`             | `anthropic`   |
| `openai-compatible`  | `anthropic`   |

`verifierModelMap` **must never** map a provider to itself. Startup validation
throws `ModelConfigError` if it does.

You can still point extraction and falsifiability at different models (or even
different providers) when you want an extra adversarial filter before persist.

---

## Core model config

These feed `ModelConfig`:

| Field | Meaning |
|-------|---------|
| `extractionModel` | Diff → claim drafts |
| `falsifiabilityCheckModel` | Adversarial “can this claim be falsified?” probe |
| `verifierModelMap` | Per **authoring** provider → verifier endpoint (never self) |

### Extraction

| Env | Default | Notes |
|-----|---------|--------|
| `EXTRACTION_PROVIDER` | `anthropic` | `anthropic` \| `openai` \| `openai-compatible` |
| `EXTRACTION_MODEL` | provider default | e.g. `claude-sonnet-4-5`, `gpt-4o`, local id |
| `LLM_PROVIDER` | — | Legacy alias for `EXTRACTION_PROVIDER` |
| `LLM_MODEL` | — | Legacy alias for `EXTRACTION_MODEL` |

Provider defaults: Anthropic `claude-sonnet-4-5`, OpenAI `gpt-4o`,
openai-compatible `local-model`.

### Falsifiability check

| Env | Default | Notes |
|-----|---------|--------|
| `FALSIFIABILITY_PROVIDER` | same as extraction | May differ for a second-opinion probe |
| `FALSIFIABILITY_MODEL` | same as extraction model | |

### Verifier map

| Env | Default | Notes |
|-----|---------|--------|
| `VERIFIER_MODEL_MAP` | see table above | `from=to` or `from=to:model` pairs, comma-separated |
| `VERIFIER_PROVIDER_MAP` | — | Legacy alias (provider-only pairs) |
| `VERIFIER_FALLBACK_PROVIDER` | `anthropic` | When `authoringModel` cannot be classified |
| `VERIFIER_MODEL_ANTHROPIC` | `claude-sonnet-4-5` | Model when the map targets Anthropic |
| `VERIFIER_MODEL_OPENAI` | `gpt-4o` | Model when the map targets OpenAI |
| `VERIFIER_MODEL_OPENAI_COMPATIBLE` | `local-model` | Model when the map targets openai-compatible |

Examples:

```bash
# Default cross-provider routing (explicit)
VERIFIER_MODEL_MAP=anthropic=openai,openai=anthropic,openai-compatible=anthropic

# Override verifier model ids
VERIFIER_MODEL_MAP=anthropic=openai:gpt-4o,openai=anthropic:claude-sonnet-4-5

# INVALID — rejected at startup
VERIFIER_MODEL_MAP=openai=openai
```

### Credentials & OpenAI-compatible endpoints

| Env | Used by |
|-----|---------|
| `ANTHROPIC_API_KEY` | Anthropic |
| `OPENAI_API_KEY` | OpenAI (and fallback for compatible) |
| `OPENAI_COMPATIBLE_BASE_URL` | Required for `openai-compatible` (e.g. `http://127.0.0.1:11434/v1`) |
| `OPENAI_COMPATIBLE_API_KEY` | Optional; defaults to `OPENAI_API_KEY` or a placeholder |

Local / other OpenAI-compatible servers (Ollama, vLLM, LiteLLM, etc.):

```bash
EXTRACTION_PROVIDER=openai-compatible
EXTRACTION_MODEL=llama3.2
OPENAI_COMPATIBLE_BASE_URL=http://127.0.0.1:11434/v1
VERIFIER_MODEL_MAP=openai-compatible=anthropic
ANTHROPIC_API_KEY=...
```

---

## Claim extraction & lifecycle

| Env | Default | Notes |
|-----|---------|--------|
| `CLAIM_FALSIFIABILITY_THRESHOLD` | `0.5` | Drop drafts below this score |
| `EMBEDDING_PROVIDER` | `openai` | `openai` or `local` |
| `EMBEDDING_MODEL` | `text-embedding-3-small` | OpenAI embedding model |
| `CLAIM_DEDUP_SIMILARITY_THRESHOLD` | `0.72` | Cosine similarity for supersede |
| `CLAIM_STALE_COMMIT_THRESHOLD` | `50` | Untouched relatedFiles → `stale` |

---

## Verification runtime

| Env | Default | Notes |
|-----|---------|--------|
| `REPOS_ROOT` | `~/.intentry/repos` | Checkouts at `$REPOS_ROOT/<owner>/<name>` |
| `VERIFY_TEST_TIMEOUT_MS` | `60000` | Property-test subprocess timeout |
| `API_PORT` | `3001` | Fastify API |
| `REDIS_URL` | — | BullMQ verification worker |
| `DATABASE_URL` / `DIRECT_URL` | — | Postgres (Prisma) |

---

## GitHub App

| Env | Notes |
|-----|--------|
| `APP_ID` | GitHub App id |
| `PRIVATE_KEY` | PEM; use `\n` in single-line env files |
| `WEBHOOK_SECRET` | HMAC verification |
| `VERIFY_WAIT_TIMEOUT_MS` | Wait for worker before PR check/comment |
| `GITHUB_APP_PORT` | HTTP listen port |

---

## Dashboard

| Env | Notes |
|-----|--------|
| `AUTH_SECRET` | Session cookie signing |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | GitHub OAuth (User authorization) |
| `AUTH_URL` | Public dashboard URL |
| `API_URL` | Fastify base URL for server components |
| `GITHUB_APP_INSTALL_URL` | Empty-state install CTA |

---

## Programmatic API

```ts
import {
  loadModelConfig,
  createExtractionClient,
  createFalsifiabilityClient,
  createVerifierClientFromConfig,
} from "@intentry/core";

const config = loadModelConfig(); // throws ModelConfigError on self-maps
const extract = createExtractionClient(config);
const falsify = createFalsifiabilityClient(config);
const verify = createVerifierClientFromConfig(claim.authoringModel, config);
```
