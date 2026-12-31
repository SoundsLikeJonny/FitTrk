/**
 * Pure helpers behind `GET /api/foods/suggested`. They take no clock and no Prisma client, so the
 * route test can pin every input and the ranking can be checked without a database.
 */

/** The owner's default for the `limit` query param. */
export const SUGGESTED_LIMIT_DEFAULT = 6

/** The owner's default for the `days` query param. */
export const SUGGESTED_DAYS_DEFAULT = 14

/** Upper bound on the `FoodEntry` rows one request scans, so a long history cannot stall the read. */
export const SUGGESTED_ENTRY_SCAN_CAP = 2000

/**
 * Parse a query param into an integer inside `[min, max]`. An absent, empty or non-numeric value
 * takes `fallback`; a numeric value is floored and then clamped.
 */
function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'string' && value.trim() === '') return fallback
  const parsed = typeof value === 'number' ? value : Number(value)
  if (Number.isNaN(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

/** The `limit` query param, clamped to 1..20, defaulting to 6. */
export function clampLimit(value: unknown): number {
  return clampInt(value, SUGGESTED_LIMIT_DEFAULT, 1, 20)
}

/** The `days` query param, clamped to 1..365, defaulting to 14. */
export function clampDays(value: unknown): number {
  return clampInt(value, SUGGESTED_DAYS_DEFAULT, 1, 365)
}

/**
 * UTC midnight of `now` minus `days` days. The route has no client clock, so the window start is
 * the server's UTC day; a caller west of UTC can see a window that starts one day late.
 */
export function suggestedWindowStart(now: Date, days: number): Date {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  start.setUTCDate(start.getUTCDate() - days)
  return start
}

/** One food's standing in the window: how often it was logged, and when it was last logged. */
export type SuggestedCandidate = {
  foodId: string
  name: string
  count: number
  lastLoggedAt: string
}

/**
 * Rank candidates by count, then by most recent date, then by name, then by id. The last two keys
 * make the order total, so two equal inputs always produce the same array. Returns a new array of
 * at most `limit` rows and leaves the input untouched.
 */
export function rankSuggested<T extends SuggestedCandidate>(rows: T[], limit: number): T[] {
  return [...rows]
    .sort((a, b) => {
      if (a.count !== b.count) return b.count - a.count
      if (a.lastLoggedAt !== b.lastLoggedAt) return a.lastLoggedAt < b.lastLoggedAt ? 1 : -1
      if (a.name !== b.name) return a.name < b.name ? -1 : 1
      if (a.foodId !== b.foodId) return a.foodId < b.foodId ? -1 : 1
      return 0
    })
    .slice(0, limit)
}
