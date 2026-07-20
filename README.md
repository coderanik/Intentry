# intentry

A pnpm and Turborepo monorepo for the Intentry CLI, API, dashboard, GitHub App, and shared packages.

## Setup

```sh
pnpm install
cp .env.example .env
pnpm services:up
pnpm --filter @intentry/db db:migrate
pnpm --filter @intentry/db db:seed
pnpm build
```

For Supabase, copy `.env.supabase.example` to `.env` and replace the project
reference, region, and password. `DATABASE_URL` uses Supavisor's transaction
pooler for application traffic; `DIRECT_URL` connects directly for Prisma
migrations. The migration enables RLS without public policies because these
tables are server-managed.

Run all development processes with `pnpm dev`, or target one app with `pnpm --filter @intentry/api dev` (replace the package name as needed).

The API health endpoint is `http://localhost:3001/health`. The dashboard runs at `http://localhost:3000`.

## Dashboard

Next.js App Router UI with GitHub OAuth (Auth.js). Server components fetch
from the API (`API_URL`) using the user's GitHub access token; the API calls
`GET /user/installations` and only returns repositories whose
`githubInstallationId` the user can access for this App (`APP_ID`).

| Route                          | Contents                                                   |
| ------------------------------ | ---------------------------------------------------------- |
| `/repos`                       | Connected repos, claim counts by status, last verification |
| `/repos/[id]`                  | Claims table with trend sparkline + status filter          |
| `/repos/[id]/claims/[claimId]` | Statement, compiled test, authoring diff, run history      |

```sh
pnpm --filter @intentry/api dev
pnpm --filter @intentry/dashboard dev
# open http://localhost:3000 — empty state prompts installing the GitHub App
```

Set `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, and optionally
`GITHUB_APP_INSTALL_URL` in `.env` (see `.env.example`).

## GitHub App

The Probot app (`apps/github-app`) listens for installation, push, and pull
request webhooks. Credentials come only from the environment (`APP_ID`,
`PRIVATE_KEY`, `WEBHOOK_SECRET`) — Probot verifies webhook HMAC signatures
with `WEBHOOK_SECRET`, and the private key must never be hardcoded.

| Event                                                      | Behavior                                                                                                                                                    |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `installation.created` / `installation_repositories.added` | Upserts rows in `Repository`                                                                                                                                |
| `push`                                                     | Extracts claims for `before...after` relative to the push                                                                                                   |
| `pull_request.opened` / `synchronize`                      | Extracts claims for `base...head`, enqueues a `verification-runs` job, then find-and-edits a single PR comment and creates an **Intentry Claims** Check Run |

Set `Repository.blockMergeOnBroken = true` (and require the check in branch
protection) to let a broken claim block merge. Otherwise the check concludes
`neutral` when claims are broken so merge is not blocked.

```sh
# Requires Redis + the verification worker for PR check/comment updates
pnpm --filter @intentry/api dev:worker
pnpm --filter @intentry/github-app dev   # http://localhost:3002/intentry/health
```

## Verification pipeline

Verification jobs flow through a Redis-backed BullMQ queue named
`verification-runs`. A job loads the repository's active claims, compiles each
into a property test via `@intentry/core`, and runs it in a sandboxed `git
worktree` of the target commit inside a subprocess with a timeout
(`VERIFY_TEST_TIMEOUT_MS`). Failures are explained by an adversarial verifier
that uses a different LLM provider than the claim's authoring model
(`VERIFIER_MODEL_MAP`); every run is persisted as a `VerificationRun` row
and `Claim.status` is updated.

The pipeline expects a local checkout of the repository at
`$REPOS_ROOT/<owner>/<name>` (default `~/.intentry/repos`). TypeScript tests
run with the target repo's own `vitest`/`fast-check` install; Python tests use
the repo's `.venv` (or `python3`) with `pytest`/`hypothesis`.

```sh
# Terminal 1: the worker
pnpm --filter @intentry/api dev:worker

# Terminal 2: the API, then trigger a run
pnpm --filter @intentry/api dev
curl -X POST http://localhost:3001/repos/<repositoryId>/verify \
  -H 'content-type: application/json' \
  -d '{"commitSha":"<sha>"}'   # omit the body to verify the checkout's HEAD
```

## CLI

Standalone alternative to the GitHub App for local / non-GitHub repos. See
[`apps/cli/README.md`](apps/cli/README.md).

```sh
pnpm --filter @intentry/cli build
cd /path/to/your/repo
intentry init
intentry extract
intentry verify          # local, synchronous — no queue
intentry report          # markdown on stdout for CI
```
