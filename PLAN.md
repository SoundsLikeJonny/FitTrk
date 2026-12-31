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

## Run 20261229-surface-parity

### 1. Request

Jon added AGENTS.md hard rule 17 and section 2.2 "Surface parity (binding)" on 2026-12-29. A
feature added to the web app must also be added to the mobile app in the same task. The reverse
also holds. Parity covers the UI and the behavior, not only the API. He then asked for the mobile
counterparts of the recent web features where the mobile UI and the feature implementation do not
exist. Scope is confirmed. This run does not re-open it and does not ask him to re-confirm.

### 2. Current state

Four gaps remain on `main` at `a913c10`. All four are UI-only. No gap needs a schema change. No
gap needs a new `openapi.json` path.

**Gap 1 — partner settings UI, missing on mobile.** The web surface is
`app/(app)/settings/_components/partner-section.tsx` plus `partner-invite-form.tsx`.
`app/(app)/settings/_components/settings-view.tsx` imports the section at line 7 and renders it at
line 96. Tests sit beside both files. `mobile/app/tabs/settings.tsx` holds no partner code. The
transport is complete. `openapi.json` lists `/api/partner` at line 711, `/api/partner/accept` at
844, `/api/partner/decline` at 943 and `/api/partner/permissions` at 1042. The generated client
carries `useGetPartner` at line 954, `useInvitePartner` at 1059, `useAcceptPartnerInvite` at 1129,
`useDeclinePartnerInvite` at 1199 and `useUpdatePartnerPermissions` at 1269.

**Gap 2 — co-op meal share toggle, missing on mobile.**
`app/(app)/today/_components/today-view.tsx` holds `coop` state at line 37 and sends
`{ coop: true }` at line 66. It renders the "Share with partner" Switch at lines 241-242 and the
`CoopBadge` at line 162. `mobile/app/tabs/index.tsx` holds no co-op code.
`mobile/app/food-picker.tsx` holds the mobile add-food sheet and sends no `coop` field.
`openapi.json:432` already carries `coop` in the add-entry body.
`mobile/src/api/generated/schemas/addFoodEntryBody.ts:9` carries it too.

**Gap 3 — protein minimum indicator, missing on mobile.**
`app/(app)/today/_components/macro-bar.tsx` takes `min` at line 8 and computes `minPct` at line 22.
It renders the `at-min` and `below-min` states at lines 31-38 and a `data-min-marker` element at
line 90. `mobile/app/tabs/index.tsx` draws its own inline `macroBar` styles at lines 149-152 and
never reads `targets.proteinMin`. `mobile/src/utils/macros.ts` returns `proteinMin` at line 94.
`lib/nutrition.mobile-parity.test.ts` already pins the two target modules, `proteinMin` included.

**Gap 4 — co-op workout join UI, missing on both surfaces.** `POST /api/sessions` joins an accepted
partner's active session when the body names a `sessionId`. The code is
`app/api/sessions/route.ts:45-120`. `openapi.json:1894` already carries `sessionId` in the request
body. No screen offers the action. `app/(app)/workouts/_components/workouts-view.tsx`,
`app/session/[id]/_components/session-view.tsx` and `mobile/app/tabs/workouts.tsx` hold no join
code. No route returns the partner's active session id today. `GET /api/sessions?active=true`
returns the caller's own session only, and `GET /api/partner` returns `{ partnership }` only.

Already at parity, not redone: `sex` in mobile settings (T11), the history `CoopBadge` (T17) and
the mobile live-session `refetchInterval` (T15).

### 3. Approach

Four rows, `T20` to `T23`. The ids continue from `T19`, so no id collides with `T1` to `T19` or
`T13b`. Specs go to `.agents/specs/T20.md` to `.agents/specs/T23.md`, which do not collide.

**Gap 4 is one task, not two.** Rule 17 makes the two surfaces one deliverable. A web row and a
mobile row would let either surface ship alone. One row names both surfaces and carries a check for
each. The row title records the decision.

