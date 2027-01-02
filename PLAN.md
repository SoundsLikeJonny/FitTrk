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

## Run 20261230-issue-52-suggested-foods

Renumbered from `T31` to `T34` on rebase: `main` landed `T31` for the shared starter library
(PR #50), plus `T32` and `T33`. This run keeps its own spec at `.agents/specs/T34.md`.

### 1. Request

Issue #52 asks for "suggested" food items on the food page and the Today page, for quick adds of
popular items. The label `Platform: Mobile And Web` makes the two surfaces one deliverable under
rule 17. One task, `T34`, covers the route and the four screens. Scope is confirmed, and this run
does not re-open it.

### 2. Current state

- `app/api/foods/route.ts:6-24` — the GET lists foods through `usableBy`, filters on `q`, orders by
  name and takes 500 rows. It does not rank a food by use.
- `app/api/daily-log/route.ts:30-49` — the POST writes one `FoodEntry` with `multiplier ?? 1` and
  `amountG ?? null`. It sets `order` from a count of the day's entries. A quick add can reuse it
  with multiplier 1.
- `prisma/schema.prisma:184-199` — `FoodEntry` holds `dailyLogId`, `foodId`, `multiplier`,
  `amountG`, `order` and `coopGroupId`. It carries `@@index([dailyLogId])` and
  `@@index([foodId])`. `DailyLog` at `:201-211` carries `@@unique([userId, date])` and
  `@@index([userId])`. A rank over the caller's entries in a date window needs no new column and
  no new index.
- `lib/ownership.ts:11-18` — `usableBy(userId, partnerId)` returns the starter rows, the caller's
  rows and the accepted partner's rows. `libraryOwner` at `:31-34` names the owner of one row.
- `app/(app)/today/_components/today-view.tsx` — `fetchData` at `:47-58` reads `/api/daily-log`,
  `/api/settings` and `/api/foods`. `addEntry` at `:66-73` posts one entry. The "Add Food" button
  sits at `:172`. No suggested strip exists.
- `app/(app)/foods/_components/foods-view.tsx` — `fetchFoods` at `:52-55` reads `/api/foods`. The
  list renders at `:146-171`. No add-to-log control exists, and the view holds no date state.
- `mobile/app/tabs/index.tsx` — `useGetDailyLog({ date: dateStr })` at `:78`, `useGetSettings` at
  `:79` and `useDeleteFoodEntry` at `:80`. The FAB at `:262-268` routes to `/food-picker`. The
  screen does not import `useAddFoodEntry` and holds no suggested strip.
- `mobile/app/tabs/foods.tsx` — `useListFoods({ q })` at `:52`, and the create, update and delete
  hooks at `:53-55`. No add-to-log control exists, and the screen holds no date state.
- `mobile/app/food-picker.tsx:52-57` — `useAddFoodEntry` sends `foodId`, `multiplier`, `date` and
  `coop`. It sends no `amountG`.
- `mobile/src/utils/macros.ts:29-45` — `calcEntryMacros` scales by `effectiveAmount / baseAmount`.
- `openapi.json:14` holds `/api/foods`. `:193` holds `/api/foods/{id}` with PUT and DELETE only. No
  `/api/foods/suggested` path exists. `mobile/src/api/generated/api.ts:152` exports `useListFoods`.

### 3. Approach

One route and four screens. `GET /api/foods/suggested` reads `days` and `limit` as query params.
`days` defaults to 14 and clamps to 1..365. `limit` defaults to 6 and clamps to 1..20. The route
groups the caller's `FoodEntry` rows by `foodId` over the window and orders the groups by count,
highest first. It returns each food row with `owner` and `count`. Every query stays scoped to
`session.user.id`. The route returns an empty array when the caller has no entry in the window, and
the strip hides.

Rejected: rank on the client from `GET /api/daily-log` history. It needs one request per day and it
puts the ranking rule in two surfaces. Rejected: a `useCount` column on `Food`. It needs a schema
change and a write on every entry. Rejected: rank the starter rows by global popularity. It reads
other users' rows and breaks the scope rule.

A quick add posts one entry with multiplier 1 through the existing `POST /api/daily-log`. The web
Today page and the mobile Today screen use the date each screen already shows. The web Foods page
and the mobile Foods screen use `localDateStr()` for today.

### 4. Risks

- **A caller can pass a large `days` or `limit`.** Mitigation: clamp both on the server to 1..365
  and 1..20, and ship a test for each clamp.
- **The strip can name a food the caller can no longer read.** A revoked partnership leaves the
  entry behind. Mitigation: join the ranked ids through `usableBy` and drop a row that fails.
- **`/api/foods/suggested` sits next to `/api/foods/[id]`.** The `[id]` route serves PUT and DELETE
  only, so a wrong match returns 405. Mitigation: the App Router gives a static segment precedence
  over a dynamic one; the spec records one request that confirms the route answers.
- **Ambiguity — the date for a quick add from the Foods page.** The request does not name a date,
  and neither Foods view holds one. **Interpretation chosen:** today from `localDateStr()`.
- **Ambiguity — the multiplier for a quick add.** **Owner decision:** 1.
- **Ambiguity — the ranking window and the result limit.** **Owner decision:** 14 days and 6 rows,
  both clamped, both query params.
- **`openapi.json` is hand-maintained.** Mitigation: the row carries the orval regeneration step,
  and no one edits `mobile/src/api/generated/**` by hand.
- **A unit test does not verify a screen.** Mitigation: the row records one manual check for each
  surface and states that no surface was opened unless someone opened it.

### 5. Out of scope

- Any change to `prisma/schema.prisma`, `prisma generate`, `prisma db push` or
  `--accept-data-loss`.
- A per-user favorite flag, a manual pin or a reorder control.
- A rank across the partnership. The window reads the caller's own entries only.
- A hand edit to `mobile/src/api/generated/**`.
- The `amountG` gap in `mobile/app/food-picker.tsx:52-57`. Recorded, not fixed.

## Phase 22 — T32 mobile exercise library

### 1. Request

The `T31` row leaves the exercise library on the web surface only. The Expo app must list, add, edit
and delete an exercise through the `T31` contract. The row is `mobile-only`, because the web editor
already ships at `app/(app)/settings/_components/exercise-database-section.tsx`. Scope is confirmed,
and this run does not re-open it.

### 2. Current state

- `mobile/app/tabs/_layout.tsx` registers four screens: `index`, `workouts`, `history` and
  `settings`. No exercise screen exists.
- `useListExercises` at `mobile/src/api/generated/api.ts:1513` has no caller. `useCreateExercise`,
  `useUpdateExercise` and `useDeleteExercise` have no caller either.
- `mobile/app/tabs/foods.tsx:18-25` holds a local copy of `partnerRowsEditable`. `lib/partner.ts:47`
  holds the web copy. No test pins the two together.
- `openapi.json` omits `defaultSets` and `defaultReps` from the `Exercise` schema, while
  `prisma/schema.prisma:80-81` carries both columns and `app/api/exercises/[id]/route.ts:26-27`
  writes both.
- `mobile/` has no test runner, so no mobile screen state is covered by a test.

### 3. Approach

One row, `T32`. Two pure modules hold the logic. `mobile/src/utils/libraryAccess.ts` holds the moved
gate. `mobile/src/utils/exerciseForm.ts` holds the form state, the payload mapping, the badge label
and the editable allowlist. Neither module imports `react-native`.

`mobile/app/tabs/exercises.tsx` renders a `FlatList` with a search box, a body-part chip row and one
modal for add and edit. `mobile/app/tabs/_layout.tsx` registers the fifth tab.

Two root vitest files pin the logic. `lib/library-access.test.ts` runs the mobile gate and the
`lib/partner.ts` gate over one fixture set. `lib/exercise-form.test.ts` pins the mapping and the
allowlist.

`openapi.json` gains `defaultSets` and `defaultReps`, and `npx orval` regenerates three schema files.

Rejected: a screen inside Settings. The owner settled a fifth tab on 2026-12-30. Rejected: a schema
change. Both columns already exist. Rejected: a new native dependency. `react-native-paper` and
`Pressable` already cover the form and the chips.

### 4. Risks

- **Five tabs on a 360dp screen.** The bar is `height: 64 + insets.bottom` at
  `mobile/app/tabs/_layout.tsx:30`, so a fifth label can clip. Mitigation: manual check M1 records
  the result, and a clipped label needs an owner decision outside this task.
- **No device and no emulator.** Mitigation: the row records M1 to M7 as unrun and claims no screen
  state.
- **`mobile/src/api/generated/**` is system-managed.** Mitigation: only `npx orval` writes that
  tree, and no hand edit lands there.
- **The `foods.tsx` gate move can change behavior.** Mitigation: `lib/library-access.test.ts` pins
  the mobile copy to `lib/partner.ts` over one fixture set.
- **`openapi.json` was outside the original row scope.** Mitigation: `.agents/specs/T32.md` section
  5.5 records the amendment, and the row evidence names it.
- **The `foods` `Tabs.Screen` entry is a scope addition.** `mobile/app/tabs/_layout.tsx` adds a
  `foods` entry with `href: null`, because expo-router rendered the undeclared route as a sixth tab.
  `.agents/specs/T32.md` section 10 item 7 excludes that entry. Mitigation: the owner approved the
  addition, and the row evidence records it.
- **Ambiguity — the tab label and the icon.** The request names no label. **Interpretation chosen:**
  the label `Exercises` and the `Ionicons` icon `library`, recorded in `.agents/specs/T32.md` R13.
- **Ambiguity — the heading text.** `.agents/specs/T32.md` R18 names the heading with the trailing
  word `screen`. This entry uses the wording the close request carries. The difference is that one
  word, and no fact changes.

### 5. Out of scope

- `prisma/schema.prisma`. No column, no `prisma generate` and no `prisma db push`.
- A mobile test runner, a mobile CI job and a new Playwright suite.
- The web exercise editor. It already ships.
- A `Tabs.Screen` entry for `mobile/app/tabs/foods.tsx` beyond the `href: null` entry that hides the
  undeclared route.
- A new native dependency, including `@react-native-picker/picker` as a caller.
- `vercel.json`, `--accept-data-loss` and the deploy command.


## Run 20261231-partner-daily-intake

### 1. Request

Jon wants a read-only view of his partner's daily intake on the Today page. `GET
/api/daily-log/partner?date=` returns the accepted partner's `FoodEntry` rows for one local day.
Both Today surfaces gain a `Mine | Partner` toggle. The toggle switches the macro totals and the
entry list. Rule 17 makes the two surfaces one deliverable, so one task, `T44`, covers both. Scope
is confirmed, and this run does not re-open it.

### 2. Current state

- `app/api/daily-log/route.ts:8-28` holds the caller-scoped GET. It resolves the partner once at
  `:15`, reads the day at `:16-19`, upserts the day at `:20-27`, and redacts at `:28`. No route
  reads another user's day today.
- `app/api/partner/route.ts:14-38` reads the caller's partnership row. It derives `partnerId` from
  that row at `:19` and returns `partnerActiveSessionId` at `:38`. The partner id never comes from
  the request.
- `lib/ownership.ts` exports `acceptedPartnerId` at `:165`, `acceptedPartnerIdOrNull` at `:178` and
  `redactForeignFoodOwners` at `:203`.
- `prisma/schema.prisma:184-211` holds `FoodEntry` and `DailyLog`. `DailyLog` carries
  `@@unique([userId, date])` at `:209`. `prisma/schema.prisma:247-267` holds `Partnership`.
- `app/(app)/today/_components/today-view.tsx:42` holds the `partnership` state. The partner fetch
  effect opens at `:63`, and its `.then`, `.catch` and cleanup sit at `:66-70`. The entry list
  renders at `:182-196`, and the `CoopBadge` sits at `:189`.
- `mobile/app/tabs/index.tsx:78-80` sits below the query hooks. The hooks are `useGetDailyLog` at
  `:60`, `useGetSettings` at `:61`, `useGetSuggestedFoods` at `:62` and `useDeleteFoodEntry` at
  `:63`. The entry list starts at `:79`, and the totals come from `calcDayTotals` at `:83`.
- `mobile/src/api/generated/api.ts:1064` exports `useGetPartner`. The client holds no partner
  daily-log hook.
- `openapi.json` lists 26 paths. `:455` holds `/api/daily-log` and `:588` holds
  `/api/daily-log/{id}`. No partner daily-log path exists.

### 3. Approach

A new route, `app/api/daily-log/partner/route.ts`, serves the read. Three reasons support a new
route over a flag on `/api/daily-log`:

1. **The existing hook shape stays.** `useGetDailyLog({ date })` keeps its signature, so no mobile
   caller changes and no cached key shifts.
2. **`app/api/daily-log/stats/` proves the static segment.** The App Router gives a static segment
   precedence over `[id]`, so `/api/daily-log/partner` cannot match `/api/daily-log/[id]`.
3. **The body stays small.** The partner read returns one day of entries and needs no upsert, so it
   stays a separate handler.

Rejected: a `?partner=true` flag on `GET /api/daily-log`. It widens a caller-scoped route that must
not upsert the partner's day. Rejected: a client-side filter over `GET /api/daily-log`. It cannot
read another user's day. Rejected: a second task for the mobile surface. Rule 17 makes one task
cover both.

### 4. Risks

- **A read must not upsert the partner's day.** `GET /api/daily-log` upserts the caller's day at
  `:20-27`. The partner route must use `findUnique` only, so a read never writes. Mitigation: the
  spec requires a test that asserts no `upsert` call.
- **The partner's log can hold a third user's food through an orphaned twin.**
  `redactForeignFoodOwners` at `lib/ownership.ts:203` covers that case. Mitigation: the partner
  route calls it with the resolved partner id.
- **The partner id must come from `acceptedPartnerId` and never from the request.** Mitigation: the
  route takes no partner id parameter, and a test sends one and asserts it is ignored.
- **A revoked partnership returns an empty body.** Mitigation: `acceptedPartnerId` returns
  null, and the route returns an empty entry list with 200.
- **`mobile/` has no test runner.** Mitigation: the row records `cd mobile && npx tsc --noEmit`
  plus a named manual check.
- **Ambiguity — the line numbers in the request.** The request cites the upsert at
  `app/api/daily-log/route.ts:18-25` and the mobile hooks at `mobile/app/tabs/index.tsx:78-80`.
  Measured on `main`: the upsert is at `:20-27`, and the hooks are at `:60-63`. **Interpretation
  chosen:** cite the measured lines and record the correction here. This is a correction, not a
  scope change.
- **Ambiguity — the toggle default.** The request does not name it. **Interpretation chosen:**
  `Mine`, so the screen opens on the caller's own day.

### 5. Out of scope

- Any write path on the partner's day.
- The partner's targets. The route returns no `UserSettings`, so no partner target math ships.
- A combined `Both` view.
- Any change to `prisma/schema.prisma`, `prisma generate` or `prisma db push`.
- Any change to `vercel.json` or `--accept-data-loss`.
- Any edit to the system-managed files listed in AGENTS.md.
- A mobile test runner or a mobile CI job.
- The History and Stats pages.

## Run 20261230-issue-51-mobile-scan

### 1. Request

Issue #51 "Taking photos of items is not available on mobile" carries the labels
`Platform: Mobile Only` and `Bug`. It has no branch and no PR. The mobile app must capture a
nutrition label photo and read the macros from it. The web app already does this. Scope is
confirmed, and this run does not re-open it. This run writes the queue row only. It writes no spec
and no product code.

### 2. Current state

- `app/scan/_components/scan-view.tsx` is the web scan screen. It holds `frontImage` state at `:68`,
  builds the `FormData` at `:106`, appends `frontImage` at `:108`, and posts to `/api/scan-label` at
  `:110`. The two file inputs sit at `:196` and `:220`, both with `capture="environment"`.
- `app/api/scan-label/route.ts` starts with `export const dynamic = 'force-dynamic'` at `:1`. It
  reads `ABACUSAI_API_KEY` at `:13` and returns 500 when the key is absent. It reads the `image`
  part at `:20` and the `frontImage` part at `:22`. It streams SSE through a `ReadableStream` at
  `:84`.
- `openapi.json:2471` documents `/api/scan-label`. The multipart body carries `image` and
  `frontImage` at `:2534`. `mobile/src/api/generated/api.ts:3020` exports `useScanLabel`, and that
  hook goes through `customFetch`, which parses a body and cannot read a stream.
- `mobile/src/api/customFetch.ts:145` exports `customFetchStream`, the XHR-based transport.
  `mobile/package.json:33` lists `expo-camera` at `~17.0.10` and `:41` lists `expo-image-picker` at
  `~17.0.10`. `mobile/app.json:46` lists `expo-router` and `expo-web-browser` in `plugins`, and
  `:22` sets `android.softwareKeyboardLayoutMode` to `resize`.
- `mobile/app/` holds 16 screens. None of them is a scan screen. `mobile/app/_layout.tsx` renders a
  bare `Stack` with no `Screen` entries.
- `TASKS.md:316` records `T27` as `done` with a `web-only` marker. That marker cites
  `mobile/MOBILE_PLAN.md:168`, which lists "Food scanning (barcode/label camera)" as out of scope.
- `TASKS.md:452` records `T32` as `todo` with `Deps` `T31`. `T31` is `done`.

### 3. Approach

One row, `T36`, with `Deps` `-`, status `todo` and spec `.agents/specs/T36.md`. The row is
`mobile-only`. The web scan screen already ships, and issue #51 carries the `Platform: Mobile Only`
label. The row records that it supersedes the `T27` `web-only` marker for the scan feature.

**Build order: `T32` first, then `T36`.** Both rows edit `mobile/app/_layout.tsx` and
`mobile/app.json`. `T32` is already `todo` with `Deps` `T31`, and `T31` is `done`, so `T32` is
unblocked today. `T36` waits for `T32` to reach `done`. The two rows never run in parallel.

Rejected: a `web-only` or both-surfaces row. The web screen exists, and the issue label names mobile
only. Rejected: a second row for the web front-photo work. `T27` shipped it. Rejected: a new
`openapi.json` path. The path and the `frontImage` part are already documented.

### 4. Risks

- **Two rows edit the same two mobile files.** `T32` and `T36` both touch `mobile/app/_layout.tsx`
  and `mobile/app.json`. Mitigation: the Order section runs them serially, `T32` first. The
  library-edit section also names `mobile/app/tabs/_layout.tsx` for the `T32` tab registration, so
  the shared-file set is those two files plus `mobile/app.json`.
- **`useScanLabel` cannot read a stream.** The generated hook calls `customFetch`, which parses a
  body. Mitigation: the row names `customFetchStream` at `mobile/src/api/customFetch.ts:145`.
- **`mobile/src/api/generated/**` is system-managed.** A hand edit there is a rule 5 breach.
  Mitigation: the row does not change `openapi.json`, so it runs no orval and edits no generated
  file.
- **`mobile/` has no test runner.** Mitigation: the row records `cd mobile && npx tsc --noEmit` plus
  a named manual check.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.
- **The `T27` marker stays in its own row.** `T27` is `done`, and this run does not change it.
  Mitigation: `T36` carries the supersession sentence, and `T27` keeps its historical record.
- **Ambiguity — the mobile capture control.** The issue names photos and no control.
  **Interpretation chosen:** `expo-image-picker`, which is already a dependency at
  `mobile/package.json:41`. `expo-camera` stays unused unless the spec needs a live preview.
- **Ambiguity — the mobile screen route.** The issue names no route. **Interpretation chosen:**
  `mobile/app/scan.tsx`, registered in `mobile/app/_layout.tsx`. If the owner wants the screen under
  `mobile/app/tabs/`, only `T36` changes.
- **Ambiguity — the `T27` marker.** The request says the marker is superseded for the scan feature
  only. **Interpretation chosen:** the `T27` row text stays as written, and `T36` records the
  supersession. No other `web-only` marker changes.

### 5. Out of scope

- A spec, a test, or product code. This run writes `TASKS.md` and `PLAN.md` only.
- Any change to `prisma/schema.prisma`, `prisma generate`, `prisma db push` or
  `--accept-data-loss`.
- Any change to `openapi.json` or `mobile/src/api/generated/**`.
- Any change to `vercel.json` or the deploy command.
- Any edit to the system-managed files listed in AGENTS.md.
- The web scan screen at `app/scan/_components/scan-view.tsx`. It ships.
- A mobile test runner or a mobile CI job.
- Any other row in `TASKS.md`. No row changes status in this run.

## Run 20261230-233509-t37-scan-rate-limit

### 1. Request

Add one queue row, `T37`, for a per-user rate limit on `POST /api/scan-label`. The limit is keyed on
`session.user.id` and counts attempts in a fixed 60-minute window. This run writes `TASKS.md` and
`PLAN.md` only. It writes no spec, no test and no product code. The scope is confirmed and this run
does not re-open it.

### 2. Current state

- `app/api/scan-label/route.ts:17` calls `auth()` and returns 401 at `:18`. The key check sits at
  `:20` and returns 500 at `:22`. The `Content-Length` check sits at `:28` and returns 413 at `:30`.
  `formData()` runs at `:33`. The provider call at `:71` sends `ABACUSAI_API_KEY` and spends credit.
- `app/api/signup/route.ts:8` opens `POST` with no `auth()` call, so any caller can create an
  account and then scan.
- `prisma/schema.prisma:10` is the `User` model. It holds no rate-limit relation. The file holds no
  `ScanRateLimit` model.
- `app/scan/_components/scan-view.tsx:114` toasts `data?.error` when the response is not ok.
- `mobile/src/utils/scan.ts:176` exports `scanErrorMessage`, which returns the body `error` field.
- `lib/scan-rate-limit.ts` does not exist. `lib/` holds `scan.mobile.test.ts` and no rate-limit
  module.
- `TASKS.md` holds no `T37` row and no `T38` row. The last row is `T36` at `TASKS.md:650`.

### 3. Approach

One row, `T37`, with `depends on` `-`, status `todo` and spec `.agents/specs/T37.md`. The row is
`web-only` for the code, because the limit is server-side and no screen changes. Parity is
behavioural and both surfaces already carry it.

Five decisions:

1. **A Postgres model, not an in-memory `Map`.** A `Map` loses its counts on every cold start and on
   every one of the two deployments. A `ScanRateLimit` row survives both. Rejected: an in-memory
   `Map`, because it does not hold a count across instances.
2. **A fixed 60-minute window and quota 30.** A fixed window needs one row per user per hour and one
   `@@unique([userId, windowStart])` key. A sliding window needs a row per attempt and a wider read.
   Rejected: a sliding window, because it costs more rows for the same protection.
3. **The check runs before `formData()`.** The route returns 429 after `auth()` and the
   `ABACUSAI_API_KEY` check, and before the `Content-Length` 413 at `:30` and `formData()` at `:33`.
   A limited caller then spends no body copy and no provider credit. Rejected: a check after
   `formData()`, because the body is already buffered at that point.
4. **The prune runs on `count === 1`.** The first attempt in a fresh window deletes rows older than
   two windows. That keeps the table small with no cron and no scheduled job. Rejected: a cron,
   because the free hosting tier carries no scheduler here.
5. **One `upsert` with `count: { increment: 1 }`.** The increment and the read are one statement, so
   two parallel scans cannot both read the same count. The decision uses the returned count.
   Rejected: a `findUnique` then an `update`, because that pair races.

### 4. Risks

- **The `User` model needs a back-relation.** A cascade delete needs a relation field on `User` at
  `prisma/schema.prisma:10`. Mitigation: the row names the cascade, and the change is additive.
- **`prisma db push` runs on every deploy.** A wrong relation can fail the build. Mitigation: the
  change adds one model and one relation field, drops no column, and needs no
  `--accept-data-loss`.
- **The 429 body is a new response shape.** `openapi.json` does not carry it yet. Mitigation: both
  clients already read `error` from the body, and the row pins that with a new 429 test. The
  contract entry is a `T38` dependency.
- **`T38` is absent from `main`.** Mitigation: this run does not add its row, and the row text
  records the dependency.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.
- **Ambiguity — the quota and the window length.** The request names neither. **Interpretation
  chosen:** quota 30 per fixed 60-minute window, recorded in the row. A different quota changes one
  constant in `lib/scan-rate-limit.ts` and no other file.
- **Ambiguity — the `web-only` marker.** The row changes no screen, so rule 17 needs a recorded
  reason. **Interpretation chosen:** `web-only` for the code, with the behavioural parity sentence
  in the same row.

### 5. Out of scope

- The `T38` row. This run does not add it.
- `openapi.json` and orval.
- `mobile/src/api/generated/**`.
- Any screen change on either surface.
- Any other row in `TASKS.md`. No row changes status in this run.
- Any change to `vercel.json` or the deploy command.

## Run 20261231-011801-t41-partner-remove-cancel

### 1. Request

The owner has no way to remove an accepted partner. The owner has no way to cancel a pending
outgoing invite. Add both functions to the web app and to the mobile app in one task. AGENTS.md
rule 17 and section 2.2 make the two surfaces one deliverable. Scope is confirmed. This run does
not re-open it.

### 2. Current state

- `prisma/schema.prisma:248-268` holds `Partnership`: `userAId`, `userBId`, `status`,
  `canWriteAtoB`, `canWriteBtoA`, `invitedById`, `@@unique([userAId, userBId])` and two indexes.
  No delete path exists.
- `app/api/partner/route.ts` holds `GET` and `POST`. `GET` returns
  `{ partnership, partnerActiveSessionId }` and returns `{ partnership: null }` when no row exists.
  `POST` sends an invite. The file holds no `DELETE`.
- `app/api/partner/accept/route.ts`, `app/api/partner/decline/route.ts` and
  `app/api/partner/permissions/route.ts` each read `partnerId` from the body and scope the row
  through `getPartnership`.
- `lib/ownership.ts:136-148` holds `upsertPartnership`, the only sanctioned write path for a
  `Partnership` row. `lib/ownership.ts:150-163` holds `getPartnership`, which returns null unless
  the caller is one side of the pair. No delete helper exists.
- `lib/partner.ts:11-23` holds `PartnerState`. `lib/partner.ts:25-43` holds `toPartnerState`.
- `app/(app)/settings/_components/partner-section.tsx:118-124` renders the outgoing pending branch
  as text and a `Pending` badge. `:145-171` renders the accepted branch as two switches. Neither
  branch holds a control that removes the row.
- `app/(app)/settings/_components/partner-section.test.tsx:74` asserts that an outgoing invite
  renders no accept and no decline button.
- `mobile/app/tabs/settings.tsx:524-530` renders the outgoing pending branch as text and a badge.
  `:555-583` renders the accepted branch as two switches. Neither branch holds a remove control.
- `openapi.json:858`, `:996`, `:1095` and `:1194` hold the four partner paths. No remove path
  exists.
- `mobile/src/api/generated/api.ts:1169`, `:1239` and `:1309` hold `useInvitePartner`,
  `useAcceptPartnerInvite` and `useDeclinePartnerInvite`. No remove hook exists.
- `e2e/coop.spec.ts:20` holds E1, which sends and accepts an invite.

### 3. Approach

One row, `T41`. A new route `POST /api/partner/remove` deletes one `Partnership` row. The route
reads `partnerId` through `readRequiredString` and returns 400 when it is absent. It calls
`getPartnership` and returns 404 through `notFound()` when the pair has no row. It returns 403 when
the row is pending and the caller did not send the invite, because `decline` owns that case. It
returns 409 when the row is declined, because there is nothing to remove. It deletes the row
through a new `deletePartnership(userId, partnerId, status)` helper in `lib/ownership.ts`. That
helper runs `canonicalPair` and deletes with `deleteMany` on `{ userAId, userBId, status }`, so the
pair rule stays in one place and a row that changed status after the read is left alone. A delete
that removes 0 rows answers 409. The route returns `{ partnership: null }`, which matches the `GET`
no-partner shape.

Both surfaces gain two controls. The accepted branch gains Remove. The outgoing pending branch
gains Cancel. Each control asks for confirmation, then posts `{ partnerId }` to the new route, then
reloads the partner read. The web calls `load()`. The mobile calls `refetchPartner()`.

`openapi.json` gains the path with `200`, `400`, `401`, `403`, `404` and `409`. `npx orval`
regenerates the mobile client, which adds `useRemovePartner`.

Rejected: `DELETE /api/partner`, because the four partner routes already use `POST` with a
`partnerId` body. Rejected: a `status: 'removed'` soft delete, because every read path would need a
new filter and `acceptedPartnerId` would need a change. Rejected: two routes, because one row and
one guard serve both controls.

Flagged word: `partnership` is the domain noun in AGENTS.md section 7, and no approved STE word
replaces it.

### 4. Risks

- **Blocker (a) — orval deletes a generated file.** `mobile/orval.config.ts:13` sets `clean: true`,
  so `npx orval` wipes `mobile/src/api/generated/` and does not regenerate
  `mobile/src/api/generated/API_REFERENCE.md`. `T41` cannot fix it, because rule 5 makes
  `mobile/orval.config.ts` read-only. `T39` retired that file and `.gitignore:51` ignores it, so
  the deletion removes no tracked file and no restore step is necessary.
- **Blocker (b) — git identity is unset.** `git config user.name` and `user.email` hold no value,
  so `git commit` fails. Mitigation: every commit uses
  `git -c user.name=... -c user.email=... commit`. Git config is not modified. The owner must name
  the identity.
- **Blocker (c) — node is not on `PATH`.** Mitigation: prefix every npm command with
  `export PATH=/home/jonev/.local/node/bin:$PATH`.
- **The delete is irreversible.** Mitigation: both controls ask for confirmation before the
  request, and the route returns 404 on a second call.
- **A co-op twin outlives the partnership.** `coopGroupId` and `coopSessionId` stay on the rows.
  Mitigation: `GET /api/daily-log` already redacts a foreign food owner through
  `redactForeignFoodOwner` at `lib/ownership.ts:193`. The row must keep that test green.
- **An existing test asserts no control on an outgoing invite.**
  `partner-section.test.tsx:74` must stay true for accept and decline. Mitigation: the row adds
  Cancel and keeps that assertion.
- **Ambiguity — the route method and path.** **Interpretation chosen:** `POST /api/partner/remove`,
  as the request names it.
- **Ambiguity — the response body.** **Interpretation chosen:** `{ partnership: null }`, matching
  the `GET` no-partner shape, so both clients clear their state with one branch.
- **Ambiguity — what happens to co-op rows.** **Interpretation chosen:** the `Partnership` row is
  deleted and the co-op rows stay. No cascade runs.
- **`mobile/` has no test runner.** Mitigation: `cd mobile && npx tsc --noEmit` plus a named manual
  check.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.

### 5. Out of scope

- Any change to `prisma/schema.prisma`. The row deletes a row, not a column.
- A `status: 'removed'` value or a soft delete.
- Any change to `vercel.json` or `--accept-data-loss`.
- Any edit to the system-managed files listed in AGENTS.md.
- The `T39` fix. Rule 5 blocks it.
- A mobile test runner or a mobile CI job.
- Deleting co-op entries or co-op sessions.
- Any other row in `TASKS.md`. No row changes status in this run.

## Phase 24 — T43 co-op live partner sets and shared rest timer

### 1. Request

The owner asked, verbatim: "When doing a workout, I'd like to be able to have my sets and reps and
progress while also seeing my partners sets and reps and progress and rest timers. That way we can
use my session, but have our progress tracked on our respective accounts." One row, `T43`, carries
the work. It names both surfaces and both halves: partner set attribution plus shared rest timer
state. Scope is confirmed, and this run does not re-open it.

### 2. Current state

- `GET /api/sessions/[id]` at `app/api/sessions/[id]/route.ts:29-35` scopes
  `where: { id, userId: session.user.id }`. It returns the caller's row only.
- The caller's own `setLogs` already holds the partner's mirrored sets. A caller set and its twin
  both carry a non-null `coopSetId` that points at each other. `prisma/schema.prisma:143-163` has no
  `createdByUserId`, so the two directions are indistinguishable.
- The rest timer is client-only on both surfaces: `useState` at
  `app/session/[id]/_components/session-view.tsx:14-15` and at
  `mobile/app/session/[id]/index.tsx:52-53`. No rest column exists in
  `prisma/schema.prisma:120-141`.
- `mobile/orval.config.ts:13` sets `clean: true`, so `npx orval` wipes
  `mobile/src/api/generated/`. `T39` retired `mobile/src/api/generated/API_REFERENCE.md` and
  `.gitignore:51` ignores it.

### 3. Approach

One row, `T43`, with `Deps` `T7, T13, T13b, T14, T15`, status `todo` and spec
`.agents/specs/T43.md`. Three additive nullable columns carry the state. `SetLog.createdByUserId`
names the user who wrote a set, so the caller can tell an own set from a mirrored twin set.
`WorkoutSession.restStartedAt` and `WorkoutSession.restDurationSec` carry the rest timer, so both
partners read one countdown from the poll each surface already runs.

Both surfaces change in the same row. The web screen is
`app/session/[id]/_components/session-view.tsx`. The mobile screen is
`mobile/app/session/[id]/index.tsx`. The partner panel lists the partner's sets with their
completed marker, and the rest timer reads the shared columns instead of local state alone.

Rejected: a cross-user read of the partner's session. It breaks the `session.user.id` scope rule in
AGENTS.md rule 2. Rejected: a second poll against the partner's session id. The caller's own
`setLogs` already holds the twin sets. Rejected: a `coopSetId` direction test on the client. Both
directions carry a non-null `coopSetId`, so the test cannot separate them. Rejected: a rest timer in
a separate table. Two nullable columns on the session row need no join and no new model.

### 4. Risks

- **A set written before this change has a null `createdByUserId`.** Mitigation: the column is
  nullable, the screens treat null as the session owner, and no backfill runs.
- **`prisma db push` runs on every deploy.** Mitigation: all three columns are nullable and no
  column is dropped, so the push succeeds without `--accept-data-loss`. That flag never goes back
  into `vercel.json`.
- **`npx orval` deletes a generated file.** `mobile/orval.config.ts:13` sets `clean: true`, so the
  run deletes `mobile/src/api/generated/API_REFERENCE.md`. `T39` retired that file and
  `.gitignore:51` ignores it, so the deletion removes no tracked file and no restore step is
  necessary.
- **Two partners can start a rest timer at the same moment.** Mitigation: the last write wins on one
  session row, and the spec states that rule.
- **`mobile/` has no test runner.** Mitigation: the row records `cd mobile && npx tsc --noEmit` plus
  a named manual check.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.
- **Ambiguity — what "progress" means in the request.** The request names sets, reps and progress
  without a definition. **Interpretation chosen:** progress is the partner panel's completed count
  plus the shared rest countdown on the live session screen. A per-exercise volume total is not
  added. If the owner wants a volume total, only `T43` changes.

### 5. Out of scope

- A cross-user read of the partner's `WorkoutSession` row or `SetLog` rows.
- A backfill of `SetLog.createdByUserId` for sets written before this change.
- Presence indicators, push notifications and a partner "is typing" state.
- The `T39` fix for `clean: true` in `mobile/orval.config.ts`. `T43` restores the file by hand.
- Any change to `vercel.json`, `--accept-data-loss` or the deploy command.
- Any edit to the system-managed files listed in AGENTS.md.
- A mobile test runner or a mobile CI job.
- Any other row in `TASKS.md`. No row changes status in this run.
## Run 20261231-150136-t47-describe-food

### Request

`T47` adds a food from a text description on both surfaces. `POST /api/analyse-description` takes
`{ description }` and streams the same `processing`, `completed` and `error` SSE events as
`POST /api/scan-label`. It returns the same seven fields. `lib/food-approximation.ts` bounds and
clamps the model output. The web `/describe` page and the mobile `mobile/app/describe.tsx` screen
stage the result in `app/scan/_components/scan-review-form.tsx` and accept it through
`POST /api/foods`. `openapi.json` gains the path and orval regenerates
`mobile/src/api/generated/**`. Rule 17 makes the two surfaces one deliverable. This run writes
`TASKS.md` and `PLAN.md` only. It writes no spec, no test and no product code.

### Current state

- `app/api/scan-label/route.ts:1` sets `export const dynamic = 'force-dynamic'`. `:19` calls
  `auth()` and returns 401. `:21-23` returns 500 when `ABACUSAI_API_KEY` is absent. `:29` calls
  `checkScanRateLimit`. `:33` returns 429 with `Retry-After`. `:85` names the model
  `gemma-4-31b-it`. `:138-163` enqueues the `completed`, `processing` and `error` events.
- `lib/scan-rate-limit.ts` and `lib/scan-rate-limit.test.ts` exist. `prisma/schema.prisma:272-280`
  holds `ScanRateLimit` with `@@unique([userId, windowStart])` and `@@index([windowStart])`.
- `app/scan/page.tsx` guards with `auth()`, redirects to `/login`, and renders `ScanView`.
  `app/scan/_components/scan-view.tsx:233-269` holds the review form: the name field, the
  `NUMERIC_FIELDS` grid, the Add button, the duplicate block and the Scan another control.
  `:196-231` holds the capture controls instead.
- `lib/scan.mobile.test.ts:23` reads `app/scan/_components/scan-view.tsx` as text through
  `readFileSync`. `:381` asserts that the file contains the three validation messages.
- `app/api/foods/route.ts:45` writes `isCustom: true, userId: session.user.id`. The route returns
  409 on a duplicate name unless the body sets `force`.
- `openapi.json:2497` holds `/api/scan-label`. `openapi.json:14` holds `/api/foods`. No
  `/api/analyse-description` path exists.
- `mobile/app/scan.tsx` exists. `mobile/app/_layout.tsx` renders a bare `Stack` with no `Screen`
  entries, so expo-router picks up a new route file without a registration.
  `mobile/src/api/customFetch.ts:145` exports `customFetchStream`, the XHR-based transport.
- `mobile/orval.config.ts:13` sets `clean: true`. `T39` retired
  `mobile/src/api/generated/API_REFERENCE.md` and `.gitignore:51` ignores it.
- `lib/food-approximation.ts` does not exist. `app/describe/` does not exist.

### Approach

One row, `T47`, with `depends on` `-`, status `todo` and spec `.agents/specs/T47.md`. Five
decisions:

1. **A new route, not an extension of `app/api/scan-label/route.ts`.** The photo route reads
   `FormData` at `:33` and returns 413 and 415 for the parts. A JSON body needs no part checks.
   A second route keeps the photo contract unchanged. Rejected: an optional `description` part on
   the photo route, because it mixes two body types and two error sets in one handler.
2. **SSE with the same event shape.** The route streams `processing`, `completed` and `error`
   through a `ReadableStream`, as `:138-163` does. Both clients already parse that shape.
   Rejected: a plain JSON response, because a slow provider call then holds the request open with
   no progress.
3. **The review form is extracted to `app/scan/_components/scan-review-form.tsx`.** The block at
   `scan-view.tsx:233-269` moves into a component that takes the staged result and the accept
   handler. The scan page and the new describe page both render it. Rejected: a second copy of the
   form, because two copies drift.
4. **`lib/food-approximation.ts` bounds the model output.** The module clamps each numeric field to
   a stated range and fills a missing field with a default. A model reply then cannot write a
   negative calorie count or a missing name. Rejected: a clamp inside the route, because the rule
   then has no unit test of its own.
5. **The 500 path when `ABACUSAI_API_KEY` is absent.** The route returns 500 with `{ error }`
   before it reads the body, as `:21-23` does. Rejected: a 503, because both clients already read
   the 500 body.

### Risks

- **`lib/scan.mobile.test.ts:381` reads `app/scan/_components/scan-view.tsx` as text.** The
  extraction moves the three validation messages out of that file, so the assertion fails.
  Mitigation: the row updates the read at `:23` and the assertion at `:381` to the new file in the
  same change.
- **Orval deletes `mobile/src/api/generated/API_REFERENCE.md`.** `mobile/orval.config.ts:13` sets
  `clean: true`, so `npx orval` wipes the output directory and does not regenerate that file.
  `T39` retired that file and `.gitignore:51` ignores it, so the deletion removes no tracked file
  and no restore step is necessary.
- **The request cites two wrong line numbers.** The model id sits at
  `app/api/scan-label/route.ts:85`, not `:103`. The review form sits at
  `app/scan/_components/scan-view.tsx:233-269`, not `:196-231`. Mitigation: the row cites the
  measured lines and records each as a correction, not a scope change.
- **The text path spends the same provider credit as the photo path.** Mitigation: the row shares
  the existing 30-per-hour `ScanRateLimit` window, per the owner decision.
- **`mobile/` has no test runner.** Mitigation: the row records `cd mobile && npx tsc --noEmit`
  plus a named manual check.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.

### Out of scope

- The `T39` row. It stays `todo`, and this run does not change it.
- Any change to `prisma/schema.prisma`, `prisma generate`, `prisma db push` or
  `--accept-data-loss`.
- Any change to `vercel.json` or the deploy command.
- Any edit to the system-managed files listed in AGENTS.md, including
  `mobile/src/api/generated/**` and `mobile/orval.config.ts`.
- A second task row. `T47` is the only row this run adds.
- A mobile test runner, a mobile CI job and a new Playwright suite.
- Any other row in `TASKS.md`. No row changes status in this run.
- `AGENTS.md`. This run does not edit it.

## Run 20270101-212402-coop-set-value-independence

### 1. Request

In a co-op workout session, the set VALUES must be independent per partner. Each partner still
sees the other's sets (shared session visibility stays), but editing weight, reps or completed on
my side must change only my set, not my partner's twin. Use case: partners lift different weights
in the same shared session and each records their own numbers.

**Bound interpretation, settled by the orchestrator.** The owner asked only for
value-independence: weight, reps and completed stop mirroring through `coopSetId`. Structural
mirroring stays: adding an exercise or set in a co-op session still creates the twin set so both
partners see it, and finishing one side still finishes the twin. `SetLog.createdByUserId`
(shipped in `T45`) is the attribution column; no new column is invented. A point where
value-independence would force a change to structural mirroring or twin finish is escalated, not
decided. Scope is confirmed, and this run does not re-open it.

### 2. Current state

Measured on the working tree of `main` on 2027-01-02.

**The three value mirrors this request removes:**

- `app/api/sessions/[id]/sets/route.ts:223-229` — PUT, own-set path (`setId` body): updates the
  caller's set, then `updateMany` mirrors `weight` / `reps` / `completed` / `rpe` onto the twin
  through `owned.coopSetId` inside one array transaction. This is the core removal.
- `app/api/sessions/[id]/sets/route.ts:193-199` — PUT, partner-set path (`partnerSetId` body, the
  `T51` toggle): updates the partner's set, then mirrors the same data onto the caller's twin.
- `app/api/sessions/[id]/partner/sets/route.ts:70-83` — the `T53` route: updates the partner's
  set, then `updateMany` mirrors onto the caller's twin set. `app/api/sessions/[id]/route.ts:129-144`
  needs no edit: the finish-path bulk `sets` update already writes only rows scoped to the caller's
  own session and never mirrored.

**Structural mirroring that stays, untouched:**

- POST pairing at `app/api/sessions/[id]/sets/route.ts:80-104` — the caller's row and the twin
  are created in one interactive transaction and linked by `coopSetId` in both directions.
- DELETE at `app/api/sessions/[id]/sets/route.ts:137-141` — the caller's sets and their twins go
  together.
- Twin finish at `app/api/sessions/[id]/route.ts:177-186` — gated on the caller's `finishedAt`,
  with the `finishedAt: null` where-clause that closes rather than overwrites a finished twin.
- Join copy at `app/api/sessions/route.ts:240-260` and co-op-start pairing at `:325-349` — twin
  creation with identical seed values. `app/api/coop-presets/route.ts` seeds per-side preset
  entries and holds no mirror.

**Visibility needs no new read path.** `GET /api/sessions/[id]` at
`app/api/sessions/[id]/route.ts:39-69` returns the caller's row plus `partner.setLogs` scoped to
the resolved partner, with the `createdByUserId` fallback at `:54` and `:65`. Both screens poll
this route at 3s (web `T14`, mobile `T15`), so after the change the partner's own values remain
visible in the partner panel while my own list keeps my values.

**Screens hold no control that this change adds or removes.** Web
`app/session/[id]/_components/session-view.tsx` — own toggle at `:172-177` sends
`{ setId, completed, weight, reps }`; `updateSet` at `:196-201` sends one own field; the partner
toggle at `:186-192` sends `partnerSetId`; `updatePartnerSet` at `:206-210` calls the `T53`
route; the comment at `:204-205` claims the mirror and goes stale. Mobile
`mobile/app/session/[id]/index.tsx` — `handleToggleSet` at `:157`, `handleTogglePartnerSet` at
`:177-190` (`partnerSetId` at `:184`), `handlePartnerSetUpdate` at `:194-211` with the same stale
comment at `:192-193`. Both surfaces need the comment corrected and nothing else.

**Tests pinning the mirrors.** `app/api/sessions/[id]/sets/route.test.ts` — N19 at `:565`
("mirrors the update onto the twin"), N19b at `:588`, N20 at `:605` ("mirrors exactly weight,
reps, completed and rpe"), T51-10 at `:771` and T51-14 at `:835` (the partner-path mirrors),
T51-11 at `:788` and T51-12 at `:801` (single-row paths whose condition changes meaning).
`app/api/sessions/[id]/partner/sets/route.test.ts` — the mirror case at `:348` and the
both-writes-in-one-transaction case at `:359`. E2E: `E4` pins structural visibility and `E12`
pins the deliberate partner write; both stay valid. No E2E asserts the value mirror today.

**Contract.** `openapi.json` carries `partnerSetId` at `:2775` and `coopSetId` / `createdByUserId`
at `:4120` / `:4124`. Removing the twin write changes no request body and no response row, so
`openapi.json` and `mobile/src/api/generated/**` stay untouched.

### 3. Approach

One row, `T56`, with `Deps` `T45, T50, T51, T53`, status `todo`, spec `.agents/specs/T56.md`.
The three mirror writes are removed and each transaction collapses to a single scoped update.
Every guard stays: the own-set path keeps its `{ id, sessionId, session: { userId } }` scope; the
partner paths keep the `acceptedPartnerId` resolution and the twin-session scoping, because the
deliberate partner write is a cross-user write that rule 2 must keep bounding. The mirror tests are
rewritten RED-first into independence tests: A's PUT changes A's row and names no twin; the
partner routes write the named partner row and no other. A new coop E2E pins the divergence: A
edits A's own set weight, A's row changes, B's twin row keeps its value, and B's partner panel
still shows A's new value. Both surfaces are named in the row: the comment corrections, the web
E2E and the mobile manual check.

Rejected: removing the `T51` / `T53` partner-write controls. The request removes the automatic
mirror; deleting a shipped feature is a product decision, recorded as open question 1 in the row
rather than made here. Rejected: removing the twin on create or the twin finish — the bound
interpretation keeps both. Rejected: a second row for the screens. No screen gains a control; the
two stale comments ride in the same PR. Rejected: blank-seeding twins at create. That is a
structural change to POST, join and co-op start, outside the request, recorded as open question 2.

No place was found where value-independence forces a change to structural mirroring or twin
finish. That negative result is itself a finding of this plan: the mirrors detach cleanly.

### 4. Risks

- **E4 and E12 are the regression tripwires.** E4 pins visibility (the twin still appears), E12
  pins the deliberate partner write. A failure in either after this change means a behaviour that
  stays was broken. Mitigation: the row requires the full coop suite green, with the recorded
  fresh-server and reset-database conditions, plus the new divergence test.
- **The mobile screen has no test runner.** Mitigation: the row names the manual check — one
  co-op session on two accounts, A edits, B's own list keeps B's value, B's partner panel shows
  A's new value.
- **A rendered surface stays unverified without a human.** Mitigation: the row states that no
  surface was opened unless someone opened it.
- **The tsc baseline can carry stale-client noise.** The `T39` and `T52` evidence recorded 9 to
  12 spurious errors from a stale generated Prisma client in the sessions routes. Mitigation: run
  `npx prisma generate` before reading the gate result, as the `T55` evidence did.
- **The E2E environment is condition-laden.** Turbopack `Too many open files`, a stale
  `next-server` on port 3000 and a non-reset database each produced false failures in earlier
  runs. Mitigation: the row carries the fresh-server rule and the `next dev --webpack` fallback
  with `WATCHPACK_POLLING=true`.
- **Open questions 1 and 2 are owner decisions.** The partner-write controls' fate and the twin
  seed values are recorded in the row, not decided. If the owner answers either, only `T56`
  changes.
- **A discovered contract change would widen the row.** None is expected, but if the
  implementation finds a shape change, the same task carries `openapi.json` and the orval
  regeneration, per AGENTS.md section 2.2.

### 5. Out of scope

- Any change to `prisma/schema.prisma`. `coopSetId`, `createdByUserId`, `coopSessionId` and the
  rest-timer columns stay exactly as they are.
- Removing POST pairing, DELETE twin removal, twin finish, the join copy or the co-op-start
  pairing. The bound interpretation keeps all five.
- A request or response shape change in `openapi.json` or `mobile/src/api/generated/**`. This run
  corrects the `openapi.json:2801` summary string, and orval regenerates the two JSDoc lines in
  `mobile/src/api/generated/api.ts`. No shape changes.
- Any change to `vercel.json`, `--accept-data-loss` or the deploy command.
- Any hand edit to the system-managed files listed in AGENTS.md. The orval regeneration of
  `mobile/src/api/generated/api.ts` is the sanctioned path.
- A mobile test runner, a mobile CI job or a new Playwright suite beyond the one divergence test
  in `e2e/coop.spec.ts`.
- Any other row in `TASKS.md`. No row changes status in this run.

## Run 20261231-190320-today-add-food-visible

### 1. Request

The owner reported a defect on the web app in a phone browser. After a few food entries fill the
screen, the owner can no longer add an item. The owner asked for the Add Food button to be
scrollable and visible on a phone browser. The run report at
`.agents/runs/20261231-190320-today-add-food-visible/run.md` holds the measured diagnosis. One row,
`T49`, carries the work. This run writes `TASKS.md` and `PLAN.md` only. It writes no spec, no test
and no product code.

### 2. Current state

- `app/(app)/layout.tsx:10` reserves `pb-20` (80px) for the fixed bottom nav. It is the only bottom
  clearance. `app/(app)/today/_components/today-view.tsx:215` opens with
  `max-w-lg mx-auto px-4 pt-4` and no bottom padding.
- `components/bottom-nav.tsx:19` is `fixed bottom-0` with `h-16` (64px), `border-t` (1px) and
  `.safe-area-bottom`. `app/globals.css:90-92` sets `padding-bottom: env(safe-area-inset-bottom)`.
  On a notched iPhone the inset is 34px, so the nav is 99px tall and 19px taller than the reserved
  space.
- `app/(app)/today/_components/today-view.tsx:325` holds the Add Food button. The button is the
  last element in the page flow, below the entry list at `:270` and the suggested strip at
  `:310-322`. With 3 entries the button sits at 589 to 637 in a 664px viewport, below the fold.
- Measured at the iPhone 13 profile (390x664) with a 34px inset: at maximum scroll the button rect
  is 536 to 584, the nav top is 565, and the overlap is 19px. `elementFromPoint` at the button's
  bottom edge returns the nav's `<svg>`, not the button.
- The page scrolls and the Add Food sheet scrolls. Neither is the cause.
- `mobile/app/tabs/index.tsx:452-458` renders the Add Food control as a floating action button.
  `styles.fab` at `:602-617` is `position: 'absolute', bottom: 24, right: 20`. `listContent` at
  `:476` reserves `paddingBottom: 100`. The mobile surface has no defect.

### 3. Approach

One row, `T49`, with `depends on` `-`, status `todo` and spec `.agents/specs/T49.md`. The fix has
two parts on the web surface:

1. The app layout bottom padding must clear the fixed bottom nav plus
   `env(safe-area-inset-bottom)`. `pb-20` (80px) is 19px short of the 99px nav on a notched iPhone.
2. The Today Add Food control must be reachable by scrolling and must not be covered by the nav.

The row is `web-only` for the code. The mobile Today screen already pins its Add Food FAB above the
tab bar and has no defect, so the web fix brings web to parity with mobile.

Rejected: a floating Add Food button on the web Today page. The owner asked for a scrollable button,
and a second control shape adds a new layout to maintain. Rejected: a larger fixed padding value.
A fixed value does not track the 34px inset. Rejected: a mobile row.
`mobile/app/tabs/index.tsx:452-458` has no defect.

### 4. Risks

- **A fixed padding value does not track the inset.** Mitigation: the spec must size the padding
  from the nav height plus `env(safe-area-inset-bottom)`, and must check the result at a 34px
  inset.
- **The layout padding serves every tab page.** A larger bottom padding adds empty space to Stats,
  Workouts, Foods, History and Settings. Mitigation: the spec records the trade-off, and the check
  covers one other tab page.
- **A unit test does not verify a phone browser.** Mitigation: the row records a rendered check at
  the iPhone 13 profile (390x664) with a 34px bottom inset, and states that no surface was opened
  unless someone opened it.
- **Ambiguity — "scrollable".** The page already scrolls. **Interpretation chosen:** the defect is
  the 19px overlap with the fixed nav, and the fix is bottom clearance plus a reachable control.
  The row does not add a new scroll container.
- **Ambiguity — the surface.** The request names the website on a phone. **Interpretation chosen:**
  the web app only, with the `web-only` marker and the mobile reason recorded in the row.

### 5. Out of scope

- Any change to `mobile/`. The mobile Today screen has no defect.
- Any change to `prisma/schema.prisma`, `openapi.json` or `mobile/src/api/generated/**`.
- Any change to `vercel.json` or `--accept-data-loss`.
- Any edit to the system-managed files listed in AGENTS.md.
- A spec, a test, or product code. This run writes `TASKS.md` and `PLAN.md` only.
- Any other row in `TASKS.md`. No row changes status in this run.

## Phase 26 — T50 and T51 co-op start and mark-off

### 1. Request

Two rows. `T50` starts a co-op workout directly from either surface, so the caller does not wait
for the partner to start first. `T51` marks the partner's sets off from one screen on both
surfaces. Both rows ship both surfaces, per rule 17. `T50` runs before `T51`, because both rows
edit `openapi.json`. Scope is confirmed, and this run does not re-open it. This run writes the
queue rows and this phase only. It writes no spec and no product code.

### 2. Current state

- `app/api/sessions/route.ts:44-45` reads `{ templateId, name, sessionId }`. A body that carries
  `sessionId` joins an accepted partner's active session. The join path creates the caller's twin
  row and copies the partner's sets at `:82-119`. No `coop` field exists, so the caller cannot
  start a co-op session while the partner has no open session.
- The template path expands the planned `te.sets` into `setLogsData` at `:141-162`. It creates one
  `WorkoutSession` at `:166-177` with `coopSessionId: null` and writes no twin.
- `app/api/sessions/[id]/sets/route.ts` PUT reads `{ setId, weight, reps, completed, rpe }`. It
  returns 400 `{ error: 'setId required' }` when `setId` is absent. It scopes the set through
  `{ id: setId, sessionId: id, session: { userId: session.user.id } }`, so the caller cannot write
  a set in the partner's session row.
- `openapi.json:2209` holds `/api/sessions`. The POST body carries `templateId`, `name` and
  `sessionId`. The responses are `200` and `401` only. `openapi.json:2547` holds
  `/api/sessions/{id}/sets`. The PUT body requires `setId` at `:2691`.
- `app/(app)/workouts/_components/workouts-view.tsx:46-47` posts `{ templateId }`. The template
  play button sits at `:131`, the Start Empty Workout button at `:147`, and the detail sheet Start
  button at `:242`. No control selects a co-op start.
- `mobile/app/workout/[id]/index.tsx:29-34` starts a session with
  `{ templateId: id, name: workout?.name }`. The Start button sits at `:127`. No control selects a
  co-op start. `mobile/app/tabs/workouts.tsx` holds the join control at `:110` and no
  empty-workout start.
- `app/session/[id]/_components/session-view.tsx:326-327` reads `session.partner.setLogs`. The
  partner panel renders at `:377-393`, and each partner set row is read-only.
  `mobile/app/session/[id]/index.tsx:106-107` reads the same data. The partner panel renders at
  `:267-290`, and each partner set row is read-only.
- `app/api/sessions/[id]/route.ts:21-28` includes `exercise` on each partner set, so the exercise
  name is already in the read payload.

### 3. Approach

Two rows, `T50` then `T51`. Both rows name both surfaces and carry a web check and a mobile check,
per rule 17.

`T50` adds a `coop` boolean to the `POST /api/sessions` body. When `coop` is true, the route
resolves the partner through `acceptedPartnerId` and creates two `WorkoutSession` rows in one
transaction. The template's planned sets expand into both rows. Each pair is linked by `coopSetId`
in both directions. `createdByUserId` is the caller on both rows. The route returns
`409 { error: 'No accepted partner' }` when no accepted partnership exists. It returns
`409 { error: 'Your partner already has an active workout' }` when the partner has an open
session. Both surfaces gain a `Just me` / `With <partnerName>` control. On web the control governs
the template play button, the detail sheet Start button and Start Empty Workout. On mobile the
control sits above the Start button.

`T51` extends `PUT /api/sessions/[id]/sets` with `partnerSetId` as an alternative to `setId`. The
route resolves the twin session through `coopSessionId` and `acceptedPartnerId`. It updates the
partner's set with `{ id: partnerSetId, sessionId: twinSessionId }`. It mirrors the write to the
caller's own `coopSetId` row in one transaction. Both partner panels group the partner's sets by
exercise with the exercise name. Each partner set row becomes a toggle that writes `completed`. A
partner-set toggle starts no rest timer on either side.

Rejected: a second route for the co-op start. `POST /api/sessions` already owns the twin creation
and the 409 contract. Rejected: a `coop` flag on the join path. The join path needs a partner
session id, and the new start path needs none. Rejected: a new route for the partner-set write.
`PUT /api/sessions/[id]/sets` already owns the mirror transaction. Rejected: a cross-user read of
the partner's session. It breaks the `session.user.id` scope rule in AGENTS.md rule 2.

### 4. Risks

- **Both rows edit `openapi.json`.** Mitigation: the Order section runs `T50` first, then `T51`.
  The two rows never run in parallel.
- **`npx orval` deletes a tracked file.** `mobile/orval.config.ts:13` sets `clean: true`.
  Mitigation: each row runs `git checkout -- mobile/src/api/generated/API_REFERENCE.md` after
  orval. `T39` is still `todo` and owns the permanent fix.
- **A co-op start can orphan a twin.** A second tap while the first POST is in flight can create a
  second pair. Mitigation: both surfaces guard the control with an in-flight flag, as
  `workouts-view.tsx:59` and `mobile/app/tabs/workouts.tsx:107` already do for the join control.
- **A partner-set toggle writes into the partner's session row.** A wrong scope can reach a third
  user's set. Mitigation: the route resolves the twin through `acceptedPartnerId` and scopes the
  update on `{ id: partnerSetId, sessionId: twinSessionId }`. A test sends a foreign set id and
  asserts 404.
- **The web `Start Empty Workout` has no mobile counterpart.** Mitigation: the `T50` row records
  the web-only path and the reason, per AGENTS.md section 2.2. `mobile/app/tabs/workouts.tsx` has
  no empty-workout start.
- **`mobile/` has no test runner.** Mitigation: each row records `cd mobile && npx tsc --noEmit`
  plus a named manual check.
- **A rendered surface stays unverified without a human.** Mitigation: each row states that no
  surface was opened unless someone opened it.
- **Ambiguity — the control label and its visibility.** The request names the two labels `Just me`
  and `With <partnerName>`. **Interpretation chosen:** the control renders those two labels, and it
  shows only when `GET /api/partner` returns `status: 'accepted'`. A caller with no accepted
  partner sees no control.
- **Ambiguity — the rest timer on a partner-set toggle.** The request says a partner-set toggle
  starts no rest timer on either side. **Interpretation chosen:** the toggle writes `completed`
  only. It writes no `restStartedAt` and no `restDurationSec`.
- **Ambiguity — the exercise name in the partner panel.** The request names the exercise name.
  **Interpretation chosen:** the panel reads `setLog.exercise.name`, which the read payload
  already carries at `app/api/sessions/[id]/route.ts:21-28`.

### 5. Out of scope

- Any change to `prisma/schema.prisma`. Both rows state "No schema change".
- Any change to `vercel.json` or `--accept-data-loss`.
- Any edit to the system-managed files listed in AGENTS.md.
- A mobile test runner or a mobile CI job.
- The `T39` fix for `clean: true` in `mobile/orval.config.ts`. Each row restores the file by hand.
- A mobile empty-workout start. The `T50` row records the web-only path and the reason.
- A cross-user read of the partner's `WorkoutSession` row or `SetLog` rows.
- Any other row in `TASKS.md`. No row changes status in this run.
