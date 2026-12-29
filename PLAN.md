# PLAN — run `20261228-cut-prereqs`

## 1. Request

Jon and his wife are starting a 10 lb cut over 10-20 weeks and need six prerequisites in the
FitTrk web app first, in three workstreams. **A. Shared library + permissions:** the two
accounts share one exercise database and one food database, each partner can adjust the
other's entries, and a permission control governs that. **B. Co-op logging:** a workout
logged once records for both people, and a meal eaten together is tracked once, so neither
re-enters the same data. **C. Second account + protein minimum:** a minimum-protein indicator
on the food tracking progress bar, plus a second account for his wife with all metrics and
estimates that are more accurate for women. Scope is confirmed; this plan does not re-open it.

Three decisions were confirmed by Jon after the first draft and are now binding:

1. **Permission granularity:** per-direction toggles. `Partnership` stores `canWriteAtoB` and
   `canWriteBtoA`, both default `true`.
2. **Co-op workout timing:** **live shared session.** Both partners see one session as it
   happens, with sets appearing in real time. This replaces the earlier mirror-at-finish
   design and is a materially larger build.
3. **Mobile parity:** included. `mobile/src/utils/macros.ts` keeps its own `calcTargets`, so
   without parity one account shows two different protein targets.

## 2. Current state

Everything is single-user today. There is no sharing relation anywhere in the schema.

- `prisma/schema.prisma` — `Exercise` (`:67-83`) and `Food` (`:151-167`) carry `userId String?`
  where `null` means a shared *starter* row (`isCustom: false`), not a partner's row.
  `WorkoutSession` (`:118-133`), `DailyLog` (`:181-191`) and `WeightLog` (`:193-201`) are
  strictly one owner. `DailyLog` and `WeightLog` are `@@unique([userId, date])`.
  `SetLog` (`:134-149`) has no link column: `sessionId`, `exerciseId`, `order`, `setNumber`,
  `weight`, `reps`, `completed`, `rpe`. `UserSettings` (`:208-222`) has weight, mode, deficits,
  multipliers, `weightUnit`, `restTimerDefault` — and no sex or body-composition field.
- `lib/ownership.ts` — `usableBy(userId)` returns `OR: [{ userId: null, isCustom: false }, { userId }]`;
  `writeGuard(row, userId, kind)` is synchronous and returns 403 for starter rows, 404 for
  anyone else's row. `exercisesUsable(ids, userId)` reuses `usableBy`.
- `lib/nutrition.ts` — `calcTargets` already returns both `proteinTarget` (`:54`) and
  `proteinMin` (`:55`) from `proteinMultiplier` / `proteinMinMultiplier`. `SettingsData`
  (`:32-40`) has no sex field. `calcEntryNutrition` is per-entry and unaffected.
- Read routes: `app/api/foods/route.ts:10-20`, `app/api/exercises/route.ts:10-19` both inline
  the same `OR` filter instead of calling `usableBy`. Write routes:
  `app/api/foods/[id]/route.ts`, `app/api/exercises/[id]/route.ts` call `writeGuard`.
  Usability checks: `app/api/daily-log/route.ts:31`, `app/api/sessions/[id]/sets/route.ts:22`,
  `app/api/workouts/route.ts:34`, `app/api/workouts/[id]/route.ts:72`.
- Meal writes: `app/api/daily-log/route.ts:25-49` (POST creates the entry; the GET at `:16-21`
  still `create`s the day instead of upserting), `app/api/daily-log/[id]/route.ts` (PUT/DELETE,
  ownership via `dailyLog.userId`).
- Workout writes: `app/api/sessions/route.ts:41-110` (POST refuses a second active session with
  409 at `:48-57`, keyed on `{ userId, finishedAt: null }`), `app/api/sessions/[id]/route.ts:25-81`
  (PUT finishes the session and updates sets), `app/api/sessions/[id]/sets/route.ts` (POST
  creates a `SetLog`; PUT updates by `setId` scoped through `session: { userId }`; DELETE
  `deleteMany` by `exerciseId`).
- UI: `app/(app)/today/_components/today-view.tsx` — local `Bar` component (`:114-128`), bars
  rendered at `:142-149`, add/edit sheet at `:203+`. `app/(app)/settings/_components/settings-view.tsx`
  — numeric `Field` rows, no select control. `app/(app)/settings/_components/food-database-section.tsx`
  and `exercise-database-section.tsx` — the two library CRUD panels.
  `app/session/[id]/_components/session-view.tsx` — the live workout screen.