**Gap 1 is `mobile-only`.** The web partner section shipped in T2 and its tests exist. T20 adds the
missing mobile screen only. The row records the reason.

**Gap 2 is `mobile-only`.** The web toggle and badge shipped in T6. T21 adds the mobile toggle and
the mobile shared badge. The row records the reason.

**Gap 3 is `mobile-only`.** The web `min` prop shipped in T9. T22 adds the marker and the two states
to the mobile Today card. The row records the reason.

**Gap 4 needs one transport addition.** No route returns the partner's active session id. T23 adds
a nullable `partnerActiveSessionId` to the `GET /api/partner` response. The partner section already
reads that route on both surfaces, so the addition costs one read and no new path. T23 updates
`openapi.json` and regenerates the mobile client.

Rejected: a single row for all four gaps. It would exceed one reviewable change and one PR.
Rejected: a mobile test runner. `mobile/` has no runner, and adding one is a separate decision.
Rejected: a new `GET /api/sessions?partnerActive=true` path. It adds a path and a second poll for
one field.

### 4. Risks

- **Mobile has no test runner.** A mobile check is `cd mobile && npx tsc --noEmit` plus a named
  manual check. Mitigation: every row names the screen and the action the checker performs.
- **A rendered surface stays unverified without a human.** A passing unit test does not verify a
  screen. Mitigation: every row states in its acceptance criteria that the surface was not visually
  verified unless someone opened it.
- **`mobile/src/api/generated/**` is system-managed.** A hand edit there is a rule 5 breach.
  Mitigation: no row edits it. Only T23 changes `openapi.json`, so only T23 runs orval.
- **Two rows touch `mobile/app/tabs/index.tsx`.** T21 adds the shared badge and T22 adds the protein
  marker. Mitigation: the Order section runs them serially, T21 first, then T22.
- **Gap 4 touches both surfaces in one row.** The row is larger than the others. Mitigation: the row
  splits into two commits on one branch and one PR. `review` runs at the 200-line mark.
- **Ambiguity — the mobile partner screen placement.** The request does not name a mobile screen.
  **Interpretation chosen:** a Partner section inside `mobile/app/tabs/settings.tsx`, below the save
  button, matching the web order at `settings-view.tsx:96`.
- **Ambiguity — the mobile join entry point.** The request does not name a control.
  **Interpretation chosen:** a "Join partner's workout" action on `mobile/app/tabs/workouts.tsx` and
  on `app/(app)/workouts/_components/workouts-view.tsx`. Both show it only when `GET /api/partner`
  returns `status: 'accepted'` and a non-null `partnerActiveSessionId`.
- **Ambiguity — how the UI learns the partner's session id.** No route returns it today.
  **Interpretation chosen:** a nullable `partnerActiveSessionId` on the `GET /api/partner` response,
  with the orval step in T23. This changes `openapi.json`, so it is recorded here rather than
  assumed. If Jon prefers a separate route, only T23 changes.
- **Ambiguity — the mobile shared badge.** The gap inventory names the web `CoopBadge` at
  `today-view.tsx:162`. **Interpretation chosen:** T21 adds the same badge to the mobile Today rows
  in `mobile/app/tabs/index.tsx`, because the badge is part of the co-op meal feature.

### 5. Out of scope

- A mobile test runner, a mobile CI job, or a new Playwright suite.
- Any change to `prisma/schema.prisma`. All four gaps are UI-only.
- Any change to `vercel.json`, `--accept-data-loss`, or the deploy command.
- Any edit to the system-managed files listed in AGENTS.md.
- The `sex` field, the history `CoopBadge` and the mobile `refetchInterval`. Those are at parity.
- Reworking the pre-existing lint baseline or the `mobile/` type noise.

## Run 20261230-issue-43-mobile-edit-food-entry

### 1. Request

Issue #43 asks for a mobile edit of a food entry on Today. A tap on an entry must let the user
change the multiplier and the grams. The change must use the existing `PUT /api/daily-log/[id]`
contract. The web edit control and the route already ship. The row is `mobile-only`. Scope is
confirmed, and this run does not re-open it.

