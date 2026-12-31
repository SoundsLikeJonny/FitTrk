// mobile/ cannot import lib/suggested-foods.ts across the package boundary, so the two clamps are
// duplicated here. lib/suggested-foods.mobile.test.ts fails if the copies diverge.

/** The owner's default for the `limit` query param. */
export const SUGGESTED_LIMIT_DEFAULT = 6;

/** The owner's default for the `days` query param. */
export const SUGGESTED_DAYS_DEFAULT = 14;

/**
 * Parse a query param into an integer inside `[min, max]`. An absent, empty or non-numeric value
 * takes `fallback`; a numeric value is floored and then clamped.
 */
function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

/** The `limit` query param, clamped to 1..20, defaulting to 6. */
export function clampLimit(value: unknown): number {
  return clampInt(value, SUGGESTED_LIMIT_DEFAULT, 1, 20);
}

/** The `days` query param, clamped to 1..365, defaulting to 14. */
export function clampDays(value: unknown): number {
  return clampInt(value, SUGGESTED_DAYS_DEFAULT, 1, 365);
}
