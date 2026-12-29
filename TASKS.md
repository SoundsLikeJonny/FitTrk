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
| T19 | Co-op E2E: two-account Playwright suite over the partnership, co-op meal, co-op workout, live poll and twin finish | T5, T7, T13, T13b, T14 | todo | `.agents/specs/T19.md` |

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
