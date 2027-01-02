# AGENTS.md

Guidance for AI coding agents (and new contributors) working on **FitTrk / FitTracker**. Read this
before changing anything. Human-facing docs: [README.md](README.md), [STYLE_GUIDE.md](STYLE_GUIDE.md),
[GITHUB_SETUP.md](GITHUB_SETUP.md) and [API_REFERENCE.md](API_REFERENCE.md).

## 1. What this project is and why it exists

FitTrk is a workout and nutrition tracker for one person training through cutting and bulking
phases. It records what was eaten and what was lifted, and it shows the macros and the session
history without a subscription or an ad.

Two surfaces, one backend:

- **Web app** — Next.js 16.4.1 App Router, React 19.2.8, TypeScript 5.6.3 strict, Prisma 7 on
  PostgreSQL, NextAuth v5 beta, Tailwind 3.4 and shadcn/ui. Node `>=20.19.0`.
- **Mobile app** — `mobile/`, Expo 54 / React Native 0.81. It has **no backend of its own**: it
  calls the web app's `/api/*` routes with a bearer token.

**Owner's goals (keep these in mind when making trade-offs):**

- A simple, minimal, genuinely useful tool. Prefer small, clear code and a small install over
  features.
- One user's data stays that user's data. Every query is scoped to the session user, and a co-op
  partner sees only what the partnership grants.
- Free hosting only: Vercel subdomains, no paid custom domain.
- The main quality goal is that a logged set and a logged meal survive a refresh, a second device
  and a partner's screen. A green unit test against a mocked Prisma client does not prove that.

## 2. Hard rules

1. **Git.** Work on a feature branch and open a PR to `main`. **Never push to `main` and never
   force-push `main`.** The owner reviews and merges; merge only when the owner asks for that
   specific PR. Tags are protected and only the owner creates them.
2. **Ownership scoping.** Every Prisma query is scoped to `session.user.id`, including updates and
   deletes by id and ids passed in a request body. Use the helpers in `lib/ownership.ts`. Shared
   starter foods and exercises (`userId: null`) are readable and writable by any signed-in user, and
   a private row keeps the owner and partner guard. A `where` clause keyed only on a body id is an
   IDOR, not a shortcut.
3. **Never commit** `node_modules/`, `.next/`, `.test-db/`, `mobile/android/`, `dist/`, `build/`,
   coverage output, tarballs, credentials, any `.env` file, or the agent-platform marker file
   `.abacus.donotdelete`. Stage files explicitly; do not use `git add -A` or `git add .`.
4. **Deploy safety.** `vercel.json` runs `prisma db push` on every deploy **without**
   `--accept-data-loss`, so a schema change that would drop data fails the build instead of
   deleting it. Never add that flag back. Never run `prisma db push` against anything but the local
   throwaway cluster from `npm run test:db`.
5. **System-managed files are read-only.** Do not edit `lib/mobile-auth.ts`, `lib/mobile-bridge.ts`,
   `app/api/mobile-auth/**`, `instrumentation-client.js`, `mobile/src/api/generated/**` or
   `mobile/orval.config.ts`. Report a defect in them instead of patching it.
6. **Truthful reporting.** Never say something "works", is "verified" or is "green" unless you ran
   it and saw the result. Test the real user path, not a proxy for it. State exactly what was and
   was not checked. Lead with failures and caveats.
7. **Secrets.** Never paste a token, key or credential into a commit, issue, PR, log or chat. Read
   them from the environment. `auth.ts` reads `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`;
   `/api/scan-label` reads `ABACUSAI_API_KEY` server-side only.
8. **Privacy.** Do not add the owner's personal details to the repo. Never log a session token or a
   full request body at info level.
9. **SSR safety.** Never read `window` or `localStorage` at module scope, and never seed state with
   `Date.now()` or `Math.random()`. Use `ClientOnly`, `useMounted`, `SafeDate` and `SafeNumber`.
   A hydration mismatch renders without an error, so this is enforced by lint, not by review.
10. **Dates.** Daily logs use `localDateStr()` (client-local), never a UTC ISO slice.
11. **Styling.** Design tokens only (`bg-card`, `text-muted-foreground`, `border-border`). Never
    hardcode a color. Fonts are `font-sans` (DM Sans), `font-display` (Plus Jakarta Sans) and
    `font-mono` (JetBrains Mono). See `STYLE_GUIDE.md`.