### 2. Current state

- `app/(app)/today/_components/today-view.tsx:158` opens the detail sheet on a row tap. The Edit
  button at `:203` calls `startEdit` at `:89`. `confirmEdit` at `:98` sends `{ multiplier, amountG }`
  to `PUT /api/daily-log/${id}` at `:102-105`.
- `app/api/daily-log/[id]/route.ts:14` holds the PUT. It scopes the entry through `dailyLog.userId`
  at `:8-12`. It mirrors `multiplier` and `amountG` to the co-op twin inside one transaction at
  `:31-38`.
- `openapi.json:449` lists the path, and its request body carries `multiplier` and `amountG`.
  `mobile/src/api/generated/api.ts:647` exports `useUpdateFoodEntry`.
- `mobile/app/tabs/index.tsx:98-124` renders each entry. The only control is the trash `Pressable`
  at `:116-121`, which calls `handleDelete` at `:78`. No edit control exists.
- `mobile/app/food-picker.tsx:52-57` sends `foodId`, `multiplier`, `date` and `coop`. It sends no
  `amountG`.

### 3. Approach

One row, `T28`. The mobile Today entry card gains a tap target on its content area. The tap opens
an edit sheet with the multiplier presets, a multiplier input, a grams input and a Save button.
Save calls `useUpdateFoodEntry` with `{ multiplier, amountG }`. The sheet closes and `refetch()`
runs.

Rejected: route to `mobile/app/food-picker.tsx` with an `entryId` param. That screen is the add
flow and holds no grams field. Rejected: a new mobile route. One screen change is smaller and keeps
the entry in place. Rejected: a second task for `amountG` in the add flow. It is out of scope for
`T28`.

### 4. Risks

- **The tap target collides with the trash button.** The trash `Pressable` sits inside the card at
  `mobile/app/tabs/index.tsx:116`. Mitigation: the tap target covers the content `View` only, and
  the trash keeps its own handler.
- **The row cites `:203`, not `:206`.** The request named `today-view.tsx:206` for the web edit
  control. Line `:206` is the closing tag of the detail sheet, and the Edit button is at `:203`.
  The row cites `:203`. This is a correction, not a scope change.
- **`mobile/` has no test runner.** Mitigation: the row records `cd mobile && npx tsc --noEmit`
  plus a named manual check as its evidence.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.
- **Ambiguity — the mobile edit control placement.** The request does not name a control.
  **Interpretation chosen:** an edit sheet inside `mobile/app/tabs/index.tsx`, matching the web
  detail sheet at `today-view.tsx:181-207`.
- **Ambiguity — the grams default.** The request does not name a default. **Interpretation
  chosen:** `entry.amountG ?? entry.food.typicalG`, the same rule as the web `startEdit` at `:93`.

### 5. Out of scope

- `amountG` in the mobile add flow at `mobile/app/food-picker.tsx:52-57`. Recorded, not fixed.
- Any change to `prisma/schema.prisma`, `openapi.json` or `mobile/src/api/generated/**`.
- Any change to `vercel.json` or `--accept-data-loss`.
- A mobile test runner or a mobile CI job.
- The web edit control. It ships.
## Run 20261230-library-edit

### 1. Request

Issue #44 asks for in-place edit and delete of shared starter library rows. A signed-in user must
change or remove a starter food and a starter exercise. Both surfaces must carry the foods change.
The exercise library is web-only today, because `mobile/` has no exercise library screen.

**Product decision, binding.** Shared starter rows become editable and deletable in place by any
signed-in user. Last write wins. Private rows keep the owner and partner guard, so the IDOR
guarantee in rule 2 stays intact. A delete of a referenced row returns 409, not 500. AGENTS.md
rule 2 and section 12 are amended in the T29 PR.

### 2. Current state

- `lib/ownership.ts` — `writeGuard` returns `sharedReadOnly(kind)` (403) when `row.userId === null`.
  `sharedReadOnly` sits at `:38-43`. The partner branch and the final `notFound()` follow it.
