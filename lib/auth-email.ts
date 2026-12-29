/**
 * Canonical form of an email for storage and lookup: trimmed and lowercased.
 *
 * `User.email` is plain Postgres text under a unique index, so the comparison is
 * case-sensitive. Every write (`/api/signup`) and every lookup (`authorize()` in `auth.ts`)
 * must go through this helper, otherwise an account created with an uppercase character
 * can never log in.
 *
 * Returns `null` for anything that is not a non-empty string, so callers can reject a
 * non-string body value with a 400 instead of storing `String(123)` as an address.
 */
export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length > 0 ? email : null
}