12. **Code style.** Imports use the `@/*` alias. Server components by default; add `'use client'`
    only for hooks or browser APIs. A comment explains why, never what. No commented-out code, no
    banner art, no attribution comments.
13. **Tests are deterministic.** No network, no wall clock, no fixed port, no unseeded randomness,
    no `sleep` to fix a race, no retries to green, no loosened assertion. A bug fix ships with the
    test that would have caught it.
14. **Lint and types are gates you run, not gates CI runs.** `next.config.js` sets
    `typescript.ignoreBuildErrors: true`, so `npm run build` passes with type errors. Run
    `npx tsc --noEmit` and `npx eslint -c eslint.ssr.config.mjs` on the files you touched before
    claiming a change compiles.
15. **Assertions are for invariants, not error handling.** An assertion message names the invariant
    and the values, and no assertion has a side effect.
16. **Work is delegated to sub-agents, and reviewed every 200 lines.** The calling agent does not
    implement. The roster and the two-skill cascade are in `.agents/agents/`. **At most 9
    sub-agents at once**, counting every agent started and not yet collected. Every 200 lines of
    changed code gets a `review` pass before the work continues. A sub-agent that finishes reports
    back to its caller and stops; it does not pick up the next task.
17. **Surface parity.** A feature added to the web app is added to the mobile app in the same
    task, and a feature added to the mobile app is added to the web app in the same task. Parity
    covers the UI and the behaviour, not only the API. A task that ships one surface only is
    incomplete. When a surface genuinely cannot carry the feature, the task records the reason
    and the surface it skips in its `TASKS.md` row, and `review` checks that reason. See
    section 2.2.
18. **Every request goes to the orchestrator first.** The steering agent does not answer or
    implement a user request itself. It restates the request and hands it to the `orchestrator`
    subagent (`.agents/agents/orchestrator.md`) before any other step. The orchestrator owns the
    request end to end: it plans, orders the work, and returns a dispatch plan that names the
    subagent, the slot and the full prompt for each step. The steering agent executes those
    dispatches and hands the results back. A subagent has no `task` tool in this harness, so the
    orchestrator cannot call `task` itself; its dispatch plan is how it spawns. No request is
    exempt, including a question, a docs edit or a one-line fix.

### 2.1 Task plan (binding)

[`TASKS.md`](TASKS.md) is the work queue. Every change maps to a task ID there.

- Work from the plan. Do not start a task until every task in its `Deps` is `done`, and do not redo
  a task already `done` unless its evidence is wrong.
- Use the task's assigned role. The orchestrator (`.agents/agents/orchestrator.md`) picks the next
  unblocked task and returns a dispatch plan for each role.
- Mark a task `done` only after the acceptance command has run and the PR is open. Record the
  command, result and PR. Never mark a task done without evidence.
- A task blocked on the owner, a real host or a missing database is recorded as `blocked`; pick the
  next unblocked task instead of substituting a decision.
- One task per branch and PR.

### 2.2 Surface parity (binding)

Rule 17 makes the two surfaces one deliverable. The web app and the mobile app share one backend,
so a feature that exists on one surface and not the other is a half-shipped feature, not a
follow-up.

- **One task, both surfaces.** A task that adds or changes a user-visible feature names both
  surfaces in its spec and carries a test or a manual check for each. `tdd` does not close a task
  with one surface done.
- **Parity means UI and behaviour.** The API route, the `openapi.json` entry and the regenerated
  mobile client are the transport, not the feature. The screen, the control and the state that the
  user sees must exist on both surfaces.
- **Shared logic stays shared.** Target math, date handling and formatting live in one place per
  surface with a test that pins them together (`lib/nutrition.ts` against
  `mobile/src/utils/macros.ts`). A second copy is allowed only when the platform forces it, and
  then a test asserts the two agree.
- **The escape hatch is recorded, not assumed.** A feature that a surface cannot carry — a browser
  redirect, a desktop-only layout, a platform API with no counterpart — is marked in its
  `TASKS.md` row as `web-only` or `mobile-only` with a one-line reason. `review` treats an
  unrecorded single-surface change as a blocking finding.
- **`openapi.json` is the contract.** A parity change that alters a request or response shape
  updates `openapi.json` and regenerates `mobile/src/api/generated/**` in the same PR, per
  section 8.

## 3. How it works (high level)