- `app/api/foods/[id]/route.ts` and `app/api/exercises/[id]/route.ts` call `writeAccessFor`, then
  `writeGuard`, then `prisma.food.delete` / `prisma.exercise.delete`. Neither checks a reference.
- `prisma/schema.prisma` — `FoodEntry.food` (`:189`), `SetLog.exercise` (`:147`) and
  `TemplateExercise.exercise` (`:109`) carry no `onDelete`. Prisma defaults to `Restrict`, so a
  referenced delete throws P2003 and the route returns 500.
- `app/(app)/foods/_components/foods-view.tsx:63-64` — `editable()` returns true for `mine` and for
  a permitted `partner` row only. A `starter` row renders no controls.
- `app/(app)/settings/_components/exercise-database-section.tsx:104-105` — the same rule.
- `mobile/app/tabs/foods.tsx:168-169` — the controls gate on `item.isCustom`. A starter row has
  `isCustom: false`, so it renders no controls. The badge at `:160-165` reads `isCustom` too.
- `openapi.json` documents `PUT` and `DELETE` on `/api/foods/{id}` (`:193`) and
  `/api/exercises/{id}` (`:1399`) with 200 and 401 only. No 403 and no 409.
- `mobile/` has no exercise library screen. `useListExercises` has no caller outside the generated
  client (`mobile/src/api/generated/api.ts:1513`).
- `mobile/app/tabs/_layout.tsx` registers four screens: `index`, `workouts`, `history`, `settings`.
  `mobile/app/tabs/foods.tsx` exists and has no `Tabs.Screen` entry.

### 3. Approach

Two rows.

**T29 — the contract and both food surfaces.** `writeGuard` stops returning 403 for a starter row
and returns null. `sharedReadOnly` loses its only caller, so T29 removes the export and its test.
Both `[id]` routes count the referencing rows before the delete and return 409 with a message.
Web `foods-view` and `exercise-database-section` add `starter` to `editable()`. Mobile `foods.tsx`
gates on `owner` instead of `isCustom`, and reads the badge from `owner` too. `openapi.json` gains
the 409 response on both delete operations, and T29 runs orval.

**T30 — the mobile exercise library.** A new `mobile/app/tabs/exercises.tsx` screen with add, edit
and delete through the generated client, registered in `mobile/app/tabs/_layout.tsx`. It is
`mobile-only` because the web editor already exists.

Rejected: one row for both. T29 already changes two routes, two web components, one mobile screen
and the contract. A third screen makes the row larger than one reviewable change.
Rejected: a soft delete with a `deletedAt` column. It needs a schema change and a filter on every
read.
Rejected: a 409 on the starter-row guard instead of allowing the write. It keeps the feature out.

### 4. Risks

- **A starter row is shared by every account.** One user's edit changes the row for all.
  Mitigation: the product decision above accepts last write wins.
- **A referenced delete throws P2003 and returns 500 today.** Mitigation: T29 counts the
  referencing rows first and returns 409 with a message that names the reference.
- **`writeGuard` is the IDOR guard.** A careless edit can allow a third user's row. Mitigation: T29
  keeps the `access.partnerId === row.userId` branch and the final `notFound()`. The tests at
  `lib/ownership.writes.test.ts:91` and `app/api/foods/[id]/route.test.ts:133` must stay green.
- **`sharedReadOnly` removal.** It is exported and tested. Mitigation: T29 removes the export, the
  import at `lib/ownership.writes.test.ts:17` and the test at `:70` in the same change.
- **`mobile/` has no test runner.** Mitigation: T29 and T30 each name a manual check, and each
  states that the screen was not visually verified unless someone opened it.
- **`mobile/src/api/generated/**` is system-managed.** Mitigation: only T29 runs orval. No row
  hand-edits the generated client.
- **Ambiguity — the 409 body shape.** The request names the status only. **Interpretation chosen:**
  `{ error: string }`, matching `notFound()` and `sharedReadOnly()`. The generated client already
  types an error body as `Error`.