- `app/api/signup/route.ts:26-35` already creates `UserSettings` for a new account with
  `weightLb: 165, mode: 'cut'`.
- `openapi.json` is hand-maintained and lists 20 paths; `mobile/src/api/generated/**` is
  produced from it by orval. `mobile/src/utils/macros.ts:38-43` is a **second, independent**
  `calcTargets` used by `mobile/app/tabs/index.tsx:37`.
- `vercel.json` runs `prisma generate && prisma db push && next build` with no
  `--accept-data-loss`.

## 3. Approach

**Sharing is a grant table, not a column on `Food`/`Exercise`.** Add
`Partnership { userId, partnerId, status, canWriteAtoB, canWriteBtoA }` with
`@@unique([userId, partnerId])`, one row per direction, created as a mutual pair in a
transaction. A row means "`userId` may read `partnerId`'s library rows, and may write them
when the direction flag for that side is true". `pending` grants nothing; `accepted` grants
access. This keeps `userId` on `Food`/`Exercise` meaning *creator*, so no populated column is
dropped, no backfill is needed, and `db push` stays non-destructive. `usableBy` and
`writeGuard` become partnership-aware in `lib/ownership.ts`; the four inline `OR` filters
collapse into `usableBy`.

Rejected: a `householdId` column on `Food`/`Exercise` (needs a backfill and a nullable FK on
two populated tables for a two-person household); a single symmetric
`canEditPartnerLibrary` flag (cannot express "she may edit mine, I may not edit hers" — Jon
confirmed per-direction); reusing `userId: null` as "shared" (it already means starter rows
and is read-only by design).

**Co-op meal is mirror-on-write with a link column.** A meal eaten together becomes two
`FoodEntry` rows — one in each `DailyLog` — linked by a self-relation `coopEntryId`, written in
one transaction with the partner's `DailyLog` upserted on `(userId, date)`. Every read route
keeps its existing `session.user.id` scope untouched, which is why this shape was chosen: the
scope rule in AGENTS.md stays literally true for all reads, and only the write path that
creates twins needs the partner id. Edits and deletes propagate across the link inside the
same handler that already owns the write.

Rejected: a `coopGroupId` on `DailyLog` with read-side unions (breaks the `session.user.id`
scope rule on every read route and collides with `@@unique([userId, date])`); duplicating rows
with no link (twins drift silently on the first edit).

**Co-op workout is a live shared session, built on the same twin-row shape.** Two
`WorkoutSession` rows, one per partner, linked by a self-relation `coopSessionId`. Each
partner works in their **own** session row, so every read route keeps its `session.user.id`
scope and no cross-user read is introduced. Liveness comes from per-set mirroring, not from
shared rows: `SetLog` gains a nullable `coopSetId` self-relation, and every set write
(POST / PUT / DELETE in `app/api/sessions/[id]/sets/route.ts`) writes the caller's row and its
twin in one transaction. Each client then polls its own session and sees the partner's sets
appear.

Joining: `POST /api/sessions` currently returns 409 for any second active session by the same
user (`:48-57`). It is reworked so a request carrying a partner's active `sessionId` joins
that session — creating the caller's twin row and copying the current `SetLog` rows — instead
of being rejected. The 409 is preserved for a genuinely unrelated second session by the same
user, i.e. when no joinable partner session is named or the named session is not an accepted
partner's.

**Transport: polling, 3-second interval, on the caller's own session.** Chosen over SSE
because a workout runs 45-60 minutes and a session-length SSE connection sits past the
function duration cap this app deploys under (`vercel.json`), while polling is stateless,
reuses the existing `GET /api/sessions/[id]` payload, and needs no new endpoint. It also keeps
the mobile path to a react-query `refetchInterval` instead of a second streaming client. SSE
was the alternative: `/api/scan-label` already streams SSE and `customFetchStream` is the
XHR-based mobile path, but that would add a long-lived connection and a new endpoint for a
payload that is already small and already scoped.

Rejected: mirror-at-finish (Jon confirmed live); a `coopGroupId` on `WorkoutSession` with
read-side unions (breaks the `session.user.id` scope rule and needs a presence channel).

**Protein minimum is UI only.** `calcTargets` already returns `proteinMin`. `Bar` gains an
optional `min` prop that draws a marker and a "min met / below min" state; the protein bar
passes `targets.proteinMin`. No schema, no API.