```
browser / mobile app
   │  fetch('/api/...')            bearer token on mobile
   ▼
proxy.ts  ── bridges a mobile bearer token to a session cookie, skips /api/auth/*
   ▼
app/api/**/route.ts  ── auth() -> 401, then every query scoped to session.user.id
   ▼
lib/db.ts  ── Prisma 7 + PrismaPg adapter, DATABASE_URL from the environment
   ▼
PostgreSQL
```

Co-op is the one place two users meet. A partnership is invited, accepted and permissioned through
`/api/partner/*`. A co-op meal writes two `FoodEntry` rows in one transaction, linked by
`coopGroupId`. A co-op workout writes two `WorkoutSession` rows linked by `coopSessionId`. A paired
set seeds the twin with the source session's values at create, then each side's values are edited
independently; structural pairing stays through `coopSetId`. Finishing one side finishes the twin.

### Repository map

- `app/(app)/` — authenticated tab pages (`today`, `stats`, `workouts`, `history`, `settings`, `foods`); `layout.tsx` guards with `auth()` and renders `BottomNav` + `ActiveWorkoutBanner`.
- `app/session/[id]/`, `app/scan/`, `app/login/`, `app/signup/` — full-screen flows outside the tab shell.
- `app/api/` — route handlers; `app/api/mobile-auth/**` is platform-managed.
- `auth.ts` — NextAuth config (Google + credentials, JWT sessions); `proxy.ts` — Next 16 request proxy that bridges mobile bearer tokens.
- `lib/` — `db.ts` (Prisma + pg adapter), `nutrition.ts` (macro/target math), `s3.ts`/`aws-config.ts`, `ownership.ts` (per-user scoping helpers), `mobile-auth.ts`/`mobile-bridge.ts` (system-managed), `utils.ts` (`cn`, `localDateStr`, `formatDuration`).
- `components/ui/` — shadcn primitives; `components/layouts/` — `Container`, `Section`, `PageHeader`, `AppShell`, `AuthLayout`; `components/client-only.tsx` + `safe-format.tsx` — SSR-safe primitives.
- `prisma/schema.prisma` — data model; `scripts/` — seed, auth smoke test, co-op smoke test, `test-db.mjs`.
- `.agents/agents/*.md` — nine subagent definitions (`orchestrator`, `planner`, `spec`, `tdd`, `testing`, `review`, `refactorer`, `rule-auditor`, `security-reviewer`) loaded by the CLI as `subagent_type` values; `.agents/skills/` — vendored skills; `.agents/README.md` documents the frontmatter rules. `scripts/agents/pane.sh` opens one cmux pane per subagent in the Orchestrator workspace, capped at 9.
- `mobile/app/` — expo-router screens; `mobile/src/api/generated/` — generated client (never edit); `mobile/src/api/customFetch.ts` — auth header + SSE transport.
- `.github/workflows/` — active CI; `ci/github-workflows/` — staged duplicate (see Gotchas).

## 4. Environment and commands

Run from the repo root unless noted.

```bash
npm install --no-audit --no-fund --legacy-peer-deps   # root install (CI + Vercel use this)
npm run dev            # next dev
npm run build          # next build
npm start              # next start
npm run lint           # eslint . — currently exits 1 on pre-existing errors (see Gotchas)
npm test               # vitest run — unit + integration
npm run test:coverage  # vitest run --coverage
npm run test:e2e       # playwright test — starts the dev server itself
npm run test:db        # embedded Postgres for the co-op E2E, prints DATABASE_URL
npm run test:db:reset  # wipe .test-db/ and start fresh
npx vitest run lib/utils.test.ts   # one test file
npx eslint app/api/foods/route.ts   # lint one file instead of the whole repo
npx eslint -c eslint.ssr.config.mjs .   # SSR/hydration-safety lint (also run by the platform after builds)
npx tsc --noEmit 2>&1 | grep -v '^mobile/'   # web type check — the build ignores TS errors (see Gotchas)
cd mobile && npx tsc --noEmit                 # mobile type check (clean)
npx prisma generate
npx prisma db push     # this repo has no prisma/migrations; schema is pushed, not migrated
npx prisma db seed     # prisma.config.ts -> tsx scripts/safe-seed.ts -> scripts/seed.ts
node scripts/auth-smoke.mjs [email] [password]   # against a running dev server
node scripts/coop-smoke.mjs [emailA] [passwordA] [emailB] [passwordB] [--dry-run]   # two-account co-op prereqs 1-6
```

Mobile (`mobile/`):

