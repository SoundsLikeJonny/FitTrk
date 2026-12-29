/**
 * Where a food or exercise row came from, from the caller's point of view.
 *
 * This module deliberately imports nothing: client components need the type, and importing it from
 * `@/lib/ownership` would pull the Prisma client into the browser bundle. Server callers can keep
 * importing it from `@/lib/ownership`, which re-exports it.
 */
export type LibraryOwner = 'starter' | 'mine' | 'partner'
