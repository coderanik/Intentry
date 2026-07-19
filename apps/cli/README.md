# Intentry CLI

Standalone alternative to the GitHub App for repositories that are not on
GitHub, or for fast local / pre-commit feedback.

The CLI talks to the Intentry API for registration, extraction, and reporting.
**Verification runs locally and synchronously** (no BullMQ queue) against the
current working tree so pre-commit hooks stay snappy.

## Install

From the monorepo (development):

```sh
pnpm install
pnpm --filter @intentry/cli build
pnpm --filter @intentry/cli exec intentry --help
# or link globally:
pnpm --filter @intentry/cli link --global
intentry --help
```

From npm (when published):

```sh
npm install -g @intentry/cli
# or
pnpm add -g @intentry/cli
```

Requires Node.js 20+.

## Quickstart

1. Start Postgres + Redis and the API (see the monorepo root README).
2. In your target repository:

```sh
# Point at your API (default http://localhost:3001)
export INTENTRY_API_URL=http://localhost:3001

intentry init
# writes .intentry/config.json with apiUrl, repositoryId, owner/name, language

intentry extract                 # extract claims from HEAD
intentry extract --commit abc123

intentry verify                  # verify all active claims locally
intentry verify --claim <id>     # verify one claim
intentry verify --commit HEAD~1

intentry report > claims.md      # markdown summary for CI
```

### Config (`.intentry/config.json`)

```json
{
  "apiUrl": "http://localhost:3001",
  "repositoryId": "clxxxxxxxx",
  "owner": "acme",
  "name": "payments",
  "defaultTargetLanguage": "typescript"
}
```

`init` detects `owner`/`name` from `origin` when possible; override with
`--owner` / `--name`. Use `--language python` for Hypothesis targets.

### Environment

| Variable                               | Used by             | Purpose                                 |
| -------------------------------------- | ------------------- | --------------------------------------- |
| `INTENTRY_API_URL`                     | `init` default      | API base URL                            |
| `DATABASE_URL`                         | `verify`            | Prisma persistence (same DB as the API) |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | `verify` (failures) | Adversarial explanations                |
| `VERIFY_TEST_TIMEOUT_MS`               | `verify`            | Per-test subprocess timeout             |

Extraction runs on the API process, so LLM keys for `extract` live with the API
(`.env` / `LLM_*`).

### Pre-commit example

```sh
#!/usr/bin/env bash
set -euo pipefail
intentry extract --commit HEAD
intentry verify --commit HEAD
```

### CI report

```sh
intentry report >> $GITHUB_STEP_SUMMARY
# or any non-GitHub CI that accepts markdown
```

## Commands

| Command                                              | Description                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------- |
| `intentry init`                                      | Register repo via `POST /cli/repos`, write config           |
| `intentry extract [--commit]`                        | Diff the commit, `POST /cli/repos/:id/extract`, print table |
| `intentry verify [--all \| --claim <id>] [--commit]` | Local sync verify via `@intentry/core`                      |
| `intentry report`                                    | `GET /cli/repos/:id/report` → markdown on stdout            |
| `intentry status`                                    | Sanity check                                                |

CLI-registered repositories use a reserved GitHub installation id of `0` so
they do not collide with GitHub App installs.