```bash
yarn install           # Yarn 4 via Corepack; mobile/yarn.lock is committed
yarn start             # expo start
yarn android           # expo start --android
yarn ios               # expo start --ios
yarn web               # expo start --web
npx expo prebuild --platform android --no-install --clean   # generates gitignored mobile/android
```

API client codegen (only when `openapi.json` changes):

```bash
mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json
cd mobile && npx orval     # writes src/api/generated/** from orval.config.ts
```

Vitest covers unit and integration tests (`vitest.config.mts`, node environment, `@/*` alias,
`lib/**`, `app/api/**`, `components/**` in coverage). Playwright covers E2E (`playwright.config.ts`,
`e2e/`, starts `npm run dev` on port 3000 unless `E2E_BASE_URL` is set). `mobile/` has no runner.
The Playwright browser binary is not installed by `npm install`; run `npx playwright install chromium`
once per machine before `npm run test:e2e` (see Gotchas). The co-op E2E needs a database: start the
throwaway cluster with `npm run test:db` (prints a `DATABASE_URL`), push the schema into it once, and
export `AUTH_SECRET` before running the suite.

## 5. Verification before claiming a change works

Run the commands that cover the change, and quote their output. The minimum bar for a product
change:

1. `npx vitest run` — the full suite, not one file, unless the change is confined to one module.
2. `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` — no new error beyond the pre-existing
   `app/api/scan-label/route.ts(20,27)` and `(22,32)`.
3. `npx eslint -c eslint.ssr.config.mjs <touched files>` — exit 0.
4. `cd mobile && npx tsc --noEmit` when `mobile/` changed.
5. The PR's `Build check` is green. It runs only for PRs targeting `main`, on `opened`,
   `synchronize` and `reopened`, so a retarget does not trigger it.

A change to a rendered surface is not verified by a passing unit test. Open the page, or say
plainly that you did not.

## 6. Privacy, secrets and data

- One user's rows are never returned to another user. A co-op partner sees a shared entry only
  while the partnership is accepted; a revoked partnership stops the read.
- `GET /api/daily-log` redacts a foreign food owner's `userId` once a partnership is revoked. Keep
  that behaviour when you touch the read path.
- No key material in the repo, in Actions secrets echoed to logs, or in a diff.
- Error responses carry no stack trace, absolute path or another user's row.

## 7. Naming conventions

- Domain language is `dailyLog`, `foodEntry`, `coopGroupId`, `workoutSession`, `coopSessionId`,
  `setLog`, `coopSetId`, `twinSession`, `partnership`. Use it; do not invent a synonym.
- Route handlers are `route.ts` under the path they serve. Tests sit beside the code as
  `<name>.test.ts` or `<name>.test.tsx`.
- Components are PascalCase files under `components/`; shadcn primitives keep their upstream names.
- Commit messages use conventional prefixes: `feat:`, `fix:`, `ci:`, `chore:`, `docs:`, `test:`.

## 8. Versioning and changelog

There is no changelog and no release tag for the web app: `main` deploys on merge. The mobile app
publishes a GitHub Release tagged `build-<run_number>` on every push to `main` that touches
`mobile/**`. A breaking API change must update `openapi.json` and regenerate the mobile client in
the same PR.

## 9. Release process

- **Web** — merge to `main`. `vercel.json` runs `prisma generate && prisma db push && next build`.
  A schema change that would drop data fails the build by design.
- **Mobile** — `.github/workflows/mobile-apk.yml` builds a **release** APK with `assembleRelease`,
  so the JS bundle is embedded and the app runs standalone. It is signed with the Android debug
  key, so it installs on any device with "Install unknown apps" enabled and is not suitable for the
  Play Store. `EXPO_PUBLIC_API_URL` is baked in at build time.
- Ask before doing anything outward-facing (publishing, tagging, creating a release) unless it was
  explicitly requested.

## 10. Working with the owner

- Be concise, concrete and honest. Give numbers with their n and caveats. Label estimates as
  estimates.
- Open a PR and stop; the owner reviews and merges. Merge only when the owner names that PR.
- The owner is a senior technical sound designer who works in TypeScript, React, Prisma and
  PostgreSQL on this project. Do not over-explain the stack; do explain a trade-off briefly.
- The owner's decisions recorded in `TASKS.md` and `.agents/specs/` are settled. Raise a blocker
  rather than substituting a different choice.

## 11. Current state (update this section when it changes)

As of 2026-12-30:

- **Repository:** `github.com/SoundsLikeJonny/FitTrk`, branch `main` at `45b9c92`. No tags except
  the APK `build-*` releases.