- **Ambiguity — the mobile exercise screen placement.** The request names no route and no tab.
  **Interpretation chosen:** a fifth tab, `mobile/app/tabs/exercises.tsx`, registered in
  `_layout.tsx`. T30 owns that file. If the owner wants the screen inside Settings instead, only
  T30 changes.

### 5. Out of scope

- Any change to `prisma/schema.prisma`. The 409 replaces a schema change.
- Any change to `vercel.json`, `--accept-data-loss`, or the deploy command.
- Any edit to the system-managed files listed in AGENTS.md.
- A `Tabs.Screen` entry for the existing `mobile/app/tabs/foods.tsx`. It has no tab today and this
  run does not add one.
- The partner-row write rules. They stay as T4 shipped them.
- A mobile test runner, a mobile CI job, or a new Playwright suite.
- Reworking the pre-existing lint baseline or the `mobile/` type noise.

## Run 20261230-issue-52-suggested-foods

### 1. Request

Issue #52 asks for suggested food items on Today, so a repeat meal takes one tap. Both surfaces
must carry the feature. Five decisions are settled and this run does not reopen them. The data
source is the caller's own `FoodEntry` frequency, with shared starter rows as the fallback. The
count is 6, from an optional `limit` param clamped to 1 to 12. The web row sits above the entry
list, and the mobile row sits in the `ListHeaderComponent`. A tap logs one typical serving at once
through `POST /api/daily-log`. The transport is a new path `GET /api/foods/suggested`, not a query
flag on `GET /api/foods`.

### 2. Current state

- `app/api/foods/route.ts:6` — `GET` lists foods through `usableBy(session.user.id, partnerId)`,
  ordered by `name` then `id`, with `take: 500`. It holds no frequency and no ranking.
  `app/api/foods/route.test.ts` sits beside it.
- `app/api/daily-log/route.ts:39` — `POST` takes `date`, `foodId`, `multiplier`, `amountG`, `coop`
  and `coopGroupId`. `multiplier` defaults to 1 and `amountG` defaults to `null`.
- `prisma/schema.prisma:184-199` — `FoodEntry` holds `foodId`, `multiplier`, `amountG`, `order` and
  `coopGroupId`, with `@@index([foodId])` at `:196`. No use count is stored.
- `prisma/schema.prisma:164-182` — `Food` holds `typicalG` at `:172`, `isCustom` at `:173` and
  `userId` at `:174`. A starter row is `userId: null` with `isCustom: false`.
- `lib/ownership.ts:10` — `usableBy(userId, partnerId?)` returns the `OR` filter for starter rows,
  the caller's rows and an accepted partner's rows. `:36` — `libraryOwner(row, userId)` returns the
  `owner` field the list route adds.
- `app/(app)/today/_components/today-view.tsx:33` — `fetchData` fetches `/api/daily-log`,
  `/api/settings` and `/api/foods` in one `Promise.all`. `:60` — `addEntry` posts to
  `/api/daily-log` with `foodId`, `multiplier`, `amountG` and an optional `coop`. `:70` —
  `selectFood` seeds the weight input with `f.typicalG`. `:154-176` — the entry list.
- `mobile/app/tabs/index.tsx:166` — the `FlatList`. `:174` — `ListHeaderComponent` holds the
  summary card. `:9` — imports `useGetDailyLog`, `useDeleteFoodEntry` and `useGetSettings` from the
  generated client. `:63` — `refetch` from `useGetDailyLog`.
- `openapi.json:14` — the `/api/foods` path. `:366` — the `/api/daily-log` path.
- `mobile/src/api/generated/**` is produced by orval from `openapi.json` and is system-managed.

### 3. Approach

One row, `T34`.

