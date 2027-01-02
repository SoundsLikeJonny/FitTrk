# TASKS — run `20261228-cut-prereqs`

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T1 | Add `Partnership` model with per-direction `canWriteAtoB` / `canWriteBtoA` and partnership-aware access helpers in `lib/ownership.ts` | - | done | `.agents/specs/T1.md` |
| T2 | Partner invite/accept/per-direction permission API and Settings partner section | T1 | done | `.agents/specs/T2.md` |
| T3 | Shared library reads: `usableBy` includes accepted partner rows | T1, T2 | done | `.agents/specs/T3.md` |
| T4 | Shared library writes: per-direction `canWrite` in `writeGuard` | T1, T2, T3 | done | `.agents/specs/T4.md` |
| T5 | Co-op meal: `FoodEntry` twin link, mirror-on-write, propagation | T1, T2, T3 | done | `.agents/specs/T5.md` |
| T6 | Co-op meal UI: share toggle and shared badge on Today | T5 | done | `.agents/specs/T6.md` |
| T7 | Live co-op session: `WorkoutSession` twin link, partner join, 409 rework in `app/api/sessions/route.ts` | T1, T2, T3 | done | `.agents/specs/T7.md` |
| T8 | Co-op workout UI: shared badge in history and session list | T7 | done | `.agents/specs/T8.md` |
| T9 | Protein minimum indicator on the Today progress bar | - | done | `.agents/specs/T9.md` |
| T10 | `sex` field on `UserSettings` and sex-aware targets in `lib/nutrition.ts` | T2 | done | `.agents/specs/T10.md` |
| T11 | Mobile target parity for `sex` in `mobile/src/utils/macros.ts` | T10 | done | `.agents/specs/T11.md` |
| T13 | Live set propagation: mirror every set write to the twin session in one transaction | T7 | done | `.agents/specs/T13.md` |
| T14 | Web live session UI: 3s poll of the caller's own session, partner sets appear without refresh | T13 | done | `.agents/specs/T14.md` |
| T15 | Mobile live session: `refetchInterval` on the session query in the mobile session screen | T13 | done | `.agents/specs/T15.md` |
| T12 | Two-account co-op smoke script covering prereqs 1-6 | T4, T6, T8, T10, T14 | done | `.agents/specs/T12.md` |
| T13b | Twin finish propagation: `PUT /api/sessions/[id]` finishes the twin in the same transaction, and closes rather than overwrites an already-finished twin | T7, T13 | done | `.agents/specs/T13b.md` |
| T16 | History view: a rejected `/api/sessions` fetch clears `loading` and renders a failure state instead of a permanently blank list | - | done | `.agents/specs/T16.md` |
| T17 | Mobile history: shared badge on rows whose session carries a `coopSessionId`, matching the web `CoopBadge` | T7, T8 | done | `.agents/specs/T17.md` |
| T18 | Orphaned-twin cross-user read: `GET /api/daily-log` stops exposing a revoked partner's `food.userId` | T5 | done | `.agents/specs/T18.md` |
| T19 | Co-op E2E: two-account Playwright suite over the partnership, co-op meal, co-op workout, live poll and twin finish | T5, T7, T13, T13b, T14 | done | `.agents/specs/T19.md` |

## Order

- **Wave 1 — parallel:** `T1`, `T9`. T1 is the only schema change in this wave; T9 is UI-only
  and touches no shared file.
- **Wave 2 — `T2` then `T10` serially.** T2 needs T1's model and adds one nullable scalar
  `invitedById String?` to `Partnership` so "only the invited party may accept" is enforceable.
  T10 also edits `prisma/schema.prisma` for `sex`. Both touch the same file, so they run
  **serially, T2 first, then T10**, and T10 rebases on T2's edit. This is fixed, not left to
  chance.
- **Wave 3 — parallel:** `T3`, `T11`. T3 needs the partnership rows T2 creates. T11 needs T10's
  constants.
- **Wave 4 — `T4` then `T5` serially, `T7` in parallel.** T4 and T5 both edit
  `app/api/daily-log/route.ts`: T4 changes the food usability check, T5 changes the POST body
  and twin creation. They run **serially, T4 first, then T5**, so T5 rebases on T4's edit
  instead of the two merging blindly. This is fixed, not left to chance. T7 edits
  `app/api/sessions/route.ts` and `prisma/schema.prisma`, touches no file T4 or T5 touches, and
  may run alongside the T4→T5 chain.
- **Wave 5 — parallel:** `T6`, `T8`, `T13`. T6 is the meal UI on T5. T8 is the history badge on
  T7's link column. T13 is the set-write propagation on T7's twin rows.
- **Wave 6 — parallel:** `T14`, `T15`. Both consume T13's propagation; T14 is web, T15 is
  mobile, and they touch disjoint files.
- **Wave 7 — serial:** `T12`. Needs every behaviour it exercises to be in place, including the
  live session path.

## Build steps carried by each row

- **Schema rows (`T1`, `T5`, `T7`, `T10`)** must run `npx prisma generate` and `npx prisma db push`
  and must state in the spec that the change is additive only — new nullable columns, a new
  table, or a column with a default. No row may require `--accept-data-loss`, and no row may
  add it back to `vercel.json`. `T7`'s `SetLog.coopSetId` self-relation must be
  `onDelete: SetNull`, not `Cascade`, so deleting one twin cannot cascade-fail on the other.