- **Tests:** `npx vitest run` passes 50 files / 955 tests. `npx tsc --noEmit` shows only the
  pre-existing `app/api/scan-label/route.ts(20,27)` and `(22,32)` errors.
  `cd mobile && npx tsc --noEmit` is clean.
- **Plan:** `TASKS.md` holds 42 tasks, 35 `done` and 1 `todo` (`T32`, the mobile exercise library
  screen). Specs are in `.agents/specs/T1.md` to `T23.md`, `T26.md` to `T31.md` and `T33.md` to
  `T35.md`, plus `T13b.md`; `T24`, `T25` and `T32` have no spec file. `PLAN.md` holds the phased
  plan.
- **Co-op wave shipped:** partnership invite/accept/permission, co-op meal twin (`coopGroupId`),
  co-op workout twin (`coopSessionId`), live set propagation (`coopSetId`), web and mobile 3s poll,
  twin finish, and the orphaned-twin read-path redaction.
- **E2E:** `e2e/` holds `smoke.spec.ts`, `coop.spec.ts`, `viewport.spec.ts` and `fixtures/`.
  `e2e/smoke.spec.ts` passes with no database. `e2e/coop.spec.ts` holds five two-account tests and
  passes 6/6 against `npm run test:db` on two consecutive runs; it skips itself when `DATABASE_URL`
  or `AUTH_SECRET` is absent. The E2E suite was not re-run for this section's update.
- **Mobile:** `build-27` is the latest release, `FitTracker Android build 27 (release)`, published
  as a pre-release on 2026-12-31. Earlier builds embedded `assets/index.android.bundle` with
  `updates.enabled: false`.
- **Agents:** `.agents/agents/` holds nine role files and `.agents/skills/` two vendored skills, per
  rule 16.
- **Open:** Google sign-in needs the `fit-trk.vercel.app` redirect URIs registered in the Google
  Cloud Console. `fit-trk.vercel.app` (Vercel) and `fittracker.abacusai.app` (Cloudflare/Envoy) are
  separate deployments with independent `DATABASE_URL` values; whether they share one database is
  unverified.
- **Not present:** a changelog, `prisma/migrations/`, a CI job for E2E, and a mobile test runner.

## 12. Conventions

- Import via the `@/*` alias (`@/lib/db`, `@/components/ui/button`). Server components by default; add `'use client'` only for hooks/browser APIs.
- Route handlers begin with `export const dynamic = 'force-dynamic'` **before** the imports, then `const session = await auth()` and a `401` when `!session?.user?.id`. Every Prisma query is scoped to `session.user.id`, including updates/deletes by id and ids passed in request bodies; use the helpers in `lib/ownership.ts`. Shared starter foods/exercises (`userId: null`) are usable and writable by any signed-in user; a private row keeps the owner and partner guard.
- Next 16 dynamic params are async: `{ params }: { params: Promise<{ id: string }> }` and `const { id } = await params`.
- Web pages fetch with plain `fetch('/api/...')` inside `useEffect`/handlers — no react-query/SWR on web. Mobile uses the generated react-query hooks through `customFetch`.
- Style with design tokens (`bg-card`, `text-muted-foreground`, `border-border`); never hardcode colors. Fonts: `font-sans` (DM Sans), `font-display` (Plus Jakarta Sans), `font-mono` (JetBrains Mono). See `STYLE_GUIDE.md`.
- Never read `window`/`localStorage` at module scope or seed state with `Date.now()`/`Math.random()`; use `ClientOnly`, `useMounted`, `SafeDate`, `SafeNumber`.
- Dates for daily logs use `localDateStr()` (client-local), not UTC ISO slices.
- Commit messages use conventional prefixes: `feat:`, `fix:`, `ci:`, `chore:`.
- Do not edit system-managed files: `lib/mobile-auth.ts`, `lib/mobile-bridge.ts`, `app/api/mobile-auth/**`, `instrumentation-client.js`, `mobile/src/api/generated/**`, `mobile/orval.config.ts`.

## 13. Gotchas