**Women's estimates are a settings field plus a multiplier path.** Add
`sex String @default("male")` to `UserSettings` — additive with a default, so existing rows
keep today's numbers and `db push` needs no data loss flag. `calcTargets` takes `sex?` as an
optional field (so `stats-view.tsx` and `today-view.tsx` keep compiling) and applies a
documented, tested constant set from `lib/nutrition.ts`. `settings-view.tsx` gets a select
control; `/api/signup` seeds `sex`. `mobile/src/utils/macros.ts` mirrors the same constants so
one account does not get two different targets.

## 4. Risks

- **Concurrent set writes on one live session.** Both partners can write sets at the same
  moment, and each write touches two rows in two sessions. Mitigation: every set write is a
  single `prisma.$transaction` that writes the caller's `SetLog` and the twin together, so a
  half-mirrored set cannot commit; the twin is located by `coopSetId`, not by
  `(order, setNumber)`, so two simultaneous inserts cannot collide on a match key; `order` is
  computed inside the transaction from the caller's session only, so the two partners cannot
  fight over one counter. T13 ships a test that fires two concurrent POSTs and asserts both
  twins exist.
- **A partner leaves mid-session.** If one side finishes or abandons, the other's twin keeps
  receiving writes into a session that will never be finished. Mitigation: finishing a session
  (`PUT /api/sessions/[id]`) finishes the twin in the same transaction; a twin whose partner
  session is already finished is closed rather than written to, and the write still succeeds
  for the caller. T13 and T14 ship tests for "partner finished first" and "partner session
  deleted". Deleting a session cascades its `SetLog` rows, so the twin's `coopSetId` must be
  `onDelete: SetNull` to avoid a cascade failure.
- **Twin drift.** Two rows per co-op log can diverge if a write path forgets to propagate.
  Mitigation: propagation lives in the same handler as the write, and each co-op task ships
  tests for create, edit and delete on both sides.
- **`writeGuard` signature change.** It is synchronous today and called from four routes.
  Mitigation: T4 updates every call site in the same change and keeps the 403-on-starter-row
  and 404-on-foreign-row contract.
- **Schema ordering.** T1, T5, T7 and T10 all edit `prisma/schema.prisma`, so no two may run in
  parallel even where neither depends on the other. Mitigation: the Order section puts each in
  a different wave.
- **`db push` on a shared database.** All schema additions are new nullable columns, a new
  table, or a column with a default. Nothing is dropped or renamed, so `vercel.json`'s
  `prisma db push` succeeds without `--accept-data-loss`. Any future change that would drop a
  populated column must fail the deploy rather than delete data.
- **Ambiguity — permission granularity. RESOLVED by Jon:** per-direction `canWriteAtoB` /
  `canWriteBtoA`, both default `true`.
- **Ambiguity — when a co-op workout is mirrored. RESOLVED by Jon:** live shared session, sets
  visible to both as they are logged. The earlier mirror-at-finish interpretation is withdrawn.
- **Ambiguity — how much of the women's adjustment is data vs. code.** The request says
  "estimates that are more accurate for women" without naming a formula. **Interpretation
  chosen:** a `sex` field plus a small, documented, unit-tested constant set applied inside
  `calcTargets`; no body-fat or BMR model is introduced. The constants are a starting point Jon
  can tune per account through the existing multiplier fields.
- **Ambiguity — mobile. RESOLVED by Jon:** included. T11 stays, and the live-session work adds
  T15 so the mobile session screen is not stale.
- **Pre-existing `create` on `DailyLog`.** `app/api/daily-log/route.ts:16-21` creates the day
  instead of upserting, against the `(userId, date)` unique rule. T5 touches that file and
  converts it to `upsert`; it is not widened beyond that line.
- **`openapi.json` is hand-maintained.** Five tasks change it. Each carries the orval
  regeneration step, and `mobile/.api/openapi.json` must be copied first or `npx orval` fails.

## 5. Out of scope

- The Monday shoulders / Wednesday arms / Friday abs + legs schedule and weigh-in-on-workout-days
  reminders. No recurrence or scheduling model is added; the existing template + session flow
  covers the three sessions.
- Presence indicators, "partner is typing", live cursors, and push notifications during a live
  session. Sets propagate; presence does not.
- Sharing `WorkoutTemplate`, `WeightLog`, `DailyLog` targets, or `UserSettings` between accounts.
  Only `Food` and `Exercise` libraries are shared, plus the two co-op log paths.
- A body-fat, BMR or Katch-McArdle model; the sex adjustment stays a multiplier set.
- Any change to `vercel.json`, `--accept-data-loss`, or the deploy command.
- Any edit to the system-managed files listed in AGENTS.md.
- Reworking the pre-existing lint baseline or the `mobile/` type noise described in AGENTS.md.