- **`openapi.json` rows (`T2`, `T5`, `T7`, `T10`, `T13`)** must include the orval regeneration
  step: `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then
  `cd mobile && npx orval`. `mobile/src/api/generated/**` is written by orval and never
  hand-edited.
- **Scope rule.** Every Prisma query stays scoped to `session.user.id` except in `T3` and `T4`,
  which are the sharing feature. Their specs must state the rule explicitly: reads may include
  rows owned by an accepted partner; writes may touch a partner's row only when that partner's
  direction flag (`canWriteAtoB` or `canWriteBtoA`, depending on who owns the row) is true;
  `userId: null` starter rows stay read-only with 403.
- **Live session scope rule (`T7`, `T13`, `T14`, `T15`).** Each partner reads and writes only
  their own `WorkoutSession` row. Liveness comes from `T13` mirroring each set write into the
  twin session inside one `prisma.$transaction`; no read route gains a cross-user query. The
  twin is located by `coopSetId`, never by `(order, setNumber)`.
- **409 contract (`T7`).** `POST /api/sessions` keeps returning 409 for a second active session
  by the same user when no joinable partner session is named, or when the named session is not
  an accepted partner's. It returns the joined session instead of 409 only when the named
  session belongs to an accepted partner and is still active.
- **Transport (`T14`, `T15`).** Polling at a 3-second interval against the caller's own
  `GET /api/sessions/[id]`. No SSE endpoint, no `ReadableStream`, no `response.body.getReader()`
  — React Native's Hermes has no `ReadableStream`, and a session-length SSE connection exceeds
  the deploy's function duration cap. If a later task switches to SSE, the mobile side must use
  `customFetchStream` (XHR-based), never `response.body.getReader()`.
- **`DailyLog` / `WeightLog`** are unique per `(userId, date)`. `T5` upserts the partner's day
  and converts the existing `create` at `app/api/daily-log/route.ts:16-21` to `upsert`.
- **System-managed files** (`lib/mobile-auth.ts`, `lib/mobile-bridge.ts`, `app/api/mobile-auth/**`,
  `instrumentation-client.js`, `mobile/src/api/generated/**`, `mobile/orval.config.ts`) are not
  edited by any row.

## Run 20261229-surface-parity

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T20 | Mobile partner settings section: invite, accept, decline and the per-direction permission toggle in `mobile/app/tabs/settings.tsx` — `mobile-only`, the web section shipped in T2 | - | done | [T20](.agents/specs/T20.md) |
| T21 | Mobile co-op meal: "Share with partner" toggle in `mobile/app/food-picker.tsx` and the shared badge on `mobile/app/tabs/index.tsx` — `mobile-only`, the web toggle and badge shipped in T6 | - | done | [T21](.agents/specs/T21.md) |
| T22 | Mobile protein minimum: `at-min` / `below-min` state and a min marker on the Today macro bar in `mobile/app/tabs/index.tsx` — `mobile-only`, the web `min` prop shipped in T9 | T21 | done | [T22](.agents/specs/T22.md) |
| T23 | Co-op workout join UI on both surfaces: a join action in `app/(app)/workouts/_components/workouts-view.tsx` and `mobile/app/tabs/workouts.tsx`, plus a nullable `partnerActiveSessionId` on `GET /api/partner` — one task, not two, per rule 17 | - | done | [T23](.agents/specs/T23.md) |
| T26 | Mobile parity for the active-workout banner and cancel workout on a shared `GET /api/sessions/active` contract: a new route, an `openapi.json` path, the regenerated client, `mobile/src/components/ActiveWorkoutBanner.tsx`, the Cancel control on `mobile/app/session/[id]/index.tsx`, and the web banner moved to the new path — both surfaces, one contract | - | done | [T26](.agents/specs/T26.md) |

### Order

- **Wave 1 — parallel:** `T20`, `T21`, `T23`. T20 touches `mobile/app/tabs/settings.tsx` only. T21
  touches `mobile/app/food-picker.tsx` and `mobile/app/tabs/index.tsx`. T23 touches `openapi.json`,
  `app/api/partner/route.ts`, the two workouts screens and the regenerated client. No two rows
  share a file.
- **Wave 2 — serial:** `T22`. It edits `mobile/app/tabs/index.tsx`, which T21 also edits, so it
  waits for T21 and rebases on it. This is fixed, not left to chance.

### Decisions

- **T23 risk 1 — the caller's own open session stays in `partnerActiveSessionId`.** Decided
  2026-12-29 by the orchestrator, not escalated to the owner. A caller with an open session sees
  the join control, taps it, and gets 409. Both handlers then route to the caller's own session,
  which is the shipped web behaviour at `workouts-view.tsx:33-37`. Filtering the caller's session
  out costs a second `WorkoutSession` query on a read that runs on every workouts screen load.
  The 409 round trip is accepted. Recorded in `.agents/specs/T23.md` under Risks, item 2.

- **Fix loop, iteration 1 — which review findings block.** Decided 2026-12-29 by the orchestrator,
  not escalated to the owner. Rule 17 covers behaviour, not only the UI, so a behaviour gap between
  the two surfaces is a convention violation and blocks.
  - **T20 F1 blocks.** A failed `GET /api/partner` renders the invite form with no error. Web shows
    `toast.error('Failed to load partner')` at `partner-section.tsx:23` and `:26`.
  - **T20 F2 blocks for invite, accept and decline only.** Web shows `toast.success('Invite sent')`
    at `partner-invite-form.tsx:30` and `toast.success('Invite accepted' | 'Invite declined')` at
    `partner-section.tsx:48`. Web shows **no** success confirmation for a permission flip
    (`partner-section.tsx:60-79` has an error branch only), so mobile must not add one. The finding
    as written overstates the permission case; it is narrowed here.
  - **T23 Medium 1 blocks.** No in-flight guard on the web join control. A double tap posts twice
    and can orphan a twin. Mobile guards with `disabled={startMutation.isPending}` at
    `mobile/app/tabs/workouts.tsx:107`.
  - **T23 Medium 2 blocks.** The web 409 branch pushes `/session/${data.sessionId}` without
    checking the body, so a 409 with no string `sessionId` routes to `/session/undefined`. Mobile
    guards with `typeof conflictId === 'string'` at `mobile/app/tabs/workouts.tsx:49`.
  - **T23 Medium 3 blocks.** The web join handler has no `catch`, so a dropped network leaves no
    message and the control enabled. It is a correctness bug in the handler this iteration already
    edits, and it compounds Medium 1.
  - **T21 Low 1 and Low 2 do not block.** Low 1 is cosmetic: the route writes `coopGroupId: null`,
    so a stale `coop` flag changes nothing on disk. Low 2 is a race on a control that is not
    rendered until the partner read settles, and the entry it writes is correct as unshared. Both
    are recorded here and are not looped on.
  - **T20 F3 to F5 and T23 Low 4 to 6 do not block.** Style and duplication only.
  - **`testing` cannot load.** The CLI caps workspace subagents at 8 and `.agents/agents/` holds 9,
    so `testing.md` is dropped with `Subagent 'testing' skipped: more than 8 subagents`. The
    orchestrator ran the `testing` commands itself and reports them as its own runs. The repo
    defect is recorded under Open in section 11 of `AGENTS.md` by the owner's decision, not fixed
    inside a task branch.

- **Rule 16 review cadence — one re-review per PR after a fix.** Decided 2026-12-29 by the
  orchestrator, not escalated to the owner. Rule 16 counts changed lines since the last review
  pass, not the cumulative PR size. A pass reads the whole diff and clears the counter. T20 added
  24 lines since pass 1 (`84e1d6a`: 21 insertions, 3 deletions) and now holds 265 insertions and
  4 deletions. T23 added 94 lines since pass 1 (`12d1324`: 86 insertions, 8 deletions) and now
  holds 482 insertions and 6 deletions. Both are under 200 new lines, so one re-review per PR
  satisfies rule 16. Each re-review reads the full diff, not only the fix commit. Under a strict
  `ceil(changed / 200)` reading T23 would need a third pass. The orchestrator records that
  reading as not adopted and states it here so the owner can overrule.

- **T22 branch base — `feat/t22-mobile-protein-min` off `feat/t21-mobile-coop-meal`.** Decided
  2026-12-29 by the orchestrator. T22 edits `mobile/app/tabs/index.tsx`, which T21 also edits at
  `:79-89` and `:249-253`. T21 is PR #33 and is not merged. T22 branches from
  `feat/t21-mobile-coop-meal` at `84d1e55` and opens its PR with
  `--base feat/t21-mobile-coop-meal`, so its diff holds only T22's change. After #33 merges, T22
  rebases onto `main` with
  `git rebase --onto main feat/t21-mobile-coop-meal feat/t22-mobile-protein-min` and retargets the
  PR to `main`. The rebase is required because a squash merge of #33 leaves T21's commits out of
  `main`'s history and the diff would repeat them.

- **T22 risks 1 to 4 — decided.** Decided 2026-12-29 by the orchestrator, not escalated to the
  owner.
  - **Risk 1 — confirmed.** AC4, AC5 and AC6 use
    `feat/t21-mobile-coop-meal...feat/t22-mobile-protein-min` before PR #33 merges. After the
    rebase, use `main...feat/t22-mobile-protein-min`. A `main...` diff before the rebase also holds
    T21's changes and lists three files, so it does not prove AC5.
  - **Risk 2 — the state computation stays in `mobile/app/tabs/index.tsx`.** The second-file option
    is overruled. `mobile/` has no test runner, so a helper in `mobile/src/utils/macros.ts` buys no
    test. The one-file constraint holds. A later task can move the helper when a runner exists.
  - **Risk 3 — confirmed.** AC10 needs a protein target of 0. AC12 needs a minimum above the
    target. Both need a settings row that the owner may not have. Record each criterion as not run
    when the row is absent. Do not change a settings row to force the check.
  - **Risk 4 — confirmed.** AC2 is baseline-relative. The baseline is one
    `ssr/no-impure-values-in-render` error on the `new Date()` call at `:120` on the branch and
    `:116` on `main`. The pass condition is the same one error and no second error. A reviewer must
    count the errors, not only read the exit code.

- **T22 Low findings 1 to 3 — recorded, no fix pass.** Decided 2026-12-29 by the orchestrator. T22
  review pass 1 at `a970221` reported 0 Critical, 0 High and 0 Medium, so no finding blocks under
  the run's blocking rule. The three Low findings stay in the run report and are not looped on:
  - Low 1 — the mobile bar sets `accessibilityValue.text` only, while the web also sets
    `aria-valuemin`, `aria-valuemax` and `aria-valuenow` at
    `app/(app)/today/_components/macro-bar.tsx:69-75`.
  - Low 2 — `macroState` and `clampPct` have no non-finite guard. A NaN target reports `below-min`
    where the web reports `no-target`, and a NaN value gives `width: "NaN%"`. Reachability is
    unproven: the columns are NOT NULL `Float`.
  - Low 3 — the calorie bar at `mobile/app/tabs/index.tsx:162` keeps a second copy of the clamp
    rule that `clampPct` now provides.
  A later task can take all three when `mobile/` has a test runner. Do not reopen T22 for them.

- **T20 Medium 3 ranked High and blocking.** Decided 2026-12-29 by the orchestrator. The partner
  cache outlives the session: the query key is `['/api/partner']` with no user id, the
  `QueryClient` is module scope at `mobile/app/_layout.tsx:18`, and `logout` at
  `mobile/src/contexts/AuthContext.tsx:107-110` does not clear it. User B sees user A's partner
  name and both `Switch` positions for one round trip inside the 5-minute `gcTime`. No server read
  of A's row happens, and `/api/settings` already has the same pattern, but AGENTS.md section 6
  forbids showing one user's rows to another user. The exposure is reachable from a user action on
  a shared device, so it blocks. Fix-loop iteration 4 of 5.

### Build steps carried by each row

- **Schema.** No row changes `prisma/schema.prisma`. No row runs `prisma generate` or
  `prisma db push`. No row needs `--accept-data-loss`, and no row adds it back to `vercel.json`.
- **`openapi.json`.** Only `T23` changes it. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- **Node on `PATH`.** Every row prefixes npm commands with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Web checks.** `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` with no new error
  beyond `app/api/scan-label/route.ts(20,27)`, and `npx eslint -c eslint.ssr.config.mjs` on the
  touched files.
- **Mobile checks.** `cd mobile && npx tsc --noEmit` plus the named manual check. `mobile/` has no
  test runner.
- **Rendered surfaces.** Every row states that its surface was not visually verified unless someone
  opened it.
- **One task per branch and PR.** No row pushes to `main`. Every row opens a PR and stops.

### Evidence

Every row below is `done` because its acceptance command ran and its PR is open. No PR is merged:
the owner merges.

| Task | Branch | PR | Head | Checks that ran |
| --- | --- | --- | --- | --- |
| T20 | `feat/t20-mobile-partner-settings` | #32 | `a6d00c1` | mobile `tsc` 0; root `tsc` only `scan-label`; SSR eslint 0; `vitest run` 41 files / 697 tests; one file; no hex |
| T21 | `feat/t21-mobile-coop-meal` | #33 | `84d1e55` | mobile `tsc` 0; SSR eslint 0 on picker and badge; `vitest run` 41 files / 697 tests; three files; no hex |
| T22 | `feat/t22-mobile-protein-min` | #35 | `a970221` | mobile `tsc` 0; SSR eslint 1 error before and 1 after, both pre-existing; `vitest run` 41 files / 697 tests; one file; no hex |
| T23 | `feat/t23-coop-workout-join` | #34 | `12d1324` | `vitest run` 42 files / 715 tests; `Build check` pass 48s; root `tsc` only `scan-label`; mobile `tsc` 0; eight files; no hex |

Review passes: T20 five (final pass 0 Critical, 0 High, 0 Medium), T21 one, T22 one, T23 two.
Fix-loop iterations: T20 five of five, T23 two, T21 none, T22 none.

Not verified on any row: no rendered surface was opened. T20 Settings tab, T21 Today and food
picker, T22 AC7 to AC15, and T23 criteria 17 to 19 all rest on a manual check that nobody ran.

Merge order: #33 first, because it is the base of #35. Then rebase #35 with
`git rebase --onto main feat/t21-mobile-coop-meal feat/t22-mobile-protein-min` and retarget it to
`main` so its `Build check` runs. Then #34 and #32 in either order; they share no file with #33 or
#35.

Recorded, not fixed: `mobile/src/contexts/AuthContext.tsx:107-110` does not call
`queryClient.clear()` on logout. The scoped partner key stops one user reading another's partner
row, but the other cached queries survive a logout. That is a separate task.

Recorded, not fixed: `testing` cannot load as a subagent. The CLI caps workspace subagents at 8 and
`.agents/agents/` holds 9, so `testing.md` is skipped with
`Subagent 'testing' skipped: more than 8 subagents`. The steering agent ran its checks by hand.
`AGENTS.md` rule 16 and `.agents/README.md` both still claim nine.

## Run 20261229-parity-fixes

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T24 | Mobile entry macro parity: `calcEntryMacros` in `mobile/src/utils/macros.ts` scales by `effectiveAmount / baseAmount` like `calcEntryNutrition` in `lib/nutrition.ts`, and `lib/nutrition.mobile-parity.test.ts` pins the two together instead of asserting mobile literals — both surfaces, the web formula is the source of truth | - | done | - |
| T25 | Clear the query cache on logout: `logout` in `mobile/src/contexts/AuthContext.tsx` clears the module-scope `QueryClient` so a second user cannot read the first user's partner — `mobile-only`, the web app has no `QueryClient` | - | done | - |

### Order

- **Wave 1 — parallel:** `T24`, `T25`. T24 touches `mobile/src/utils/macros.ts` and
  `lib/nutrition.mobile-parity.test.ts`. T25 touches `mobile/src/contexts/AuthContext.tsx`. No two
  rows share a file.

### Build steps carried by each row

- **Schema.** No row changes `prisma/schema.prisma`. No row runs `prisma generate` or
  `prisma db push`.
- **`openapi.json`.** No row changes it. No row runs `npx orval`.
- **Node on `PATH`.** Every row prefixes npm commands with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Lint.** Every row uses `npx eslint -c eslint.ssr.config.mjs` only. Plain `npx eslint` crashes
  with `ERR_PACKAGE_PATH_NOT_EXPORTED` on `zod/v4/core`.
- **T24 evidence.** Strict RED/GREEN in `npx vitest run lib/nutrition.mobile-parity.test.ts`, with
  the RED output pasted.
- **T25 evidence.** `cd mobile && npx tsc --noEmit`, the SSR lint, and a stated manual check.
  `mobile/` has no test runner, so T25 claims no RED/GREEN cycle.
- **Rendered surfaces.** Both rows state that no rendered surface was opened.
- **One task per branch and PR.** No row pushes to `main`. Every row opens a PR and stops.

### Evidence

Both rows are `done` because their acceptance command ran and their PR is open. No PR is merged:
the owner merges.

| Task | Branch | PR | Head | Checks that ran |
| --- | --- | --- | --- | --- |
| T24 | `fix/mobile-entry-macro-parity` | #37 | `bbdd4b9` | `vitest run lib/nutrition.mobile-parity.test.ts` 55 tests; `vitest run` 42 files / 716 tests; mobile `tsc` 0; root `tsc` only `scan-label`; SSR eslint 0; `Build check` pass 41s; two files |
| T25 | `fix/mobile-query-cache-on-logout` | #38 | `14ac2e2` | mobile `tsc` 0; SSR eslint 0; `vitest run` 42 files / 715 tests, unchanged; one file |

T24 RED, pasted from the run: `expected { cal: 248, protein: 47, ...(2) } to deeply equal
{ cal: 297, protein: 56, ...(2) }`, 2 failed | 53 passed. GREEN: 55 passed.

T24 moved these literals, recomputed rather than loosened: `calcEntryMacros(e1)` 248/47/0/5 to
297/56/0/6; `calcEntryMacros(e2)` 260/5/56/1 to 130/3/28/0; `calcDayTotals(ENTRY_FIXTURES)`
508/52/56/6 to 427/59/28/6; the defensive fallback protein 31 to 37. Coverage for
`mobile/src/utils/macros.ts` is 100% statements, 82.75% branches, 100% functions, 100% lines.

T25 `Build check` did not run: `.github/workflows/web-ci.yml` sets `paths-ignore: mobile/**` and the
PR touches only `mobile/`. That is the path filter, not a failure.

Not verified on either row: no rendered surface was opened. T24 did not check the Today screen or
the food picker. T25 did not exercise the logout path on a device or simulator, so the manual check
(sign in as A, open Settings, log out, sign in as B, open the picker and the workouts tab) is
recorded as not run.

Recorded, not fixed: `mobile/app/food-picker.tsx:52-57` still does not send `amountG`, so a
mobile-logged entry always takes the `typicalG` path. That is now the same path the web takes for
an entry with no `amountG`, so the two surfaces agree, but neither lets the user type a gram
amount from the picker.

## Run 20261230-scan-front-photo

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T27 | Optional front/logo photo on the web scan flow plus an editable staging form: `POST /api/scan-label` takes a second optional `FormData` part `frontImage`, the prompt names the product from it, and `app/scan/_components/scan-view.tsx` gains a second capture control and an editable review step before `POST /api/foods` — `web-only`, `mobile/MOBILE_PLAN.md:168` records food scanning as out of scope for mobile and `mobile/` has no scan screen | - | done | [T27](.agents/specs/T27.md) |

Evidence: `npx vitest run` gives `Test Files 43 passed (43)` and `Tests 719 passed (719)`;
`npx tsc --noEmit` shows only the two `FormData.get` errors on `app/api/scan-label/route.ts`;
`npx eslint -c eslint.ssr.config.mjs` on the three touched files exits 0; `openapi.json` parses.
PR https://github.com/SoundsLikeJonny/FitTrk/pull/41, `Build check` pass. AC4 to AC8 are not
verified: no browser check ran, so the owner must run the five manual steps in spec section 7.

## Run 20261230-173921-mobile-banner-tap

Issue https://github.com/SoundsLikeJonny/FitTrk/issues/46, label `Platform: Mobile Only`.

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T29 | Mobile active-workout banner is tappable: the banner clears the status bar and the notch, so a tap on its top area opens `/session/<id>` — `mobile-only`, issue 46 carries the `Platform: Mobile Only` label and the web banner at `components/active-workout-banner.tsx:47` is already a clickable `<button>` | - | done | [T29](.agents/specs/T29.md) |

## Order

- **One wave, one task.** `T29` has no dependency. It touches
  `mobile/src/components/ActiveWorkoutBanner.tsx` only.
- **Serial inside the task.** `spec` writes the spec, `tdd` implements, then `testing` and `review`
  run in the same wave. A blocking finding starts a new `tdd` pass, capped at 5 iterations.
- **Branch** `fix/t28-mobile-banner-tap`, PR to `main`. The owner merges.

## Evidence

Filled at close. No row is `done` until the acceptance command ran and the PR is open.

T29 is `done`. PR https://github.com/SoundsLikeJonny/FitTrk/pull/49, commit `4862406`, branch
`fix/t28-mobile-banner-tap`. The change is `mobile/src/components/ActiveWorkoutBanner.tsx` +3 / -1:
`useSafeAreaInsets()` before the null return, and `paddingTop: insets.top + Spacing.sm` on the
existing `Pressable`.

Acceptance commands, run on the branch:

- AC1 `cd mobile && npx tsc --noEmit` exits 0, no output.
- AC2 `npx eslint -c eslint.ssr.config.mjs mobile/app/tabs/_layout.tsx mobile/src/components/ActiveWorkoutBanner.tsx`
  exits 0, no output.
- AC3 `npx vitest run` exits 0 with `Test Files 44 passed (44)` and `Tests 728 passed (728)`. The
  recorded baseline of 43 / 719 was stale: `app/api/scan-label/route.test.ts` landed with T27. The
  measured pre-change value on this branch was 44 / 728, and the post-change value is identical.
- AC6 the row above records `mobile-only` with its reason.

Not verified: AC4 and AC5 are manual device checks and were not run. No device or simulator is
reachable from this environment. `mobile/` has no test runner, so no automated test covers this
change; the gates prove the file compiles and the web suite does not regress, not that the banner
renders or that a tap opens the session screen. The owner must run both checks on a device with a
notch.

Review pass 1 reported no Critical or High finding. Two Low doc findings were corrected in this
branch: the Order line named `mobile/app/tabs/_layout.tsx`, which the task must not touch, and the
spec Outcome sentence contradicted R1. The third Low finding is pre-existing and out of scope: each
tab screen applies its own `insets.top` (`mobile/app/tabs/index.tsx:138`, `history.tsx:77`,
`workouts.tsx:99`, `settings.tsx:256`, `foods.tsx:207`), so a gap of `insets.top` sits between the
banner and the screen header. It is the same size on `main`. A follow-up task must remove it.

`Build check` does not run for this PR: `.github/workflows/web-ci.yml` sets `paths-ignore:
mobile/**` and the PR touches `mobile/`, `TASKS.md` and `.agents/specs/`. That is the path filter,
not a failure.
## Run 20261230-issue-43-mobile-edit-food-entry

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T28 | Mobile edit of a food entry on Today: tap an entry to change its multiplier and grams through the existing `PUT /api/daily-log/[id]` contract — `mobile-only`, the web edit control and the route already ship at `app/(app)/today/_components/today-view.tsx:203` and `app/api/daily-log/[id]/route.ts:14` | - | done | [T28](.agents/specs/T28.md) |

### Order

One task, no wave. `T28` has no dependency and no parallel peer. It runs alone.

### Evidence

- Branch `feat/t28-mobile-edit-food-entry`, head `9df27e0`, PR [#47](https://github.com/SoundsLikeJonny/FitTrk/pull/47) open against `main`.
- `cd mobile && npx tsc --noEmit` → exit 0.
- `npx eslint -c eslint.ssr.config.mjs mobile/app/tabs/index.tsx mobile/src/components/EditEntrySheet.tsx` → exit 0.
- `npx vitest run` → 44 files / 728 tests passed.
- `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` → only the pre-existing `app/api/scan-label/route.ts` FormData errors.
- Manual check M1–M10 not run: no device or simulator. `mobile/` has no test runner.

### Build steps carried by this row

- **Schema.** `T28` does not change `prisma/schema.prisma`. It does not run `prisma generate` or
  `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back to
  `vercel.json`.
- **`openapi.json`.** `T28` does not change it. It does not run `npx orval`.
  `mobile/src/api/generated/api.ts:647` already exports `useUpdateFoodEntry`, and
  `openapi.json:449` already carries the path with `multiplier` and `amountG` in the request body.
  `mobile/src/api/generated/**` stays untouched.
- **Node on `PATH`.** The row prefixes npm commands with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Evidence.** `cd mobile && npx tsc --noEmit` plus the named manual check. `mobile/` has no test
  runner, so the row claims no RED/GREEN cycle.
- **Rendered surface.** The row states that no surface was opened unless someone opened it.
- **Out of scope, recorded not fixed.** `mobile/app/food-picker.tsx:52-57` still omits `amountG`,
  so a mobile-logged entry always takes the `typicalG` path. That is not a second task.
- **One task per branch and PR.** The row does not push to `main`. It opens a PR and stops.

## Run 20261230-issue-45-macro-target-wrap

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T30 | Mobile macro target line: the `/ 165g (min 116g)` line in `mobile/app/tabs/index.tsx` stops wrapping mid-token on a 360dp slab phone, through a pure formatter added to `mobile/src/utils/format.ts` and a root vitest test `lib/format.mobile.test.ts` that pins it — `mobile-only`, the web `MacroBar` renders one line with the width for it and issue #45 carries the `Platform: Mobile Only` label | - | done | [T30](.agents/specs/T30.md) |

Evidence: `npx vitest run lib/format.mobile.test.ts` gives `Test Files 1 passed (1)` and
`Tests 14 passed (14)`; the full `npx vitest run` gives `Test Files 45 passed (45)` and
`Tests 742 passed (742)` against a measured baseline of 44 files / 728 tests on this checkout;
`cd mobile && npx tsc --noEmit` exits 0 with no output; `npx tsc --noEmit` shows only the two
pre-existing `FormData.get` errors on `app/api/scan-label/route.ts`, unchanged from `main`;
`npx eslint -c eslint.ssr.config.mjs lib/format.mobile.test.ts mobile/src/utils/format.ts` exits 0,
and on `mobile/app/tabs/index.tsx` it reports the one pre-existing
`ssr/no-impure-values-in-render` error at the `new Date()` in `todayStr`, unchanged from `main`.
AC9 to AC13 are not verified: no rendered surface was opened, so the owner must run the six manual
steps in spec section 8. PR https://github.com/SoundsLikeJonny/FitTrk/pull/48.

Review fix: the three `macroBarWrap` bars now align, because `styles.macroTarget` reserves two lines
through `lineHeight: 16` and `minHeight: 32`. Re-run after the fix: `npx vitest run` gives
`Test Files 45 passed (45)` and `Tests 742 passed (742)`; `npx vitest run lib/format.mobile.test.ts`
gives `Test Files 1 passed (1)` and `Tests 14 passed (14)`; `cd mobile && npx tsc --noEmit` exits 0
with no output; `npx tsc --noEmit` shows only the two pre-existing `FormData.get` errors at
`app/api/scan-label/route.ts(20,27)` and `(22,32)`, and that file is unchanged from `main`; the SSR
eslint run reports exactly one error, the pre-existing `ssr/no-impure-values-in-render` at
`mobile/app/tabs/index.tsx:142:42`, so it exits 1. No rendered surface was opened for this fix
either.

Renumbered from `T28` to `T30` on merge: PR #47 landed `T28` on `main` for the mobile food entry
edit, and PR #49 landed `T29` for the mobile active-workout banner tap. This row keeps its own spec
at `.agents/specs/T30.md`.

Issue: https://github.com/SoundsLikeJonny/FitTrk/issues/45. Branch: `fix/t28-mobile-macro-target-wrap`.
Acceptance: `npx vitest run` green with the new test, `cd mobile && npx tsc --noEmit` clean,
`npx tsc --noEmit` shows only the pre-existing `scan-label` error, SSR eslint exit 0 on the touched
files, a PR open to `main`, and a comment on issue #45 with the evidence and the PR link.
## Run 20261230-library-edit

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T31 | Shared starter library rows become editable and deletable in place: `writeGuard` stops returning 403 for `userId: null`, both `[id]` routes return 409 on a referenced delete, web `foods-view`, `exercise-database-section` and `food-database-section` show Edit/Delete on `starter` rows, mobile `foods.tsx` gates on `owner` instead of `isCustom`, `openapi.json` and the regenerated client follow — both surfaces for foods, `web-only` for the exercise library because `mobile/` has no exercise library screen (`useListExercises` has no caller). The mobile copy of `partnerRowsEditable` has no pinning test because `mobile/` has no runner; T32 adds one | - | done | [T31](.agents/specs/T31.md) |
| T32 | Mobile exercise library screen with add, edit and delete, calling the `T31` contract through the generated client — `mobile-only`, the web editor already exists in `app/(app)/settings/_components/exercise-database-section.tsx` | T31 | done | [T32](.agents/specs/T32.md) |

**Evidence.** PR [#63](https://github.com/SoundsLikeJonny/FitTrk/pull/63), branch
`feat/t32-mobile-exercise-library`, commit `ae11fa3`. Acceptance commands run 2026-12-30:
`npx vitest run lib/library-access.test.ts lib/exercise-form.test.ts` 31 passed; `npx vitest run`
48 files / 809 tests passed; `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` only the two pre-existing
`app/api/scan-label/route.ts(20,27)` and `(22,32)` errors; `cd mobile && npx tsc --noEmit` exit 0;
`npx eslint -c eslint.ssr.config.mjs` on the five touched `mobile/` files exit 0; `openapi.json`
parses, and `npx orval` regenerated three schema files. Manual checks M1 to M7 are **not** run: no
device and no emulator were available, so no screen state is verified.

One scope addition is recorded. `mobile/app/tabs/_layout.tsx` adds a `foods` `Tabs.Screen` with
`href: null`. That entry is beyond the row's original scope. expo-router rendered the undeclared
route as a sixth tab, so the entry hides it. The owner approved the addition.

### Order

- **Wave 1 — serial:** `T31` runs alone. It changes `lib/ownership.ts`, both `[id]` routes, three web
  components, `mobile/app/tabs/foods.tsx` and `openapi.json`.
- **Wave 2 — serial:** `T32` runs alone, after T31 is `done`. It needs T31's contract and the
  regenerated client. Only T32 touches `mobile/app/tabs/_layout.tsx`, so the two rows never run in
  parallel.

### Evidence

- Branch `fix/t29-shared-library-editable`, PR [#50](https://github.com/SoundsLikeJonny/FitTrk/pull/50) open against `main`.
- `npx vitest run` → 44 files / 740 tests passed, exit 0.
- `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` → only the two pre-existing `app/api/scan-label/route.ts(20,27)` and `(22,32)` errors.
- `npx eslint -c eslint.ssr.config.mjs` on the six touched files → exit 0.
- `cd mobile && npx tsc --noEmit` → exit 0.
- Manual check not run: no device, no emulator, and no browser page opened. Recorded in the PR body.

### Build steps carried by each row

- **Schema.** No row changes `prisma/schema.prisma`. No row runs `prisma generate` or
  `prisma db push`. No row needs `--accept-data-loss`, and no row adds it back to `vercel.json`.
- **`openapi.json`.** Only `T31` changes it. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- **Node on `PATH`.** Every row prefixes npm commands with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Web checks.** `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` with no new error
  beyond `app/api/scan-label/route.ts(20,27)`, and `npx eslint -c eslint.ssr.config.mjs` on the
  touched files.
- **Mobile checks.** `cd mobile && npx tsc --noEmit` plus the named manual check. `mobile/` has no
  test runner.
- **Rendered surfaces.** Every row states that its surface was not visually verified unless someone
  opened it.
- **One task per branch and PR.** No row pushes to `main`. Every row opens a PR and stops.
## Run 20261230-185638-issue-54-mobile-auto-update

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T33 | Mobile in-app update check: `mobile/src/utils/appUpdate.ts` picks the highest `build-<n>` release from `GET /repos/SoundsLikeJonny/FitTrk/releases`, compares it with the build number baked in at build time through `EXPO_PUBLIC_APP_BUILD`, and `mobile/app/tabs/settings.tsx` shows an update row that opens the APK asset URL in the browser — `mobile-only`, the web app deploys on merge and has no APK to update (AGENTS.md section 9) | - | done | [T33](.agents/specs/T33.md) |

**Evidence.** PR [#55](https://github.com/SoundsLikeJonny/FitTrk/pull/55), branch
`feat/t29-mobile-auto-update`, commit `9fac231`. Acceptance command run 2026-12-30:
`npx vitest run lib/app-update.test.ts` 24 passed; `npx vitest run` 45 files / 752 tests passed;
`npx tsc --noEmit 2>&1 | grep -v '^mobile/'` only the two pre-existing
`app/api/scan-label/route.ts(20,27)` and `(22,32)` errors; `cd mobile && npx tsc --noEmit` exit 0;
`npx eslint -c eslint.ssr.config.mjs mobile/src/utils/appUpdate.ts mobile/app/tabs/settings.tsx`
exit 0. Manual checks M1 to M8 are **not** run: `mobile/` has no test runner and no device was
attached, so no mobile screen state is verified.

### Order

One task, no wave. `T33` has no dependency and no parallel peer. It runs alone.

Renumbered from `T29` to `T33` on rebase: `main` landed `T29` for the mobile active-workout
banner tap (PR #49), `T30` for the mobile macro target line (PR #48), `T31` for the shared starter
library (PR #50) and `T32` for the mobile exercise library. This row keeps its own spec at
`.agents/specs/T33.md`.

### Build steps carried by this row

- **Schema.** `T33` does not change `prisma/schema.prisma`. It does not run `prisma generate` or
  `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back to
  `vercel.json`.
- **`openapi.json`.** `T33` does not change it. It does not run `npx orval`.
  `mobile/src/api/generated/**` stays untouched.
- **Node on `PATH`.** The row prefixes npm commands with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.

## Run 20261230-keyboard-occlusion

Issue https://github.com/SoundsLikeJonny/FitTrk/issues/53, labels `Platform: Mobile And Web`, `Bug`.

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T34 | Keyboard occlusion on both surfaces: the web viewport export gains `interactive-widget=resizes-content` and `viewport-fit=cover`, the fixed add-food sheet and the search lists scroll the focused field into view, and the mobile screens gain `keyboardShouldPersistTaps` and `automaticallyAdjustKeyboardInsets` plus `android.softwareKeyboardLayoutMode` in `mobile/app.json`, and `mobile/app/tabs/settings.tsx` gains `keyboardShouldPersistTaps` on its `ScrollView` at `:261` because it did not carry the prop — both surfaces, one task, per rule 17 | - | done | [T34](.agents/specs/T34.md) |

### Order

One task, no wave. `T34` is a single task and it owns both surfaces, so no wave split is possible.
It runs on one branch `fix/t30-keyboard-occlusion` and opens one PR to `main`. The owner merges.

Renumbered from `T30` to `T34` on the merge of `main`: `main` landed `T30` for the mobile macro
target line (PR #48) while this branch was open. This row keeps its own spec at
`.agents/specs/T34.md`; the branch name and PR number are unchanged.

### Evidence

PR [#56](https://github.com/SoundsLikeJonny/FitTrk/pull/56), branch `fix/t30-keyboard-occlusion`,
commit `c5f6c07`. Both surfaces, no `web-only` or `mobile-only` marker owed.

| gate | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run` | `Test Files 45 passed (45)`, `Tests 758 passed (758)`, exit 0 |
| AC2 | `npx tsc --noEmit \| grep -v '^mobile/'` | exit 2, two pre-existing `app/api/scan-label/route.ts` TS2339 at `(20,27)` and `(22,32)`; that file is byte-identical to `main`. No new error |
| AC3 | `npx eslint -c eslint.ssr.config.mjs <touched files>` | exit 0, no output |
| AC4 | `cd mobile && npx tsc --noEmit` | exit 0, no output |
| AC5 | `npx playwright test e2e/viewport.spec.ts` | `1 passed`, exit 0 |

Review passes: `review-1` `BLOCKING: no`, `review-2` `BLOCKING: yes` (rule 16 cadence, closed by
pass 3), `review-3` `BLOCKING: no`. `rule-auditor-1` 0 violations. `security-reviewer` not
triggered: the diff touches no auth, network, upload or secret path.

Not verified: no rendered surface was opened; AC14 and AC15 need an Android and an iOS device and
were not run; the `app.json` key does not reach a device until a new APK ships.

## Run 20261230-issue-52-suggested-foods

Issue https://github.com/SoundsLikeJonny/FitTrk/issues/52, label `Platform: Mobile And Web`.

Renumbered from `T31` to `T34` to `T35` on rebase: `main` landed `T31` for the shared starter
library (PR #50), `T32`, `T33`, and then `T34` for keyboard occlusion (PR #56). This row keeps its
own spec at `.agents/specs/T35.md`.

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T35 | Suggested foods: `GET /api/foods/suggested` ranks the caller's most-logged foods, and a quick-add strip on the web Today page, the web Foods page, the mobile Today screen and the mobile Foods screen adds one with multiplier 1 | - | done | [T35](.agents/specs/T35.md) |

### Order

- **One wave, one task.** `T35` has no dependency and no parallel peer. It runs alone.
- **Serial inside the task.** `spec` writes `.agents/specs/T35.md`, `tdd` implements, then
  `testing` and `review` run in the same wave. A blocking finding starts a new `tdd` pass, capped
  at 5 iterations.
- **Branch** `feat/t31-suggested-foods`, PR to `main`. The owner merges. No push to `main`.

### Build steps carried by this row

- **Schema.** `T35` does not change `prisma/schema.prisma`. It does not run `prisma generate` or
  `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back to
  `vercel.json`.
- **`openapi.json`.** `T35` adds the `/api/foods/suggested` path. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- **Node on `PATH`.** Every npm command is prefixed with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Web checks.** `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` with no new error
  beyond `app/api/scan-label/route.ts`, and `npx eslint -c eslint.ssr.config.mjs` on the touched
  files.
- **Mobile checks.** `cd mobile && npx tsc --noEmit` plus the named manual check. `mobile/` has no
  test runner.
- **Rendered surfaces.** The row states that no surface was opened unless someone opened it.
- **No rate limit.** `T35` adds no rate limit to `/api/foods/suggested`. The route is
  authenticated, reads only the caller's rows, and is capped at 2000 entries and 20 foods per
  request. A per-user limit is deferred until a caller shows the need.
- **Commits.** Every commit uses
  `git -c user.name='Jon Evans' -c user.email='jonnythejet@gmail.com' commit ...`. Git config is not
  modified.
- **One task per branch and PR.** The row does not push to `main`. It opens a PR and stops.

### Evidence

Filled at close. No row is `done` until the acceptance command ran and the PR is open.

`T35` is `done` on branch `feat/t31-suggested-foods`, PR
[#57](https://github.com/SoundsLikeJonny/FitTrk/pull/57) open to `main`. The owner merges.

- **Acceptance command.** `npx vitest run` gave `Test Files 49 passed (49)`, `Tests 925 passed
  (925)`, 0 failed after the first `main` merge. The three T35 files alone gave 124 passed.
- **Build check.** `pass` in 52s on run
  [52889690482](https://github.com/SoundsLikeJonny/FitTrk/actions/runs/52889690482), after the
  `synchronize` from the first `main` merge. Vercel preview `pass`.
- **Types.** `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` gave only the two pre-existing
  `app/api/scan-label/route.ts(20,27)` and `(22,32)` errors. `cd mobile && npx tsc --noEmit` exited
  0 with no output.
- **Lint.** `npx eslint -c eslint.ssr.config.mjs` exited 0 on every touched file.
- **Contract.** `openapi.json` parses, and `mobile/src/api/generated/api.ts` exports
  `useGetSuggestedFoods`.
- **Review passes.** `review` pass 1 found 2 High and 3 Medium; pass 2 found 3 Medium and 5 Low,
  no Critical and no High. `security-reviewer` found no Critical, High or Medium and traced the
  five surfaces clean. `rule-auditor` passed every product rule and failed only the bookkeeping
  this section now records.
- **Fix loops.** Two `tdd` fix passes closed 12 findings, each with the test that would have
  caught it.
- **Not verified.** No browser and no device were available, so no surface was opened. The five
  manual checks in the PR body stay manual.

## Run 20261230-issue-51-mobile-scan

Issue https://github.com/SoundsLikeJonny/FitTrk/issues/51, labels `Platform: Mobile Only` and `Bug`.
No branch and no PR exist. `T35` is taken and `done`, so the next free id is `T36`.

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T36 | Mobile food scan screen: `mobile/app/scan.tsx` captures a label photo and an optional front photo with `expo-image-picker` (`~17.0.10`). It posts both parts to `POST /api/scan-label` through `customFetchStream`, because Hermes has no `ReadableStream`. It stages the result in an editable form before `useCreateFood`. This row is `mobile-only`. The web scan screen already ships at `app/scan/_components/scan-view.tsx`, and issue #51 carries the `Platform: Mobile Only` label. This row supersedes the T27 `web-only` marker for the scan feature. `mobile/MOBILE_PLAN.md:168` recorded food scanning as out of scope, and issue #51 reopens that scope | - | done | `.agents/specs/T36.md` |

### Order

- **Wave 1 — serial:** `T32` runs alone. It is `todo` with `Deps` `T31`, and `T31` is `done`.
- **Wave 2 — serial:** `T36` runs after `T32` is `done`. Both rows edit `mobile/app/_layout.tsx` and
  `mobile/app.json`, so the two rows never run in parallel.
- **Branch** `feat/t36-mobile-scan`, PR to `main`. The owner merges. No push to `main`.

### Evidence

PR [#65](https://github.com/SoundsLikeJonny/FitTrk/pull/65), branch `feat/t36-mobile-label-scan`,
commits `493b253`, `0429dcb`, `c1d67e8`. `mobile-only`, reason recorded in the row above.

| gate | command | result |
| --- | --- | --- |
| AC1 | `cd mobile && npx tsc --noEmit` | exit 0, no output |
| AC2 | `npx tsc --noEmit \| grep -v '^mobile/'` | exit 2, two pre-existing `app/api/scan-label/route.ts` TS2339 at `(20,27)` and `(22,32)`; that file is unchanged by this diff |
| AC3 | `npx eslint -c eslint.ssr.config.mjs <4 touched files>` | exit 0, no output |
| AC4 | `npx vitest run` | `Test Files 53 passed (53)`, `Tests 1044 passed (1044)`, exit 0 |
| AC7 | `npx vitest run lib/scan.mobile.test.ts` | 56 passed |
| AC18 | `node -e "...j.expo.plugins"` | `expo-router`, `expo-web-browser`, one `expo-image-picker` entry with both permission strings |
| AC20 | `git diff --stat -- mobile/app/_layout.tsx` | empty |
| AC21 | `git diff --stat -- app/scan/_components/scan-view.tsx app/api/scan-label/route.ts openapi.json mobile/src/api/generated` | empty |

Review: one pass, `BLOCKING: yes` with 3 Medium, all fixed in `0429dcb`. `rule-auditor` 3 blocking
on the first pass, all from `TASKS.md` and the spec being staged but not committed, fixed in
`c1d67e8`. `security-reviewer` 0 Critical, 0 High; one Medium pre-existing outside the diff at
`app/api/scan-label/route.ts:25` and `:35` (no upload size cap).

Not verified: no rendered surface was opened; AC5 needs a device; `mobile/` has no test runner, so
the screen has no RED/GREEN cycle; multipart on device is unconfirmed; the `app.json` plugin does not
reach a device until a new APK ships.

### Build steps carried by this row

- **Schema.** `T36` does not change `prisma/schema.prisma`. It does not run `prisma generate` or
  `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back to
  `vercel.json`.
- **`openapi.json`.** `T36` does not change it. The `frontImage` part is already documented at
  `openapi.json:2534`, and `mobile/src/api/generated/api.ts:3020` already exports `useScanLabel`. If
  the spec changes a request or response shape, it carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- **Node on `PATH`.** Every npm command is prefixed with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Web checks.** `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` with no new error
  beyond `app/api/scan-label/route.ts(20,27)` and `(22,32)`, and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile checks.** `cd mobile && npx tsc --noEmit` plus the named manual check. `mobile/` has no
  test runner.
- **Rendered surfaces.** The row states that no surface was opened unless someone opened it.
- **Secrets.** `ABACUSAI_API_KEY` stays server-side in `app/api/scan-label/route.ts:13`. No mobile
  file reads it.
- **Commits.** Every commit uses
  `git -c user.name='Jon Evans' -c user.email='jonnythejet@gmail.com' commit ...`. Git config is not
  modified.
- **One task per branch and PR.** The row does not push to `main`. It opens a PR and stops.

### Acceptance criteria

- **Mobile.** A label photo and an optional front photo reach `POST /api/scan-label`, the streamed
  result fills the editable form, and Save writes one food through `useCreateFood`. The checker
  names the device or emulator and the screen it opened.
- **Web.** `app/scan/_components/scan-view.tsx` is unchanged and its existing behaviour still holds.
  `T36` is `mobile-only`, so the web surface carries a regression check only.

## Run 20261231-partner-daily-intake

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T44 | Partner daily intake on Today: `GET /api/daily-log/partner?date=` returns the accepted partner's `FoodEntry` rows for one local day, read-only and redacted, and both Today surfaces gain a `Mine \| Partner` toggle that switches the macro totals and the entry list — both surfaces ship; no single-surface marker owed | T2, T5, T18 | done | [T45](.agents/specs/T45.md) |

### Order

- **One wave, one task.** `T44` has no parallel peer. It depends on `T2`, `T5` and `T18`, and all
  three are `done`.
- **Serial inside the task.** `spec` writes `.agents/specs/T44.md`, `tdd` implements, then
  `testing`, `review`, `rule-auditor` and `security-reviewer` run in one wave. A blocking finding
  starts a new `tdd` pass, capped at 5 iterations.
- **Branch** `feat/t36-partner-daily-intake`, PR to `main`. The owner merges. No push to `main`.

### Build steps carried by this row

- **Schema.** `T44` does not change `prisma/schema.prisma`. It does not run `prisma generate` or
  `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back to
  `vercel.json`.
- **`openapi.json`.** `T44` adds the `/api/daily-log/partner` path. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- **`mobile/src/api/generated/API_REFERENCE.md` is deleted by orval.** `mobile/orval.config.ts` sets
  `clean: true`, so every regeneration removes that file. The deletion in this branch is codegen
  output, not a hand edit, and the file is not restored by hand.
- **Node on `PATH`.** Every npm command is prefixed with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Commits.** Every commit uses
  `git -c user.name='Jon Evans' -c user.email='jonnythejet@gmail.com' commit ...`. Git config is not
  modified.
- **Web checks.** `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` with no new error
  beyond `app/api/scan-label/route.ts`, and `npx eslint -c eslint.ssr.config.mjs` on the touched
  files.
- **Mobile checks.** `cd mobile && npx tsc --noEmit` plus the named manual check. `mobile/` has no
  test runner.
- **Rendered surfaces.** The row states that no surface was opened unless someone opened it.
- **One task per branch and PR.** The row does not push to `main`. It opens a PR and stops.

### Evidence

Measured by the steering agent on head `b0a6791`. Branch `feat/t36-partner-daily-intake`, PR
[#74](https://github.com/SoundsLikeJonny/FitTrk/pull/74) open to `main`, state OPEN. The owner
merges. Both surfaces ship, so no `web-only` or `mobile-only` marker is owed.

| gate | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run` | `51` files and `990` tests passed, exit 0 |
| AC2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the two pre-existing `app/api/scan-label/route.ts(20,27)` and `(22,32)` errors |
| AC3 | `npx eslint -c eslint.ssr.config.mjs` on the five touched source files | exit 0, no output |
| AC4 | `cd mobile && npx tsc --noEmit` | exit 0, no output |
| AC5 | `node -e "JSON.parse(require('fs').readFileSync('openapi.json','utf8'))"` | parses, 27 paths, `/api/daily-log/partner` carries 200, 400 and 401 |
| AC5 | `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval` | regenerated `mobile/src/api/generated/**`; `grep -c useGetPartnerDailyLog mobile/src/api/generated/api.ts` prints `4` |
| AC8 | `npx playwright test e2e/coop.spec.ts` | not run: `npm run dev` fails with `TurbopackInternalError: Too many open files (os error 24)`, so Playwright cannot start the web server |
| AC10 | `grep -nE 'web-only\|mobile-only' TASKS.md \| grep -v AC10 \| grep T44` | no match |
| Build check | PR #74 `Build check` | skipped, not pending: `web-ci.yml` sets `paths-ignore: mobile/**` on `pull_request`, and this diff touches `mobile/app/tabs/index.tsx` and `mobile/src/api/generated/**`, so GitHub ran no workflow. `gh run list --branch feat/t36-partner-daily-intake` is empty. The only checks are Vercel `pass` and Vercel Preview Comments `pass` |

The five touched source files in AC3 are `app/api/daily-log/partner/route.ts`,
`app/api/daily-log/partner/route.test.ts`, `app/(app)/today/_components/today-view.tsx`,
`app/(app)/today/_components/today-view.test.tsx` and `mobile/app/tabs/index.tsx`.

Review passes: `review` 2 (the initial diff, then the fix commit), `rule-auditor` 1 with 0
violations, `security-reviewer` 1 with 0 Critical, 0 High and 0 Medium, and 2 Low hardening notes.

Fix loops: 2.

Not verified: manual check M1 (web Today) and manual check M2 (mobile Today) did not run. The coop
E2E did not run. The PR `Build check` did not run either: `paths-ignore: mobile/**` skips it for
this diff, so the web build was never exercised by CI on this branch.

No rendered surface was opened. No browser and no device were opened.

## Run 20261230-233509-t37-scan-rate-limit

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T37 | Per-user rate limit on `POST /api/scan-label`, keyed on `session.user.id`: a new additive `ScanRateLimit` model (`@@unique([userId, windowStart])`, cascade on user delete) counts attempts in a fixed 60-minute window, `lib/scan-rate-limit.ts` increments it in one `upsert` with `count: { increment: 1 }` and decides on the returned count, and `app/api/scan-label/route.ts` returns `429` with `Retry-After` and `{ error }` after `auth()` and the `ABACUSAI_API_KEY` check but before the `Content-Length` 413 and `formData()`, because signup is open at `app/api/signup/route.ts:8` and every scan spends `ABACUSAI_API_KEY` credit. Quota 30 per window. A fresh window prunes rows older than two windows, so no cron is needed. `web-only` for the code: the limit is server-side and no screen changes. Parity is behavioural and already carried: `app/scan/_components/scan-view.tsx:114` toasts `data.error` and `mobile/src/utils/scan.ts:176` `scanErrorMessage` returns the body `error`, both pinned by a new 429 test. `openapi.json` and `mobile/src/api/generated/**` are untouched; the 429 contract entry is a T38 dependency, and T38 is absent from `main` and must be added by its own task | - | done | `.agents/specs/T37.md` |

### Order

- **One wave, serial.** `T37` runs alone. No other row is unblocked in this run.
- **Branch** `feat/t37-scan-rate-limit`, PR to `main`. The owner merges. No push to `main`.
- **`T38` runs in a separate session.** This run does not add its row.

### Build steps carried by this row

- **Schema.** The change is additive: one new model, no column change and no drop. `prisma db push`
  runs without `--accept-data-loss`. That flag never goes back into `vercel.json`.
- **`openapi.json`.** This row does not touch it. It does not touch `mobile/src/api/generated/**`.
  Orval does not run.
- **Node on `PATH`.** Every npm command is prefixed with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Web checks.** `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile check.** `cd mobile && npx tsc --noEmit`.
- **Database.** `prisma db push` runs only against the throwaway cluster from `npm run test:db`, at
  `postgresql://postgres:postgres@localhost:55432/fittrk_test`.
- **Commits.** Every commit uses
  `git -c user.name='Jon Evans' -c user.email='jonnythejet@gmail.com' commit ...`. Git config is not
  modified.

### Evidence

Filled at close. No row is `done` until the acceptance command ran and the PR is open.

| gate | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run` | pass: 54 files / 1097 tests |
| AC2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | pass: only the two pre-existing `FormData.get` errors |
| AC3 | `npx eslint -c eslint.ssr.config.mjs <touched files>` | pass: exit 0 |
| AC4 | `cd mobile && npx tsc --noEmit` | pass: exit 0 |
| AC5 | the new 429 test | pass: `lib/scan.mobile.test.ts` and `app/api/scan-label/route.test.ts` |
| AC6 | `git diff --stat -- openapi.json mobile/src/api/generated` | pass: empty |
| AC7 | `git diff --stat -- vercel.json` | pass: empty, and `grep -c accept-data-loss vercel.json` is 0 |
| AC8 | `npx prisma validate` | pass: schema valid |
| AC9 | emitted SQL with Prisma query logging against `npm run test:db` | pass: one `INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING` |

PR https://github.com/SoundsLikeJonny/FitTrk/pull/68, `Build check` pending at close. The 429
contract entry stays absent from `openapi.json` until `T38` (PR #67). No rendered surface was
opened, so the 429 message on web and mobile rests on the two existing code paths plus the new
tests.

## Run 20261230-233509-t38-contract

Issue: none. Follow-up from `T37` and PR #66.

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T38 | Add the `413`, `415` and `429` responses to `openapi.json` for `POST /api/scan-label` and regenerate the mobile client, because the contract lists only `200`, `400`, `401` and `500` (`openapi.json:2282`) while the route now returns `413` for a body over 8 MB or a part over 8 MB, `415` for a part type outside JPEG, PNG, WebP, HEIC and HEIF, and `429` with `Retry-After` for a user over 30 scans in a 60-minute window (`app/api/scan-label/route.ts`) — `web-only`, no screen or control changes; the contract and the generated client carry no user-visible state | T37 | done | `.agents/specs/T38.md` |
| T39 | Retire `mobile/src/api/generated/API_REFERENCE.md`: the file is deleted from `HEAD` and `.gitignore:51` ignores it, so `clean: true` (`mobile/orval.config.ts:13`) deletes no tracked file, and the stale `git checkout` restore steps in `TASKS.md` and `PLAN.md` are corrected — no surface marker is owed, because this row changes no user-visible feature on web or on mobile | - | done | [T39](.agents/specs/T39.md) |
| T41 | Dependabot alert 139: root `package.json` gains `overrides.mysql2` pinned to `3.27.0` so `prisma@7.10.1` stops resolving `mysql2@3.24.4` (GHSA-f763-mv98-7rv9, high), `package-lock.json` is regenerated, and `prisma` / `@prisma/client` stay at 7.10.1 — `web-only`, the root npm tree is the only tree that carries `mysql2`; `mobile/` uses committed Yarn 4 and `yarn npm audit` reports no vulnerability there | - | done | [T41](.agents/specs/T41.md) |

### Order

- **One wave, one task.** `T38` depends on `T37` because the `429` response and its `Retry-After`
  header do not exist until `T37` merges. Do not start `T38` before `T37` is `done`.
- **Branch** `docs/t38-contract`, PR to `main`. The owner merges.
- **Serial inside the task.** `spec` writes the spec, `tdd` edits the contract and regenerates the
  client, then `review` and `rule-auditor` run in the same wave.

### Order (T41)

- **One wave, one task.** `T41` has no dependency and no parallel peer. It runs alone.
- **Serial inside the task.** `spec` writes `.agents/specs/T41.md`, `tdd` implements, then `testing`
  and `review` run in the same wave. A blocking finding starts a new `tdd` pass, capped at 5
  iterations.
- **Branch** `fix/dependabot-139-mysql2`, PR to `main`. The owner merges. No push to `main`.
- **Schema.** `T41` does not change `prisma/schema.prisma`. It runs `npx prisma generate` and
  `npx prisma validate` only. It never runs `prisma db push`.
- **`openapi.json`.** `T41` does not change it. It does not run `npx orval`.
- **Node on `PATH`.** Every npm command is prefixed with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Acceptance command.** `npm ls mysql2` shows `3.27.0` as an override, `npx prisma validate`
  exits 0, and `npx vitest run` gives 55 files / 1126 tests passing.
- **Commits.** Every commit uses
  `git -c user.name='Jon Evans' -c user.email='jonnythejet@gmail.com' commit ...`. Git config is not
  modified. The owner has approved that identity.
- **One task per branch and PR.** The row does not push to `main`. It opens a PR and stops.

### Build steps carried by this row

- **`openapi.json`.** Add the three responses to the `POST /api/scan-label` entry at
  `openapi.json:2282`, each with the existing `Error` schema reference, and document the
  `Retry-After` header on the `429`.
- **Client regeneration.** Copy the contract and regenerate, per AGENTS.md section 4:
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `mobile/src/api/generated/**` is regenerated by orval and never hand-edited.
- **No schema change.** `T38` does not touch `prisma/schema.prisma`, does not run `prisma generate`
  and does not run `prisma db push`.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Gates.** `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`,
  `npx eslint -c eslint.ssr.config.mjs` on the touched files, and `cd mobile && npx tsc --noEmit`.
  `python3 -c "import json;json.load(open('openapi.json'))"` proves the contract still parses.
- **One task per branch and PR.** `T38` opens one PR and stops. It does not push to `main`.

### Evidence

| AC | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run` | `Test Files 55 passed (55)`, `Tests 1116 passed (1116)`, exit 0 |
| AC2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | six errors, all pre-existing: two `app/api/scan-label/route.ts` TS2339 `FormData.get` at `(45,27)` and `(47,32)`, moved by T37; four `scanRateLimit` TS2339 in `lib/scan-rate-limit.ts` and `lib/scan-rate-limit.test.ts` from a stale generated Prisma client that constraint 7 forbids this task to regenerate. No new error |
| AC3 | `npx eslint -c eslint.ssr.config.mjs lib/openapi.contract.test.ts mobile/src/api/generated/api.ts` | exit 0, no output |
| AC4 | `cd mobile && npx tsc --noEmit` | exit 0, no output |
| AC5 | `python3 -c "import json;json.load(open('openapi.json'))"` | exit 0, no output |
| AC6 | `git diff --stat -- prisma/` | empty, exit 0 |

PR https://github.com/SoundsLikeJonny/FitTrk/pull/70. Fix-loop iterations: 4. Two non-blocking
findings were recorded and not fixed: the requirement-2 guard test cannot fail on its own input
(`lib/openapi.contract.test.ts:5`), and the headers invariant matches any key named `headers` at any
depth (`lib/openapi.contract.test.ts:121`).

## Run 20261231-issue-69-suggested-foods-position

Issue: #69, state OPEN, label `Platform: Mobile And Web`. Title: Move "suggested" foods to below
added foods and above the "add food" button. The body says the strip shows below the macro progress
bars and above the added foods. It must move below the added foods list and above the "Add Food"
button.

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T40 | Move the "suggested" foods strip below the added foods list and above the Add Food control on both Today surfaces: `app/(app)/today/_components/today-view.tsx` moves the strip from lines 168-180 to after the entry list at line 199, and `mobile/app/tabs/index.tsx` moves the strip from `ListHeaderComponent` at lines 281-307 into a new `ListFooterComponent` on the `FlatList` at line 186, above the Add Food FAB at lines 328-334 — both surfaces, one task, per rule 17. The Foods page on both surfaces is out of scope: it has no macro progress bars and no Add Food button, so issue 69 does not describe it | T35 | done | [T40](.agents/specs/T40.md) |

### Order

- **One wave, one task.** `T40` has no parallel peer. `T40` depends on `T35` because the strip and
  the `GET /api/foods/suggested` route come from `T35`. Do not start `T40` before `T35` is `done`.
- **Serial inside the task.** `spec` writes the spec. Then `tdd` moves the strip on both surfaces.
  Then `testing` and `review` run in the same wave. A blocking finding starts a new `tdd` pass. The
  cap is 5 iterations.
- **Branch** `feat/t39-suggested-foods-position`, cut from `origin/main` at `1d7bf09`, PR to
  `main`. The owner merges. Do not push to `main`.

### Build steps carried by this row

- **No schema change.** `T40` does not touch `prisma/schema.prisma`. It does not run
  `prisma generate` and does not run `prisma db push`.
- **No contract change.** `T40` does not change `openapi.json`. It does not run orval.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Web gates.** Run `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`, and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile gate.** Run `cd mobile && npx tsc --noEmit`. Then do the manual check, because `mobile/`
  has no test runner. Open the Today tab and make sure that the strip shows below the entry list
  and above the Add Food FAB.
- **Commits.** Use `git -c user.name=... -c user.email=... commit`. Do not modify the git config.
- **One task per branch and PR.** `T40` opens one PR and stops. It does not push to `main`.

### Evidence

| AC | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run 'app/(app)/today/_components/today-view.test.tsx'` | 1 file, 39 tests passed, exit 0 |
| AC2 | `npx vitest run lib/suggested-foods.mobile.test.ts` | 1 file, 74 tests passed, exit 0 |
| AC9 | `npx vitest run` | 55 files, 1126 tests passed, 0 failed, exit 0 (re-run after merging `origin/main` at `59ef55c`) |
| AC10 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the two pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` errors |
| AC11 | `npx eslint -c eslint.ssr.config.mjs` on the four touched files | exit 0, no output |
| AC12 | `cd mobile && npx tsc --noEmit` | exit 0, no output |
| AC13 | `git diff --stat -- openapi.json prisma/schema.prisma lib/suggested-foods.ts app/api/foods/suggested mobile/src/api/generated` | empty |
| AC14 | `git diff --stat -- package.json mobile/package.json` | empty |
| AC15 | `git diff -U0` on the two product files, grepped for `#hex` and `rgba(` | no match |
| AC16-AC19 | manual M1 to M4 | not run: no browser and no device were opened |

Review passes, per rule 16 (260 changed lines, over the 200-line threshold):

| pass | blocking | non-blocking | outcome |
| --- | --- | --- | --- |
| 1 | 0 | 1 Medium, 1 Low | Medium fixed in tdd fix loop 1: the FAB guard could not fail because the slicer stopped inside the FlatList |
| 2 | 0 | 4 Low | PR may open; the four Low findings are a follow-up |

`rule-auditor`: 2 blocking at audit time, both closed by this section and by review pass 2. Fix loops: 1 of 5.

PR: [#72](https://github.com/SoundsLikeJonny/FitTrk/pull/72) to `main`, commits `1ca8290` and `c1a58d9`. The owner merges. Issue 69 stays open until the owner asks to close it.

### Evidence

`T41` is `done` on branch `fix/dependabot-139-mysql2`, PR
[#71](https://github.com/SoundsLikeJonny/FitTrk/pull/71) open to `main`. The owner merges.

- **Acceptance command.** `npm ls mysql2` exited 0 and printed `mysql2@3.27.0 overridden` under
  `prisma@7.10.1`. `npx prisma validate` exited 0 and printed
  `The schema at prisma/schema.prisma is valid`. `npx vitest run` exited 0 and printed
  `Test Files 55 passed (55)` and `Tests 1126 passed (1126)` on merge commit `a488a13`. The
  count is 55 files / 1126 tests, not the 955 that AGENTS.md section 11 records. T32, T37 and T38
  added test files after that section was written, so the baseline is stale. Measured on merge
  commit `a488a13`.
- **Other gates.** `npx prisma generate` exited 0 and printed `Generated Prisma Client (v7.10.1)`.
  `npm audit --json` reported 15 vulnerabilities with `mysql2` absent, down from 16.
  `git diff --stat origin/main...HEAD` printed 4 files, 416 insertions and 19 deletions: the two
  manifest files plus `TASKS.md` and `.agents/specs/T41.md`.
- **Types.** `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` printed only the two pre-existing
  `app/api/scan-label/route.ts(45,27)` and `(47,32)` errors.
- **Lint.** `npx eslint -c eslint.ssr.config.mjs .` printed `0 errors, 6 warnings` with exit 0. No
  `.ts` or `.tsx` file changed, so no per-file lint target exists.
- **Review passes.** `review` pass 1 found 0 Critical, 0 High and 3 Low. `security-reviewer` found
  0 Critical, 0 High, 0 Medium and 2 Low, and recorded the change safe to ship. `rule-auditor`
  found 1 violation, rule 17 / section 2.2, because `TASKS.md` was unstaged at `f178a29`. This close
  commit stages `TASKS.md` and closes that violation.
- **Fix loops.** None. No blocking finding existed, so no `tdd` fix pass ran.
- **Not verified.** No browser and no device were opened, so no surface was opened. The E2E suite
  did not run. No root `yarn install` ran, so the `resolutions` gap stays open. No Prisma Studio run
  against a MySQL database, so the `prisma@7.10.1` / `mysql2@3.27.0` pair stays untested upstream.

## Run 20261231-011801-t42-partner-remove-cancel

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T42 | Remove an accepted partner and cancel a pending outgoing invite on both surfaces: a new `POST /api/partner/remove` route deletes the `Partnership` row through a new `deletePartnership` helper in `lib/ownership.ts`, `app/(app)/settings/_components/partner-section.tsx` gains a Remove control in the accepted branch at `:188-197` and a Cancel control in the outgoing pending branch at `:242-251`, `mobile/app/tabs/settings.tsx` gains both controls at `:571-580` and `:632-641`, and `openapi.json` and the regenerated mobile client follow — both surfaces, one task, per rule 17 | - | done | [T42](.agents/specs/T42.md) |

### Order

- **One wave, one task.** `T42` has no dependency and no parallel peer. It runs alone.
- **Serial inside the task.** `spec` writes `.agents/specs/T42.md`. Then `tdd` adds the route, the
  helper and both surfaces. Then `testing` and `review` run in the same wave. A blocking finding
  starts a new `tdd` pass. The cap is 5 iterations.
- **Branch** `feat/t42-partner-remove-cancel`, PR to `main`. The owner merges. Do not push to
  `main`.

### Build steps carried by this row

- **No schema change.** `T42` does not touch `prisma/schema.prisma`. It does not run
  `prisma generate` and does not run `prisma db push`.
- **`openapi.json`.** `T42` adds the `/api/partner/remove` path. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  The `clean: true` flag at `mobile/orval.config.ts:13` deletes
  `mobile/src/api/generated/API_REFERENCE.md`. `T39` retired that file and `.gitignore:51` ignores
  it, so no restore step is necessary. `mobile/src/api/generated/**` is written by orval and never
  hand-edited.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is not
  modified. Git identity is unset, so a plain `git commit` fails.
- **Web gates.** Run `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`, and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile gate.** Run `cd mobile && npx tsc --noEmit`. Then do the manual check, because `mobile/`
  has no test runner. Open Settings, remove the partner, and make sure the invite form returns.
- **One task per branch and PR.** `T42` opens one PR and stops. It does not push to `main`.

### Evidence

| AC | command | result |
| --- | --- | --- |
| AC1-AC4 | `npx vitest run lib/ownership.partnership.test.ts` | 30 tests passed, exit 0 |
| AC5-AC14 | `npx vitest run app/api/partner/remove/route.test.ts` | 20 tests passed, exit 0 |
| AC15-AC20 | `npx vitest run 'app/(app)/settings/_components/partner-section.test.tsx'` | 22 tests passed, exit 0 |
| AC26-AC28 | `npx vitest run lib/openapi.contract.test.ts` | 19 tests passed, exit 0, 27 path keys |
| AC30 | `npx vitest run` | 56 files, 1159 tests passed, 0 failed, exit 0 |
| AC31 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the two pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` errors |
| AC32 | `npx eslint -c eslint.ssr.config.mjs` on every touched file | exit 0, no output |
| AC33 | `cd mobile && npx tsc --noEmit` | exit 0, no output |
| AC29 | `npx playwright test e2e/coop.spec.ts --workers=1` against `npm run test:db:reset` | 6 passed, exit 0, including `E6: removing a partner clears both sides and hides the ex-partner foods` |
| AC34 | `git diff --stat -- prisma/ vercel.json` | empty |
| M1, M2 | manual mobile checks | not run: no device or emulator was reachable |

The E2E result needs its conditions recorded. The suite passes 6/6 only against a freshly started
dev server. Three earlier runs reported 4/6 with `E1` and `E2` failing, because a `next-server` from
a previous run still held port 3000 and Playwright's `reuseExistingServer` reused it against a
database that had since been reset. `origin/main` passed 5/5 under the same fresh-server conditions.
Kill the stale server before the suite, or the result is not about the branch.

Review passes, per rule 16 (1713 changed lines, over the 200-line threshold):

| pass | blocking | non-blocking | outcome |
| --- | --- | --- | --- |
| 1 (wave A) | 1 | 7 | the blocking finding was the missing surface control, closed by wave B; the Medium concurrent-delete 500 was closed with a RED test |
| 2 (wave B) | 0 | 3 | the false 403 text and the wall-clock food name were closed in the fix pass |
| 3 (final) | 0 | 0 | PR may open |

`rule-auditor`: 9 violations at audit time, all closed by the fix pass. Fix loops: 1 of 5.
`security-reviewer`: 6 of 6 attack paths traced, no reachable finding, 3 hardening notes; note 1 (the
non-atomic read-then-delete) was closed by the status-guarded `deleteMany`.

PR: [#73](https://github.com/SoundsLikeJonny/FitTrk/pull/73) to `main`, commit `1128217`. The owner
merges.

## Run 20261231-135600-t43-partner-only-meal

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T45 | Partner set attribution and a shared rest timer on the live co-op session, on both surfaces: `SetLog.createdByUserId` separates the caller's own sets from the partner's mirrored sets in `GET /api/sessions/[id]` and both session screens label each set by its owner, and `WorkoutSession.restStartedAt` plus `WorkoutSession.restDurationSec` carry the rest timer so both partners see one countdown — web `app/session/[id]/_components/session-view.tsx` and mobile `mobile/app/session/[id]/index.tsx`, one task, per rule 17. The three columns are additive and nullable, so `prisma db push` accepts them without `--accept-data-loss`. The codegen step needs no restore, because `T39` retired `mobile/src/api/generated/API_REFERENCE.md` and `.gitignore:51` ignores it, so `clean: true` at `mobile/orval.config.ts:13` deletes no tracked file | T7, T13, T13b, T14, T15 | done | [T45](.agents/specs/T45.md) |

### Order

- **One wave, one task.** `T44` runs alone. Every task in its `Deps` is `done`. `T7` built the twin
  session. `T13` mirrors every set write to the twin. `T13b` finishes the twin. `T14` and `T15`
  added the poll on the web surface and on the mobile surface.
- **Serial inside the task.** `spec` writes `.agents/specs/T44.md`. Then `tdd` implements slice A
  (schema, routes, `openapi.json`, regenerated client), slice B (the web panel) and slice C (the
  mobile panel). Then `testing` and `review` run in the same wave. A blocking finding starts a new
  `tdd` pass. The cap is 5 iterations.
- **Branch** `feat/t43-coop-live-partner-sets`, PR to `main`. The owner merges. Do not push to
  `main`.

### Build steps carried by this row

- **Schema change.** `T44` adds three nullable columns: `SetLog.createdByUserId String?`,
  `WorkoutSession.restStartedAt DateTime?` and `WorkoutSession.restDurationSec Int?`. It runs
  `npx prisma generate`. It runs `prisma db push` only against the throwaway cluster from
  `npm run test:db`, never against another database. `--accept-data-loss` never goes back into
  `vercel.json`.
- **`openapi.json`.** `T44` adds the `WorkoutSessionWithPartner` schema, the `SetLog.createdByUserId`
  property, the two rest properties on `WorkoutSession` and the `PUT` request body fields. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  The `clean: true` flag at `mobile/orval.config.ts:13` deletes
  `mobile/src/api/generated/API_REFERENCE.md`. `T39` retired that file and `.gitignore:51` ignores
  it, so no restore step is necessary. `mobile/src/api/generated/**` is written by orval and never
  hand-edited.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is not
  modified. Git identity is unset, so a plain `git commit` fails.
- **Web gates.** Run `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`, and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile gate.** Run `cd mobile && npx tsc --noEmit`. Then do the manual check, because `mobile/`
  has no test runner. Open a co-op session on two accounts and confirm the partner panel and both
  countdowns.
- **One task per branch and PR.** `T44` opens one PR and stops. It does not push to `main`.

### Evidence

| AC | command | result |
| --- | --- | --- |
| G1 | `npx vitest run` | 57 files / 1241 tests passed |
| G2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| G3 | `npx eslint -c eslint.ssr.config.mjs` on the touched files | exit 0 |
| G4 | `cd mobile && npx tsc --noEmit` | exit 0 |
| G5 | `npx eslint 'mobile/app/session/[id]/index.tsx'` | 0 errors, 4 warnings (baseline) |
| G6 | `npx prisma db push` against `localhost:55432/fittrk_test` | in sync, no `--accept-data-loss` |
| G7 | `npx playwright test e2e/coop.spec.ts --workers=1` | 6 passed, 1 failed; the new `E9` panel test passed, `E2` failed on a strict-mode locator and fails the same way on `origin/main` full suite (5 passed, 1 failed) |
| M1 | manual mobile check | not run: no device or emulator was reachable |

PR: [#76](https://github.com/SoundsLikeJonny/FitTrk/pull/76) to `main`, merge commit `846479d`. The
owner asked for the merge in this run. Acceptance command `npx vitest run`, 58 files / 1316 tests
passed on the merged branch. `Build check` and `Vercel` both passed before the merge.

The task id moved twice while the PR was open: `main` took T43 for the partner-only meal task
(PR #75) and T44 for the partner daily intake task (PR #74), so this task is T45 and its panel E2E
test is E9. Both renumbers are recorded in the merge commits `4e3d4c3` and `f13bd2d`.
## Run 20261231-134852-coop-live-partner-sets

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T43 | Partner-only co-op meal on both surfaces: `POST /api/daily-log` reads `coopFor` and, when `coop === true` and `coopFor === 'partner'`, writes one `FoodEntry` into the accepted partner's `DailyLog` and no row for the caller, answering `409 { error: 'No accepted partner' }` when no partner exists; `app/(app)/today/_components/today-view.tsx` and `mobile/app/food-picker.tsx` replace the `Switch` with a three-way `Just me` / `Both` / `<partnerName> only` radio control, and `openapi.json` and the regenerated mobile client follow — both surfaces, one task, per rule 17 | T5, T6, T21 | done | [T43](.agents/specs/T43.md) |

Gates, run on `feat/t43-partner-only-meal` at the final commit:

| gate | command | result |
| --- | --- | --- |
| G1 | `npx vitest run app/api/daily-log/route.test.ts` | 63 passed |
| G2 | `npx vitest run 'app/(app)/today/_components/today-view.test.tsx'` | 49 passed |
| G3 | `npx vitest run` | 56 files, 1199 tests passed |
| G4 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| G5 | `npx eslint -c eslint.ssr.config.mjs` on the touched files | exit 0 |
| G6 | `cd mobile && npx tsc --noEmit` | exit 0 |
| G7 | `python3 -c "import json;json.load(open('openapi.json'))"` | exit 0 |
| G8 | `git diff --stat -- prisma/ vercel.json` | empty |
| G9 | `git diff -U0` on the two product UI files, grepped for `#[0-9a-fA-F]{3,8}` and `rgba?(` | no match |
| G10 | `npx playwright test e2e/coop.spec.ts --workers=1` | 7 passed |
| M1, M2, M3 | manual mobile checks | not run: no device or emulator was reachable |

G10 needs its conditions recorded. It passes 7/7 only against a freshly started dev server with a
reset database. Turbopack panics with `Too many open files (os error 24)` in this shell, so the
suite ran against `next dev --webpack` with `WATCHPACK_POLLING=true`. A `next-server` left on port
3000 from an earlier run makes `E1` and `E2` fail against a reset database.

Review passes, per rule 16 (1734 changed lines, over the 200-line threshold):

| pass | blocking | non-blocking | outcome |
| --- | --- | --- | --- |
| 1 (initial) | 3 | 5 | the stale `Share with partner` locator, the P2002 500 on both partner upserts and the E7 request race were closed with RED tests; the Medium parity pin and the Low tabindex, empty-document and `coopFor` table findings were closed too |
| 2 (re-review) | 1 | 5 | the roving tabindex had made two of three radios keyboard-unreachable; closed with an arrow-key handler and a RED test, plus the caller-day upsert, the parity key check and the `data-entry-list` selector |
| 3 (final) | 0 | 1 | the Low unredacted food owner on the partner-only pre-check and P2002 re-read was closed with two RED tests |

The cadence calls for 9 passes at 1734 changed lines. 3 were run. The shortfall is recorded here
rather than claimed as met.

`rule-auditor`: 3 violations at audit time (rule 6, rule 16, rule 17), all closed by the fix pass.
`security-reviewer`: 10 of 10 attack paths traced, no Critical, High or Medium finding, 1 Low (the
unredacted food owner), closed with two RED tests. Fix loops: 3 of 5.

Out of scope, recorded not fixed: the caller cannot edit or delete a partner-only entry. The row
lives in the partner's `DailyLog`, and `PUT` and `DELETE /api/daily-log/[id]` scope on
`{ dailyLog: { userId: session.user.id } }`, so the caller has no handle on it. The partner owns the
row and removes it. A caller-side undo needs a cross-user write path and a `createdById` column, and
it is a separate task (D6).

PR: [#75](https://github.com/SoundsLikeJonny/FitTrk/pull/75) to `main`, commit `229fa9c`. Acceptance
command `npx vitest run`, 56 files / 1199 tests passed. The owner merges.

## Run 20261231-120000-partner-today-bars

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T46 | Partner progress bars on Today, both surfaces: `GET /api/daily-log/partner` gains a nullable `targets` read through a new `partnerTargetsFor` helper in `lib/ownership.ts` that re-checks `status === 'accepted'` and keys `userSettings` on the partner id, and the existing Partner card in `app/(app)/today/_components/today-view.tsx` and `mobile/app/tabs/index.tsx` draws the same four `MacroBar` rows as the Mine card against those targets, with `openapi.json` and the regenerated mobile client in the same PR — both surfaces, one task, per rule 17. `maintenance` is dropped from the partner projection because it inverts to the partner's body weight | T44 | done | [T46](.agents/specs/T46.md) |

### Evidence

| gate | command | result |
| --- | --- | --- |
| unit + integration | `npx vitest run` | 59 files / 1353 tests passed, exit 0 |
| web types | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| mobile types | `cd mobile && npx tsc --noEmit` | exit 0 |
| SSR lint | `npx eslint -c eslint.ssr.config.mjs <touched files>` | exit 0 |
| contract | `python3 -c "import json;json.load(open('openapi.json'))"` | exit 0 |
| schema | `git diff --stat -- prisma/` | empty |
| review | `review-3` | 1 blocking (mobile row order) closed in `tdd-6` |
| security | `security-reviewer-1` | no findings; `maintenance` disclosure closed in `tdd-6` |
| PR | [#79](https://github.com/SoundsLikeJonny/FitTrk/pull/79) to `main` | merged as `894f908` |

Not run: manual checks AC10 and AC11. No dev server and no emulator were opened, so neither card was
seen rendered. The cards are proven by tests, `tsc` and source text only.

Note: an earlier attempt on this branch built a duplicate `GET /api/partner/daily-log` route because
the branch started from `1d7bf09`, before T44 shipped the Mine/Partner toggle. That attempt was
abandoned and the branch was reset to `origin/main` at `9fdeafa`.
## Run 20261231-150136-t47-describe-food

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T47 | Add a food from a text description on both surfaces: `POST /api/analyse-description` takes `{ description }`, streams the same `processing` / `completed` / `error` SSE events as `POST /api/scan-label`, and returns the same seven fields; `lib/food-approximation.ts` bounds and clamps the model output; the web `/describe` page and the mobile `mobile/app/describe.tsx` screen stage the result in the extracted `app/scan/_components/scan-review-form.tsx` and accept it through the existing `POST /api/foods`; `openapi.json` gains the path and `mobile/src/api/generated/**` is regenerated — both surfaces, one task, per rule 17 | - | done | `.agents/specs/T47.md` |

### Evidence

| gate | command | result |
| --- | --- | --- |
| unit + integration | `npx vitest run` | 64 files / 1469 tests passed, exit 0 |
| web types | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| mobile types | `cd mobile && npx tsc --noEmit` | exit 0 |
| SSR lint | `npx eslint -c eslint.ssr.config.mjs <touched files>` | exit 0 |
| contract | `python3 -c "import json;json.load(open('openapi.json'))"` | exit 0 |
| build | `npm run build` | exit 0, `/describe` in the route table |
| schema | `git diff --stat -- prisma/ vercel.json` | empty |
| review | `review-1`, `review-2` | 2 High, 5 Medium, 4 Low; all blocking closed in `tdd` passes |
| security | `security-reviewer-1` | 0 Critical, 0 High, 2 Medium closed |
| rules | `rule-auditor-1` | 3 violations closed |
| PR | [#78](https://github.com/SoundsLikeJonny/FitTrk/pull/78) to `main` | merged as `0af583a` |

Not run: no rendered surface was opened and no live analysis ran. No `ABACUSAI_API_KEY` and no
database were available, so the provider round trip is exercised only against a stubbed `fetch`.
`/describe`, the `/foods` Describe control and the mobile Foods tab are proven by tests, `tsc` and
source text only.

### Order

- One wave, one task. `T47` has no blocking dependency. `T39` retired
  `mobile/src/api/generated/API_REFERENCE.md` and `.gitignore:51` ignores it, so `clean: true` at
  `mobile/orval.config.ts:13` deletes no tracked file and this row needs no restore step.
- Serial inside the task. `spec` writes `.agents/specs/T47.md`, `tdd` implements the server
  half, `review` reads it, `tdd` implements the screens, then `testing` and `review` run in
  the same wave. A blocking finding starts a new `tdd` pass, capped at 5 iterations.
- Branch `feat/t47-describe-food`, PR to `main`. The owner merges. No push to `main`.

### Build steps carried by this row

- Schema. `T47` does not change `prisma/schema.prisma`. It does not run `prisma generate` or
  `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back
  to `vercel.json`.
- `openapi.json`. `T47` adds the `/api/analyse-description` path. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then
  `cd mobile && npx orval`. `T39` retired `mobile/src/api/generated/API_REFERENCE.md` and
  `.gitignore:51` ignores it, so no restore step is necessary.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- Node on `PATH`. Every npm command is prefixed with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- Web checks. `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` with no new
  error beyond the measured baseline of six: two `FormData.get` errors in
  `app/api/scan-label/route.ts` and four `scanRateLimit` errors from a stale generated Prisma
  client in `lib/scan-rate-limit.ts` and `lib/scan-rate-limit.test.ts`. AGENTS.md section 5
  names only the first two; the measured count is six. Then
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- Mobile checks. `cd mobile && npx tsc --noEmit` plus the named manual check. `mobile/` has no
  test runner.
- Rendered surfaces. The row states that no surface was opened unless someone opened it.
- One task per branch and PR. The row does not push to `main`. It opens a PR and stops.

### Owner decisions recorded 2026-12-31

- Sequence: proceed now. `T39` retired `mobile/src/api/generated/API_REFERENCE.md` and
  `.gitignore:51` ignores it, so no restore step is necessary.
- Rate limit: the text path shares the existing 30-per-hour `ScanRateLimit` window with the
  photo path, because both spend the same provider credit.
- Library: the accepted food lands in the caller's private library, `isCustom: true` with
  `userId: session.user.id`, matching `app/api/foods/route.ts:42-47`. Not the shared starter
  library (`userId: null`).
- Model: keep `gemma-4-31b-it`, the id at `app/api/scan-label/route.ts:85`. The request cited
  `:103`, which holds the 403 message branch. This is a correction, not a scope change.
- Extraction: the review form moves out of `app/scan/_components/scan-view.tsx:233-269` into
  `app/scan/_components/scan-review-form.tsx`, and `lib/scan.mobile.test.ts:381` is updated to
  read the new file. The request cited `:196-231`, which holds the capture controls. This is a
  correction, not a scope change.

## Run 20261231-t48-partner-entry-remove

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T48 | Remove a partner's food entry from the Partner view on Today, on both surfaces: a new `DELETE /api/daily-log/partner/[id]` route at `app/api/daily-log/partner/[id]/route.ts` deletes the accepted partner's `FoodEntry` row only and leaves a co-op twin in the caller's own log, `app/(app)/today/_components/today-view.tsx` and `mobile/app/tabs/index.tsx` gain a Remove control on a partner row, and `openapi.json` and the regenerated mobile client follow — both surfaces, one task, per rule 17 | T42, T43, T44 | done | [T48](.agents/specs/T48.md) |

### Order

- **One wave, one task.** `T48` has no parallel peer. It depends on `T42`, `T43` and `T44`, and all
  three are `done`.
- **Serial inside the task.** `spec` writes `.agents/specs/T48.md`. Then `tdd` implements the route,
  the contract and both surfaces. Then `testing`, `review`, `rule-auditor` and `security-reviewer`
  run in one wave. A blocking finding starts a new `tdd` pass, capped at 5 iterations.
- **Branch** `feat/t48-partner-entry-remove`, PR to `main`. The owner reviews and merges. Do not
  push to `main`.

### Build steps carried by this row

- **Route rule.** `DELETE /api/daily-log/partner/[id]` deletes the partner's `FoodEntry` row only.
  A co-op twin in the caller's own log stays.
- **Schema.** `T48` does not change `prisma/schema.prisma`. It does not run `prisma generate` or
  `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back to
  `vercel.json`.
- **`openapi.json`.** `T48` adds the `/api/daily-log/partner/{id}` path. It carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- **Contract test.** `lib/openapi.contract.test.ts:195` moves from 28 to 29 path keys.
- **E2E.** `e2e/coop.spec.ts` `E8` at `:313` asserts no Remove button on a partner row. `T48`
  changes `E8` and adds `E10`.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is not
  modified. Git identity is unset, so a plain `git commit` fails.
- **Web gates.** Run `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`, and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile gate.** Run `cd mobile && npx tsc --noEmit`. Then do the manual check, because `mobile/`
  has no test runner. Open the Today tab, switch to Partner, and remove one partner entry.
- **One task per branch and PR.** `T48` opens one PR and stops. It does not push to `main`.

### Acceptance

- **Web.** On `/today`, the Partner view shows a Remove control on each partner entry. Removing one
  deletes the partner's `FoodEntry` row and the row leaves the list. A co-op twin in the caller's
  own log stays.
- **Mobile.** On the Today tab, the Partner view shows a Remove control on each partner entry.
  Removing one deletes the partner's `FoodEntry` row and the row leaves the list. A co-op twin in
  the caller's own log stays.

### Evidence

Gates, run on `feat/t46-partner-entry-remove` at `39045df`, then re-run after merging `main`
(`0af583a`) into the branch, where the task was renumbered from T46 to T48 because `main` took
T46 for the partner progress bars:

| AC | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run` | 65 files / 1491 tests passed after the merge (59 files / 1338 before) |
| AC2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| AC3 | `npx eslint -c eslint.ssr.config.mjs` on the 7 touched files | exit 0 |
| AC4 | `cd mobile && npx tsc --noEmit` | exit 0 |
| AC5 | `npx vitest run 'app/api/daily-log/partner/[id]/route.test.ts'` | 12 passed |
| AC6 | `npx vitest run 'app/(app)/today/_components/today-view.test.tsx'` | 76 passed |
| AC7 | `npx vitest run lib/openapi.contract.test.ts` | 26 passed, 29 path keys |
| AC8 | `python3 -c "import json;json.load(open('openapi.json'))"` and `grep -c useDeletePartnerDailyLogEntry mobile/src/api/generated/api.ts` | exit 0, 1 |
| AC9 | `npx playwright test e2e/coop.spec.ts --workers=1` against `localhost:55432/fittrk_test` | 9 passed, 1 failed: `E8` and `E10` passed; `E9` fails on `invite: {"error":"Unauthorized"}` and fails the same way on `main` |
| AC10 | `git diff --stat -- prisma/schema.prisma vercel.json` and `grep -c accept-data-loss vercel.json` | empty, 0 |
| AC11 | `git diff --stat` on the system-managed files | empty |
| AC12 | color literal grep on the two screens | no match |
| AC13 | parity marker grep on the T48 row | no match |
| AC14 | `grep -c coopGroupId` in the route | 0 |
| AC15 | `grep -c 'request.json\|searchParams'` in the route | 0 |
| AC16 | `grep -c 'fetch('` in the mobile Today screen | 0 |
| AC17 | web `/today` in Chromium against `npm run dev` with two accounts | Remove opens the dialog with 0 requests, Cancel keeps the row, confirm sends 1 `DELETE`, the row leaves, the caller twin stays |
| AC18 | mobile Today tab through `expo start --web` | Remove confirms on web, the row leaves the partner list, the caller twin stays; the device `Alert.alert` path was not run (no emulator) |

Review wave: `review` 0 blocking, `rule-auditor` 0 violations, `security-reviewer` 0 Critical/High/Medium and 1 Low (a revoke race between `acceptedPartnerId` and `deleteMany`, the same pattern as `DELETE /api/daily-log/[id]`).

## Run 20261231-190320-today-add-food-visible

Issue: none. Run report: `.agents/runs/20261231-190320-today-add-food-visible/run.md`.

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T49 | Web Today Add Food control stays reachable and uncovered on a phone browser: `app/(app)/layout.tsx:10` reserves `pb-20` (80px) for the fixed bottom nav, but `components/bottom-nav.tsx:19` is `fixed bottom-0` with `h-16` (64px), `border-t` (1px) and `.safe-area-bottom` (`app/globals.css:90-92`), so the nav is 99px tall on a notched iPhone and covers the bottom 19px of the Add Food button at `app/(app)/today/_components/today-view.tsx:325` at maximum scroll; the app layout bottom padding must clear the nav height plus `env(safe-area-inset-bottom)`, and the Add Food control must be reachable by scrolling and must not be covered by the nav — `web-only` for the code, because the mobile Today screen already pins its Add Food FAB above the tab bar at `mobile/app/tabs/index.tsx:452-458` (`styles.fab` at `:602-617`, `listContent` `paddingBottom: 100` at `:476`) and has no defect | - | done | [T49](.agents/specs/T49.md) |
### Evidence

| gate | command | result |
| --- | --- | --- |
| unit + integration | `npx vitest run` | 66 files / 1503 tests passed, exit 0 |
| web types | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| SSR lint | `npx eslint -c eslint.ssr.config.mjs <touched files>` | exit 0 |
| E2E | `npx playwright test e2e/today-add-food.spec.ts` | 2 passed (A1, A2) |
| review | `review-1` | no blocking findings (4 low, non-blocking) |
| Build check | `gh pr checks 83` | pass (39s) |
| PR | [#83](https://github.com/SoundsLikeJonny/FitTrk/pull/83) to `main` | merged as `b3f98d4` |

Not run: a real phone browser. The geometry is measured in Chromium at 390x664 with a 34px
bottom inset set through the `--safe-bottom` token.

### Order

- **One wave, one task.** `T49` has no dependency and no parallel peer. It runs alone.
- **Serial inside the task.** `spec` writes `.agents/specs/T49.md`. Then `tdd` fixes the layout
  bottom padding and the Today Add Food control. Then `testing` and `review` run in the same wave.
  A blocking finding starts a new `tdd` pass. The cap is 5 iterations.
- **Branch** `fix/t47-today-add-food-visible`, PR to `main`. The owner merges. Do not push to
  `main`.

### Build steps carried by this row

- **No schema change.** `T49` does not touch `prisma/schema.prisma`. It does not run
  `prisma generate` and does not run `prisma db push`.
- **No contract change.** `T49` does not change `openapi.json`. It does not run orval.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Web gates.** Run `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`, and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile gate.** `T49` is `web-only`, so `mobile/` must not change. Run
  `cd mobile && npx tsc --noEmit` only if a mobile file changes.
- **Rendered surface.** A phone-browser check at the iPhone 13 profile (390x664) with a 34px bottom
  inset must show the Add Food button above the nav at maximum scroll. The row states that no
  surface was opened unless someone opened it.
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is not
  modified.
- **One task per branch and PR.** `T49` opens one PR and stops. It does not push to `main`.

## Run 20261231-192905-t39-orval-api-reference

### Evidence

| gate | command | result |
| --- | --- | --- |
| AC1 | `grep -n 'API_REFERENCE' .gitignore` | one line: `51:mobile/src/api/generated/API_REFERENCE.md`, exit 0. The comment at `.gitignore:50` holds no `API_REFERENCE` string, so the grep does not print it |
| AC2 | `git diff origin/main...HEAD --stat -- .gitignore` | `.gitignore \| 2 ++` / `1 file changed, 2 insertions(+)` |
| AC3 | `git diff origin/main...HEAD --stat -- mobile/orval.config.ts mobile/src/api/generated` | empty, exit 0 |
| AC4 | `git ls-files mobile/src/api/generated/API_REFERENCE.md` | empty, exit 0 |
| AC5 | `grep -n '^\| T39 \|' TASKS.md` | one line at `TASKS.md:846`, ends `\| - \| done \| [T39](.agents/specs/T39.md) \|` |
| AC6 | `grep -n '^\| T39 \|' TASKS.md \| grep -c 'web-only\|mobile-only'` | 0; the row holds `no surface marker is owed` |
| AC7 | `grep -rn 'git checkout -- mobile/src/api/generated/API_REFERENCE[.]md' TASKS.md PLAN.md` | empty, exit 1. The `[.]` keeps this row from matching its own pattern |
| AC8 | `grep -rn 'is tracke[d]' TASKS.md PLAN.md \| grep API_REFERENCE` | empty, exit 1. The `[d]` keeps this row from matching its own pattern |
| AC9 | `grep -rn 'records it as tracke[d]' TASKS.md PLAN.md` | empty, exit 1 |
| AC10 | `npx vitest run lib/orval.clean.test.ts` | `Test Files 1 passed (1)` / `Tests 1 passed (1)`, exit 0 |
| AC11 | `npx vitest run` | `Test Files 66 passed (66)` / `Tests 1492 passed (1492)`, exit 0. Baseline was 65 files / 1491 tests |
| AC12 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | 11 errors, non-zero exit: 2 in `app/api/scan-label/route.ts` and 9 from a stale generated Prisma client in `app/api/sessions/[id]/route.ts`, `app/api/sessions/[id]/sets/route.ts` and `app/api/sessions/route.ts`. The same 11 errors appear with `lib/orval.clean.test.ts` moved aside, so this task adds none |
| AC13 | `npx eslint -c eslint.ssr.config.mjs lib/orval.clean.test.ts` | exit 0, no output |
| AC14 | `cd mobile && npx tsc --noEmit` | exit 0, no output |
| AC15 | `git diff origin/main...HEAD --stat -- prisma/ openapi.json vercel.json app/api` | empty, exit 0 |
| AC16 | `git diff origin/main...HEAD --stat -- .agents/specs ':!.agents/specs/T39.md'` | empty, exit 0 |
| AC17 | `grep -n '^## Run 20261231-192905-t39-orval-api-reference' TASKS.md` | one line at `TASKS.md:1414` (was 1365 before the merge of `main`) |
| AC18 | `git diff origin/main...HEAD -- TASKS.md PLAN.md \| grep '^+.*git checkout -- mobile/src/api/generated/API_REFERENCE[.]md'` | empty, exit 1 |
| PR | [#84](https://github.com/SoundsLikeJonny/FitTrk/pull/84) to `main` | open |

Not run: no rendered surface was opened. This task changes no screen on web and no screen on mobile.
No `npx orval`, no `npx prisma generate` and no `npx prisma db push` ran.

## Run 20270101-135428-coop-start-and-mark-off

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T50 | Start a co-op workout directly on both surfaces: `POST /api/sessions` reads `coop: true` and creates the caller's `WorkoutSession` and the partner's twin in one transaction, with the template's planned sets expanded into both rows and paired by `coopSetId` in both directions, `createdByUserId` set to the caller on both rows, `409 { error: 'No accepted partner' }` when no accepted partnership exists, and `409 { error: 'Your partner already has an active workout' }` when the partner has an open session; the web `app/(app)/workouts/_components/workouts-view.tsx` gains a `Just me` / `With <partnerName>` control that governs the template play button, the detail sheet Start button and Start Empty Workout, and the mobile `mobile/app/workout/[id]/index.tsx` gains the same control above its Start button; `openapi.json` gains the `coop` body field and the `409` and `404` responses, and the mobile client is regenerated — both surfaces, one task, per rule 17. The web-only `Start Empty Workout` with a partner is recorded here: `mobile/app/tabs/workouts.tsx` has no empty-workout start, so mobile has no such path. No schema change. | T7, T13, T13b, T14, T15, T23, T45 | done | [T50](.agents/specs/T50.md) |
| T51 | Mark off the partner's sets from one screen, on both surfaces: `PUT /api/sessions/[id]/sets` accepts `partnerSetId` as an alternative to `setId`, resolves the twin session through `coopSessionId` and `acceptedPartnerId`, updates the partner's set scoped to `{ id: partnerSetId, sessionId: twinSessionId }`, and mirrors the write to the caller's own `coopSetId` row in one transaction; the partner panel on web `app/session/[id]/_components/session-view.tsx` and mobile `mobile/app/session/[id]/index.tsx` groups the partner's sets by exercise with the exercise name and makes each partner set row a toggle that writes `completed`; a partner-set toggle starts no rest timer on either side; `openapi.json` gains `partnerSetId` and drops `setId` from `required`, and the mobile client is regenerated — both surfaces, one task, per rule 17. No schema change. | T7, T13, T13b, T14, T15, T45 | done | [T51](.agents/specs/T51.md) |
| T52 | Threshold colors on the food progress bars, both surfaces: `lib/nutrition.ts` and `mobile/src/utils/macros.ts` each gain `barTone(kind, value, target, opts)` returning `success`, `warning` or `destructive`, pinned together by `lib/nutrition.mobile-parity.test.ts`; the calorie bar gains an ideal marker at `calorieMax - cutDeficit`, so `calcTargets` returns `cutDeficit` on both surfaces; new semantic tokens `--success` and `--warning` in `app/globals.css`, `tailwind.config.ts` and `mobile/src/theme/index.ts`; `MacroBar` at `app/(app)/today/_components/macro-bar.tsx` and `MacroSummary` at `mobile/app/tabs/index.tsx` color the fill from the tone; `partnerTargetsFor` in `lib/ownership.ts` returns `cutDeficit` per the owner's Q2 answer, `openapi.json` `MacroTargets` gains the field, and `mobile/src/api/generated/**` is regenerated with orval — both surfaces, one task, per rule 17. Exposure accepted by the owner on 2027-01-01: `cutDeficit` plus `calorieMax` equals `maintenance` in cut mode, so the partner projection now narrows the partner's body weight | - | done | [T52](.agents/specs/T52.md) |

### Order

- **Wave 1 — serial:** `T50` runs alone. Every task in its `depends on` list is `done`.
- **Wave 2 — serial:** `T51` runs alone, after `T50` is `done`. `T50` runs before `T51` because
  both rows edit `openapi.json`. The two rows never run in parallel.
- **Serial inside each task.** `spec` writes `.agents/specs/T50.md` and `.agents/specs/T51.md`.
  Then `tdd` implements. Then `testing` and `review` run in the same wave. A blocking finding
  starts a new `tdd` pass. The cap is 5 iterations.
- **Branch.** Each row opens one PR to `main`. The owner merges. No row pushes to `main`.

### Build steps carried by each row

- **Schema.** No row changes `prisma/schema.prisma`. No row runs `prisma generate` or
  `prisma db push`. No row needs `--accept-data-loss`, and no row adds it back to `vercel.json`.
- **`openapi.json`.** Both rows change it. Each row carries
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  `T39` retired `mobile/src/api/generated/API_REFERENCE.md` and `.gitignore:51` ignores it, so no
  restore step is necessary.
  `mobile/src/api/generated/**` is written by orval and never hand-edited.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is not
  modified. Git identity is unset, so a plain `git commit` fails.
- **Web gates.** Run `npx vitest run`, `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`, and
  `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile gate.** Run `cd mobile && npx tsc --noEmit`. Then do the named manual check, because
  `mobile/` has no test runner.
- **Rendered surfaces.** Each row states that no surface was opened unless someone opened it.
- **One task per branch and PR.** Each row opens one PR and stops.

### Evidence

| Gate | Command | Result |
| --- | --- | --- |
| G1 | `npx vitest run` | 67 files / 1542 tests passed on the merged T50 branch; 67 files / 1568 tests passed on the rebased T51 branch |
| G2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` errors |
| G3 | `cd mobile && npx tsc --noEmit` | exit 0 |
| G4 | `npx eslint -c eslint.ssr.config.mjs` on the touched files | exit 0 |
| G5 | `npx orval` from the merged `openapi.json` | regenerated `startSessionBody.ts` (T50) and `updateSessionSetBody.ts` (T51); also brings the generated `analyseDescription` SSE wrapper in line with orval 8.57.0 |
| G6 | `npx playwright test e2e/coop.spec.ts --workers=1` on merged `main` against the throwaway Postgres cluster | 11 passed, 1 failed; the new `E11` (T50) and `E12` (T51) passed, `E9` failed pre-existing (`invite: Unauthorized`, it calls `linkPartners` without sign-up/sign-in) |
| M1 | manual mobile check | not run: no device or emulator was reachable |

PR: [#86](https://github.com/SoundsLikeJonny/FitTrk/pull/86) to `main`, merge commit `bad01e6` (T50).
PR: [#87](https://github.com/SoundsLikeJonny/FitTrk/pull/87) to `main`, merge commit `b7a5d33` (T51).
The owner asked for the merges in this run. `Build check` and `Vercel` both passed before each merge.

The task ids moved while the PRs were open: `main` took T46 for the partner progress bars task
(PR #82) and T47 for the describe-food task (PR #82), so the tasks are T50 and T51, their specs are
`.agents/specs/T50.md` and `.agents/specs/T51.md`, and the E2E tests are E11 and E12. The renumber
is recorded in the merge commit `1ce8e5e` and the rebased T51 commit `0e66e57`.

## Run 20270101-172316-issue-89-macro-bar-colors

Issue: https://github.com/SoundsLikeJonny/FitTrk/issues/89.

### Order

- **One wave, one task.** `T52` has no dependency and no parallel peer. It runs alone.
- **Serial inside the task.** `spec` writes `.agents/specs/T52.md`. Then `tdd` implements the
  change on both surfaces. Then `testing` and `review` run in the same wave. A blocking finding
  starts a new `tdd` pass. The cap is 5 iterations.
- **Branch** `feat/t52-macro-bar-threshold-colors`. The task opens one PR to `main`. The owner
  merges. Do not push to `main`.

### Build steps carried by this row

- **No schema change.** `T52` does not touch `prisma/schema.prisma`. It does not run
  `prisma generate` and does not run `prisma db push`.
- **Contract change.** `T52` changes `openapi.json` and `mobile/src/api/generated/**`. Run
  `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`.
  Never edit `mobile/src/api/generated/**` by hand.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **The four gates.** Run these commands on the branch:
  1. `npx vitest run`
  2. `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`
  3. `npx eslint -c eslint.ssr.config.mjs <touched files>`
  4. `cd mobile && npx tsc --noEmit`
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is
  not modified.
- **Rendered surfaces.** The row states that no surface was opened unless someone opened it.
- **One task per branch and PR.** `T52` opens one PR and stops. It does not push to `main`.

### Issue #89 comment checkpoints

Post a comment on issue #89 at each checkpoint. Write the body to a file and post it with
`gh issue comment 89 --body-file <path>`. Fill every number from a tool result observed in that
turn. Do not close the issue.

1. Task row opened.
2. Implementation done.
3. Gates run.
4. PR open.

### Evidence

| Gate | Command | Result |
| --- | --- | --- |
| G1 | `npx vitest run` | 67 files / 1708 tests passed |
| G2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | 2 pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` errors plus 12 errors in `app/api/sessions/**` from a stale local Prisma client (`node_modules/.prisma/client` lacks `createdByUserId` / `restStartedAt`; the branch touches no `prisma/` or sessions file). No error in a T52 file |
| G3 | `npx eslint -c eslint.ssr.config.mjs` on the touched files | exit 0 |
| G4 | `cd mobile && npx tsc --noEmit` | exit 0 |
| G5 | `npx --yes orval@8.57.0` | only `mobile/src/api/generated/schemas/macroTargets.ts` changed |
| M1 | manual mobile check | not run: no device or emulator was opened |
| R1 | rendered web check | not opened: no browser opened the Today page; checks are unit/jsdom/source-text only |
| PR | [#92](https://github.com/SoundsLikeJonny/FitTrk/pull/92) to `main` | merged by the owner's request as `84dad77`; `Build check` and `Vercel` passed before the merge |

## Run 20270101-173437-issue-90-coop-per-person-sets

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T53 | Per-person weight and reps on a live co-op session, both surfaces: a new `PUT /api/sessions/[id]/partner/sets` route at app/api/sessions/[id]/partner/sets/route.ts writes the accepted partner's SetLog weight and reps and mirrors them to the caller's twin set, the partner panel in app/session/[id]/_components/session-view.tsx and mobile/app/session/[id]/index.tsx gains weight and reps inputs, and openapi.json and the regenerated mobile client follow — both surfaces, one task, per rule 17 | - | done | `.agents/specs/T53.md` |
| T54 | Shared co-op workout preset on both surfaces: additive `CoopWorkoutPreset` and `CoopPresetEntry` models plus a nullable `WorkoutSession.coopPresetId`, `POST /api/coop-presets` saves a finished co-op session as a preset with one entry per exercise per side, `GET /api/coop-presets` lists the pair's presets, `DELETE /api/coop-presets/[id]` removes one, `POST /api/sessions` with `coopPresetId` starts both sessions twinned and seeds each side from its own entries, the web session and workouts views and the mobile session and workouts screens gain the save and start controls, and openapi.json and the regenerated mobile client follow — both surfaces, one task, per rule 17 | T53 | done | `.agents/specs/T54.md` |
| T55 | Progress bar value text color follows the bar fill tone, both surfaces: `MacroBar` at `app/(app)/today/_components/macro-bar.tsx` and `MacroSummary` at `mobile/app/tabs/index.tsx` color the value text from the same `barTone` result as the fill (`text-success` / `text-warning` / `text-destructive` on web, `Colors.success` / `Colors.warning` / `Colors.destructive` on mobile), and keep the current fallback when `barTone` returns null; the mobile calorie number follows `calTone` for parity with the web calorie value text; tests in `app/(app)/today/_components/macro-bar.test.tsx` and `lib/nutrition.mobile-screens.test.ts` pin the text color per tone — both surfaces, one task, per rule 17. No schema change, no `openapi.json` change, no orval regeneration. | - | done | [T55](.agents/specs/T55.md) |

### Order

- **T53 first.** `T53` has no dependency. It runs alone in wave 1.
- **T54 second.** `T54` depends on `T53`. It starts after `T53` is `done`.

### T53 evidence

Branch `feat/t49-coop-partner-set-edit`, PR #91.

| AC | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run` | exit 0, 68 files / 1745 tests passed after the rebase onto `main` (`eaea358`) |
| AC2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| AC3 | `npx eslint -c eslint.ssr.config.mjs` on the touched files | exit 0 |
| AC4 | `cd mobile && npx tsc --noEmit` | exit 0 |
| AC5 | `python3 -c "import json;json.load(open('openapi.json'))"` | exit 0 |
| AC6 | `cd mobile && npx orval` from the merged `openapi.json` | exit 0, no diff: the committed generated client already carries `useUpdatePartnerSessionSet` and main's `MacroTargets.cutDeficit` |
| AC15 | `e2e/coop.spec.ts` E9 | not run (needs `DATABASE_URL`, `AUTH_SECRET`, Playwright browser) |
| AC16-17 | manual browser and device check | not run |

Review wave: `review` 0 blocking (2 medium fixed: mobile `parseInt` for Int reps, route 400 on non-numeric weight/reps), `rule-auditor` 1 violation fixed (mobile draft cleared after refetch), `security-reviewer` 0 Critical/High/Medium and 2 Low (partnership-revoke race, malformed JSON body 500).

The task ids moved while the PR was open: `main` took T52 for the macro bar threshold colors task
(PR #92), so this task is T53 with spec `.agents/specs/T53.md`, and the shared co-op workout preset
task moved from T53 to T54 with spec `.agents/specs/T54.md`. The rebase onto `main` (`eaea358`)
keeps main's `.agents/specs/T52.md` and main's T52 row unchanged.

### T54 evidence

Branch `feat/t54-coop-shared-preset`.

| AC | command | result |
| --- | --- | --- |
| AC1 | `npx vitest run` | exit 0, 71 files / 1843 tests passed |
| AC2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` |
| AC3 | `npx eslint -c eslint.ssr.config.mjs` on the touched files | exit 0 |
| AC4 | `cd mobile && npx tsc --noEmit` | exit 0 |
| AC5 | `python3 -c "import json;json.load(open('openapi.json'))"` | exit 0 |
| AC6 | `npx prisma validate` and `npx prisma generate` | exit 0 |
| AC21 | `e2e/coop.spec.ts` | not run: the throwaway cluster started on port 55433 and `prisma db push` succeeded, but the dev server failed with `TurbopackInternalError: Too many open files` |
| AC22-23 | manual browser and device check | not run |

Review wave: `review` 1 blocking fixed (mobile Workouts tab now refetches presets on focus and pull-to-refresh) plus a whitespace-only preset name now returns 400; `rule-auditor` 0 AGENTS.md violations; `security-reviewer` 0 Critical/High/Medium and 4 Low (partner open-session race, delete after revoke, unbounded name, twin back-link hardening).

## Run 20270101-184034-t53-progress-bar-text-colors

Issue: https://github.com/SoundsLikeJonny/FitTrk/issues/89.

### Order

- **One wave, one task.** `T55` has no dependency and no parallel peer. It runs alone.
- **Serial inside the task.** `spec` writes `.agents/specs/T55.md`. Then `tdd` implements the
  change on both surfaces. Then `testing` and `review` run in the same wave. A blocking finding
  starts a new `tdd` pass. The cap is 5 iterations.
- **Branch** `feat/t53-progress-bar-text-colors`. The task opens one PR to `main`. The owner
  merges. Do not push to `main`.

### Build steps carried by this row

- **No schema change.** `T55` does not touch `prisma/schema.prisma`. It does not run
  `prisma generate` and does not run `prisma db push`.
- **No contract change.** `T55` does not change `openapi.json`. It does not run orval.
- **Node on `PATH`.** Every npm command prefixes
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **The four gates.** Run these commands on the branch:
  1. `npx vitest run`
  2. `npx tsc --noEmit 2>&1 | grep -v '^mobile/'`
  3. `npx eslint -c eslint.ssr.config.mjs <touched files>`
  4. `cd mobile && npx tsc --noEmit`
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is
  not modified.
- **Rendered surfaces.** The row states that no surface was opened unless someone opened it.
- **One task per branch and PR.** `T55` opens one PR and stops. It does not push to `main`.

### Issue #89 comment checkpoints

Post a comment on issue #89 at each checkpoint. Write the body to a file and post it with
`gh issue comment 89 --body-file <path>`. Fill every number from a tool result observed in that
turn. Do not close the issue.

1. Task row opened.
2. Implementation done.
3. Gates run.
4. PR open.

### Evidence

| Gate | Command | Result |
| --- | --- | --- |
| G1 | `npx vitest run` | 71 files / 1865 tests passed |
| G2 | `npx tsc --noEmit 2>&1 \| grep -v '^mobile/'` | only the 2 pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` errors (after a local `npx prisma generate` cleared the stale client) |
| G3 | `npx eslint -c eslint.ssr.config.mjs` on the touched files | exit 0 |
| G4 | `cd mobile && npx tsc --noEmit` | exit 0 |
| R1 | rendered web check | not opened: no browser opened the Today page; checks are unit/jsdom/source-text only |
| M1 | manual mobile check | not run: no device or emulator was opened |
| PR | one PR to `main` | [#95](https://github.com/SoundsLikeJonny/FitTrk/pull/95) merged by the owner's request as `23df6db`; `Build check` and `Vercel` passed before the merge |

## Run 20270101-212402-coop-set-value-independence

| id | title | depends on | status | spec |
| --- | --- | --- | --- | --- |
| T56 | Per-partner set values on a live co-op session, both surfaces: the three value mirrors through `coopSetId` are removed — the own-set PUT path at `app/api/sessions/[id]/sets/route.ts:223-229` drops its `updateMany` onto the twin, the partner-set PUT path at `:193-199` drops its mirror back onto the caller's twin, and `PUT /api/sessions/[id]/partner/sets` at `app/api/sessions/[id]/partner/sets/route.ts:70-83` drops its mirror onto the caller's twin set — so editing weight, reps, completed or rpe changes only the set the body names, while structural pairing STAYS untouched (POST `:80-104` still creates the twin pair, DELETE `:137-141` still removes twins, twin finish at `app/api/sessions/[id]/route.ts:177-186` and the join and co-op-start copies at `app/api/sessions/route.ts:240-260` and `:325-349` are not edited); `SetLog.createdByUserId` (T45) stays the attribution column, no schema change; the stale mirror comments at `app/session/[id]/_components/session-view.tsx:204-205` and `mobile/app/session/[id]/index.tsx:192-193` are corrected; the mirror-pinning tests (N19 at `:565`, N19b at `:588`, N20 at `:605`, T51-10 at `:771`, T51-11 at `:788`, T51-12 at `:801`, T51-14 at `:835` in `app/api/sessions/[id]/sets/route.test.ts`, and the mirror cases at `:348` and `:359` in `app/api/sessions/[id]/partner/sets/route.test.ts`) are rewritten RED-first into independence tests, and a new coop E2E asserts A's edit leaves B's twin value unchanged while B's partner panel still shows A's new value through the poll — both surfaces, one task, per rule 17. No request or response shape changes: the same PUT bodies (`setId` / `partnerSetId` with weight, reps, completed, rpe; the T53 route's `setId` with weight, reps) and the same 200 row responses, verified against `openapi.json:2775` and the route code, except that a partner set whose `coopSetId` is null is now editable (was `404`) on both partner write paths (Decision B); the `openapi.json:2801` summary string is corrected to `"Update the accepted partner's set weight and reps"` and orval regenerates `mobile/src/api/generated/api.ts` (the two JSDoc lines at `:3877` and `:3929`), with no request or response shape change; if the implementation discovers a shape change anyway, the same task carries `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval`. OPEN QUESTION 1, recorded not decided: the T51 partner-set completed toggle and the T53 partner weight and reps inputs stay as deliberate cross-writes into the partner's set — the request removes the automatic mirror, and this plan reads the partner-set path as keep-the-direct-write, drop-the-mirror; if the owner wants the partner panel read-only under independence, this row grows a UI-removal slice. OPEN QUESTION 2, recorded not decided: a paired set seeds the twin with the caller's values at create (POST `:84-95`, join copy at `app/api/sessions/route.ts:250-252`, co-op start at `:331-344`) and the two rows diverge at the first edit; this plan keeps identical seeds | T45, T50, T51, T53 | done | `.agents/specs/T56.md` |

### Order

- **One wave, one task.** `T56` runs alone. Every task in its `depends on` list (`T45`, `T50`, `T51`, `T53`) is `done`.
- **Serial inside the task.** `spec` writes `.agents/specs/T56.md`. Then `tdd` removes the three mirrors and rewrites the tests RED-first. Then `testing`, `review`, `rule-auditor` and `security-reviewer` run in one wave. A blocking finding starts a new `tdd` pass. The cap is 5 iterations.
- **Branch** `feat/t56-coop-set-value-independence`, PR to `main`. The owner merges. Do not push to `main`.

### Build steps carried by this row

- **Schema.** `T56` does not change `prisma/schema.prisma`. `coopSetId` and `createdByUserId` stay. It does not run `prisma generate` as part of the change and does not run `prisma db push`. It does not need `--accept-data-loss`, and it does not add that flag back to `vercel.json`.
- **`openapi.json`.** `T56` corrects the summary string at `openapi.json:2801` to `"Update the accepted partner's set weight and reps"` (the old text claims a mirror this task removes) and runs `mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` then `cd mobile && npx orval` in the same task. No request or response shape changes. The acceptance gate asserts `git diff --stat -- openapi.json mobile/src/api/generated` lists exactly two files: `openapi.json` (one line, the summary) and `mobile/src/api/generated/api.ts` (the two matching JSDoc lines at `:3877` and `:3929`). `mobile/src/api/generated/**` is never hand-edited; orval is the only writer. A discovered shape change carries the orval step in the same task, per AGENTS.md section 2.2.
- **Node on `PATH`.** Every npm command is prefixed with `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **Commits.** Every commit uses `git -c user.name=... -c user.email=... commit`. Git config is not modified. Git identity is unset, so a plain `git commit` fails.
- **Web gates.** Run `npx vitest run` (full suite, with the rewritten independence tests), `npx tsc --noEmit 2>&1 | grep -v '^mobile/'` with no new error beyond the pre-existing `app/api/scan-label/route.ts` errors (run `npx prisma generate` first if the stale-client noise from the T39/T52 evidence appears), and `npx eslint -c eslint.ssr.config.mjs` on the touched files.
- **Mobile gate.** Run `cd mobile && npx tsc --noEmit` because `mobile/app/session/[id]/index.tsx` changes. Then do the named manual check, because `mobile/` has no test runner: open one co-op session on two accounts, A edits A's own set weight, A's own list shows the new value, B's own list keeps B's value for the paired set, and B's partner panel shows A's new value after the 3s poll.
- **E2E.** Run `npx playwright test e2e/coop.spec.ts --workers=1` against `npm run test:db` where `DATABASE_URL` and `AUTH_SECRET` permit, against a freshly started dev server and a reset throwaway database (the `T42` and `T43` evidence records the stale-server failure mode; the `T54` evidence records the Turbopack `Too many open files` workaround). E4 and E12 must stay green: E4 pins structural visibility, E12 pins the deliberate partner write, and a failure in either means the change broke a behaviour that stays. The new E2E pins the divergence.
- **Rendered surfaces.** The row states that no surface was opened unless someone opened it.
- **One task per branch and PR.** The row does not push to `main`. It opens a PR and stops.

### Evidence

- **Branch / PR.** `feat/t56-coop-set-value-independence`, commits `f9bd5ee`, `3b3db8e`, `23753f2`; PR #97.
- **`npx vitest run`** — exit 0, 71 files / 1865 tests passed.
- **`npx tsc --noEmit 2>&1 | grep -v '^mobile/'`** — only the pre-existing `app/api/scan-label/route.ts(45,27)` and `(47,32)` errors.
- **`npx eslint -c eslint.ssr.config.mjs` on the touched files** — exit 0.
- **`cd mobile && npx tsc --noEmit`** — exit 0.
- **`git diff --stat main...HEAD -- openapi.json mobile/src/api/generated`** — 2 files: `openapi.json` (1 line, summary string) and `mobile/src/api/generated/api.ts` (2 JSDoc lines at `:3877`, `:3929`), regenerated with `npx --yes orval@8.57.0`.
- **`npx playwright test e2e/coop.spec.ts --workers=1`** — run twice (before and after `3b3db8e`) against `npm run test:db:reset`, `prisma db push` exit 0, fresh `npx next dev --webpack` with polling: 12 passed, 1 failed. E4, E12 and the new E13 pass. E9 fails 401 at `linkPartners` because its test body never signs up the accounts; identical source on `main` (pre-existing).
- **Reviews.** `review-1` no blocking (6 Low), `rule-auditor-1` 5 items (the rule 2 where-clause gap fixed in `3b3db8e`; the orval-generated client is sanctioned by section 2.2), `security-reviewer-1` 0 Critical/High/Medium, 3 Low (the where-clause gap fixed in `3b3db8e`), `review-2` no blocking (7 Low, doc wording fixed in `23753f2`).
- **Not run.** Mobile manual check M1 (no device or emulator). No rendered web surface was opened by hand; E13 rendered the session screen in the E2E browser.