- `npm run lint` is not a clean gate: `eslint .` also scans `public/abacus-viz/*.js` (minified vendor bundles) and `mobile/src/api/generated/**`, and currently reports ~201 errors / ~4.5k warnings, including `tailwind.config.ts` (`no-require-imports`). Lint the files you touched, or diff against that baseline.
- `next.config.js` sets `typescript.ignoreBuildErrors: true`, so `npm run build` passes with type errors. Run the `tsc` commands above before claiming a change compiles. Root `tsconfig.json` includes `**/*.ts`, so it also pulls in `mobile/` and reports ~68 spurious `TS2307` errors there (mobile's `@/*` alias resolves against `mobile/`); filter them out or check `mobile/` separately. `app/api/scan-label/route.ts` has a pre-existing `FormData.get` type error.
- Next 16 uses `proxy.ts`, not `middleware.ts`. It must keep skipping `/api/auth/*` or mobile Google sign-in breaks.
- Prisma 7 keeps no URL in `schema.prisma`: the CLI reads `DIRECT_URL || DATABASE_URL` from `prisma.config.ts`, the app passes `DATABASE_URL` to `PrismaPg` in `lib/db.ts`. `vercel.json` runs `prisma db push` (without `--accept-data-loss`) on every deploy, so a schema change that would drop data fails the build instead of deleting it. Never add that flag back to the deploy command.
- Root `yarn.lock` is gitignored and `.yarnrc.yml` points at a host-specific `globalFolder`, so root installs use npm. `mobile/` uses committed Yarn 4.
- Two workflow copies exist: `.github/workflows/*` (active, Node 20 actions) and `ci/github-workflows/*` (staged, Node 24 action versions). Edit both or they drift. The `sed` that strips a Prisma `output` path in `web-ci.yml` is now a no-op.
- `auth.ts` reads `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, while `GITHUB_SETUP.md` and CI set `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`. Set the names the code reads.
- `next.config.js` hardcodes `allowedDevOrigins` preview hosts. A new preview host must be added or the page renders without hydrating (no console error).
- `mobile/.api/openapi.json` is not committed; `npx orval` fails until root `openapi.json` is copied there.
- The APK workflow and `GITHUB_SETUP.md` both default `EXPO_PUBLIC_API_URL` to `https://fit-trk.vercel.app`. Keep them in step: the APK bakes this value into the JS bundle at build time, so a wrong host ships a build that talks to the wrong deployment.
- `scripts/safe-seed.ts` aborts if `scripts/seed.ts` contains `prisma.*.delete(` or `deleteMany(` — production and dev may share a database.
- `/api/scan-label` streams SSE from `routellm.abacus.ai` using `ABACUSAI_API_KEY`. React Native's Hermes has no `ReadableStream`; use `customFetchStream` (XHR-based), never `response.body.getReader()`.
- `DailyLog` and `WeightLog` are unique per `(userId, date)`; upsert instead of create when writing a day.
- Node is not on `PATH` in this WSL shell by default. It lives at `/home/jonev/.local/node/bin`; prefix commands with `export PATH=/home/jonev/.local/node/bin:$PATH` or nothing that needs npm will run.
- `vitest` needs `vite` and `@testing-library/dom` installed explicitly under `--legacy-peer-deps`; npm does not pull them as peers here. Both are in `devDependencies` now — do not remove them.
- `npm run test:e2e` fails with "Executable doesn't exist" until `npx playwright install chromium` has run once; `npm install` does not fetch browsers. With the browser present the suite passes with no `.env` and no database — `/login` renders even though `auth()` logs `MissingSecret`, so that log line is noise, not a failure. Any E2E that signs in does need `AUTH_SECRET` and a reachable `DATABASE_URL`.
- The co-op E2E (`e2e/coop.spec.ts`) skips itself unless both `DATABASE_URL` and `AUTH_SECRET` are set. `npm run test:db` starts a real Postgres from the `embedded-postgres` devDependency on port 55432 with data in `.test-db/` (gitignored) — no root, no Docker, no system install. Push the schema into it once with `DATABASE_URL=postgresql://postgres:postgres@localhost:55432/fittrk_test npx prisma db push`. That URL is local and throwaway; it is not the production database, so pushing to it is safe and is the only place `prisma db push` may be run here.
- `prisma db push` in Prisma 7 has no `--skip-generate` flag; passing it prints the help text and exits 1.
- `.agents/agents/*.md` `tools:` must be a YAML block list, and the allowlist rejects `task`, `task_followup`, `todo_write`, `batch_file_read` and `stop` as unknown tool names. A rejected definition is skipped silently apart from a warning in the debug log.
- `unzip` is not installed in this WSL shell. Inspect an APK with Python's `zipfile` instead; a `unzip -l` that prints nothing looks like a missing file and is not.