**The route.** A new `app/api/foods/suggested/route.ts`. It starts with
`export const dynamic = 'force-dynamic'` before the imports, then `auth()` and a 401. It reads
`limit` from the query string, clamps it to 1 to 12, and defaults to 6. It ranks the caller's own
entries with `prisma.foodEntry.groupBy` on `foodId`, filtered by `dailyLog: { userId }`, ordered by
count descending then `foodId` ascending for a stable tie-break. It then reads those rows with
`prisma.food.findMany` under `usableBy`, so a food the caller can no longer read drops out. It
fills the remaining slots from `userId: null, isCustom: false` starter rows, ordered by `name` then
`id`. The response is an array of `Food` plus `owner`, the same shape `GET /api/foods` returns.

**The web surface.** `today-view.tsx` adds `/api/foods/suggested` to the `fetchData` `Promise.all`
and holds the result in state. It renders a Suggested chip row above the entry list at `:154`. A
chip shows the name, the typical grams and the calories. A tap calls the existing `addEntry` with
`multiplier: 1` and `amountG: food.typicalG`.

**The mobile surface.** `mobile/app/tabs/index.tsx` calls the regenerated
`useGetSuggestedFoods` hook and renders the same chip row inside the existing `ListHeaderComponent`
at `:174`, below the summary card. A tap calls `useCreateFoodEntry` with `multiplier: 1` and
`amountG: food.typicalG`, then `refetch()`.

**The contract.** `openapi.json` gains the `GET /api/foods/suggested` path with the `limit`
parameter, the 200 array of `Food` and the 401. `T34` then runs
`mkdir -p mobile/.api && cp openapi.json mobile/.api/openapi.json` and `cd mobile && npx orval`.

Rejected: a `sort=frequent` flag on `GET /api/foods`. The settled decision names a new path, and a
flag would mix two contracts on one 500-row list route.
Rejected: a stored `useCount` column on `Food`. It needs a schema change and a write on every
entry.
Rejected: ranking the `GET /api/foods` payload on the client. That payload is capped at 500 rows
and holds no frequency.
Rejected: a new POST route for the tap. `POST /api/daily-log` already takes `foodId`, `multiplier`
and `amountG`.

### 4. Risks

- **A ranked food can become unreadable.** A revoked partnership leaves old entries that name the
  ex-partner's food. Mitigation: the `findMany` filters through `usableBy`, and the route fills the
  free slots from the starter fallback.
- **The ranking can be nondeterministic on a tie.** Mitigation: order by count descending, then
  `foodId` ascending.
- **`limit` can arrive malformed.** Mitigation: clamp to 1 to 12, default to 6, and treat a
  non-numeric value as absent.
- **One row covers two surfaces and the contract.** Mitigation: two commits on one branch, and a
  `review` pass at the 200-line mark.
- **`mobile/src/api/generated/**` is system-managed.** Mitigation: only orval writes it, and no
  hand edit lands there.
- **Ambiguity — the "typical serving" amount.** The request does not name the amount.
  **Interpretation chosen:** `multiplier: 1` with `amountG: food.typicalG`, the same rule the web
  `selectFood` uses at `today-view.tsx:70`.
- **Ambiguity — the chip content.** The request does not name the fields. **Interpretation
  chosen:** name, typical grams and calories, matching the picker row at `today-view.tsx:249`.
- **Ambiguity — co-op on a suggestion tap.** The request does not name it. **Interpretation
  chosen:** the tap logs an unshared entry, because the chip row carries no share toggle.
- **Ambiguity — the issue body.** This plan was written from the task brief, and the body of issue
  #52 was not read. The five settled decisions above come from the brief. If the issue body names a
  different count or a different placement, only `T34` changes.

### 5. Out of scope

- Any change to `prisma/schema.prisma`. No row runs `prisma generate` or `prisma db push`.
- Any change to `vercel.json`, `--accept-data-loss`, or the deploy command.
- Any edit to the system-managed files listed in AGENTS.md.
- A share toggle on the suggestion chip row.
- A manual pin, hide or reorder control for a suggestion.
- A change to the `GET /api/foods` contract or its 500-row cap.
- A mobile test runner, a mobile CI job, or a new Playwright suite.
- Reworking the pre-existing lint baseline or the `mobile/` type noise.

## Phase 21 — T33 mobile in-app update check

### 1. Request

Issue #54 asks for an in-app update check on mobile. The app must find the highest `build-<n>`
release. It must compare that number with the build number baked in at build time. Settings must
show an update row that opens the APK asset URL. The row is `mobile-only`. Scope is confirmed, and
this run does not re-open it.

### 2. Current state

- `.github/workflows/mobile-apk.yml:109` publishes a release with tag
  `build-${{ github.run_number }}` and `prerelease: true`. Line `:95` names the asset
  `FitTracker-build-<n>-release.apk`.
- `ci/github-workflows/mobile-apk.yml` is the staged duplicate. It carries the same tag at `:110`
  and the same asset name at `:96`.
- Neither workflow sets `EXPO_PUBLIC_APP_BUILD`. A repo-wide search finds no occurrence of that
  name. The build number is not baked in today.
- `mobile/app.json` holds `version: "1.0.0"` and `android.versionCode: 1`. Neither value tracks the
  release number.
- `mobile/src/utils/` holds `format.ts` and `macros.ts`. There is no `appUpdate.ts`.
- `mobile/app/tabs/settings.tsx` ends with the Sign Out `Pressable`. It holds no update row.
- `mobile/package.json` lists `expo-web-browser` at `~15.0.11` and `expo-constants` at `~18.0.13`.
  `mobile/app.json` lists `expo-web-browser` in `plugins`.
- `mobile/` has no `test` script and no jest config, so no unit test runs there.

### 3. Approach

One row, `T33`. `mobile/src/utils/appUpdate.ts` exports a pure `pickLatestBuild(releases)` and a
`checkForUpdate()` that fetches the releases list. The pure function parses each `tag_name` against
`^build-(\d+)$`. It returns the highest number with its APK asset URL. `checkForUpdate()` compares
that number with `Number(process.env.EXPO_PUBLIC_APP_BUILD)`.

Settings gains an Update section below Partner. It shows the current build, the latest build and an
"Open download" control. The control calls `WebBrowser.openBrowserAsync(apkUrl)`.

Rejected: `expo-updates`. `mobile/app.json` sets `updates.enabled: false`, and the APK is signed
with the debug key, so an OTA bundle cannot replace it. Rejected: a new API route on the web app.
The releases list is public and needs no session. Rejected: a check on app start. The request names
a settings row.

### 4. Risks

- **`EXPO_PUBLIC_APP_BUILD` is unset.** No workflow sets it, so the baked value is `undefined` and
  every check reports an update. Mitigation: the spec must add
  `EXPO_PUBLIC_APP_BUILD: ${{ github.run_number }}` to the `env:` block of both workflow copies.
  The row must treat an absent value as unknown, not as build 0.
- **The unauthenticated GitHub API is rate limited.** It allows 60 requests per hour per IP.
  Mitigation: one request per Settings focus, a cached result and a stated failure message.
- **`/releases` returns prereleases.** The workflow publishes with `prerelease: true`, and
  `/releases/latest` excludes a prerelease. Mitigation: the row reads `/releases`, which the title
  already names.
- **`mobile/` has no test runner.** Mitigation: the row records `cd mobile && npx tsc --noEmit`
  plus a named manual check.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.
- **Ambiguity — the update row placement.** The request names Settings only. **Interpretation
  chosen:** a section below Partner and above Save, matching the order in `settings.tsx`.
- **Ambiguity — the build number source.** The request names `EXPO_PUBLIC_APP_BUILD`, and no
  workflow sets it. **Interpretation chosen:** the workflow sets it from `github.run_number`, the
  same value the tag carries. A fallback to `expo-constants` is rejected because `app.json` does
  not track the release number.

### 5. Out of scope

- Any change to `prisma/schema.prisma`, `openapi.json` or `mobile/src/api/generated/**`.
- Any change to `vercel.json` or `--accept-data-loss`.
- A mobile test runner or a mobile CI job.
- In-app download and install of the APK. The row opens the browser only.
- The web surface. It deploys on merge and has no APK.
- A changelog or a release notes screen.
