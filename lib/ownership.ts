import { NextResponse } from 'next/server'
import type { Partnership } from '@prisma/client'
import { prisma } from '@/lib/db'
import type { LibraryOwner } from '@/lib/library-owner'
import { calcTargets } from '@/lib/nutrition'

// Foods and exercises are either shared starter rows (userId null, isCustom false), readable and
// usable by everyone, or private rows owned by one user. Matches the GET /api/foods and
// GET /api/exercises list filters. An accepted partner's rows join the caller's own when the
// caller passes the partner id resolved once per request by acceptedPartnerId.
export const usableBy = (userId: string, partnerId?: string | null) => ({
  OR: [
    { userId: null, isCustom: false },
    { userId },
    ...(partnerId && partnerId !== userId ? [{ userId: partnerId }] : []),
  ],
})

export const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })

/**
 * True when a Prisma write failed on a foreign-key constraint. A reference count guards the common
 * case; this catches a reference that lands between the count and the delete, so the caller gets a
 * 409 instead of a 500.
 */
export function isForeignKeyViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2003'
}

/**
 * True when a Prisma delete or update matched no row. Two requests can pass the same read and the
 * second write then finds nothing, so the caller answers 404 instead of 500.
 */
export function isMissingRecord(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2025'
}

/** Where a food or exercise row came from, from the caller's point of view. */
export type { LibraryOwner } from '@/lib/library-owner'

/**
 * Provenance of a library row for the caller. Takes no partner id: the list queries already
 * guarantee the only non-caller owner present is the accepted partner.
 */
export function libraryOwner(row: { userId: string | null }, userId: string): LibraryOwner {
  if (row.userId === null) return 'starter'
  return row.userId === userId ? 'mine' : 'partner'
}

/** The caller's write access to one library row, resolved once per request. */
export type WriteAccess = { partnerId: string | null; canWritePartner: boolean }

export const partnerReadOnly = (kind: 'food' | 'exercise') =>
  NextResponse.json(
    { error: `Your partner hasn't allowed you to edit their ${kind === 'food' ? 'food' : 'exercise'} library.` },
    { status: 403 }
  )

/**
 * Resolve the caller's write access to a row owned by `ownerId`, once per request. A null or
 * self owner, a partnership that is not accepted, and a failed lookup all deny without naming a
 * partner, so the guard falls through to its 404.
 */
export async function writeAccessFor(
  callerId: string,
  ownerId: string | null
): Promise<WriteAccess> {
  if (ownerId === null || ownerId === callerId) return { partnerId: null, canWritePartner: false }
  try {
    const row = await getPartnership(callerId, ownerId)
    if (!row || row.status !== 'accepted') return { partnerId: null, canWritePartner: false }
    return { partnerId: ownerId, canWritePartner: canWriteOnRow(row, callerId) }
  } catch {
    return { partnerId: null, canWritePartner: false }
  }
}

/**
 * Decide whether the caller may edit/delete a food or exercise row.
 * Returns null when allowed, otherwise the response to send.
 *
 * `access` carries the already-resolved partnership answer so the guard stays synchronous and
 * pure. It names the partner id as well as the flag: with a bare boolean the guard could not tell
 * "the accepted partner's row, flag off" (403) from "a third user's row" (404), and it would allow
 * a third user's row whenever a caller passed `true`.
 */
export function writeGuard(
  row: { userId: string | null } | null,
  userId: string,
  kind: 'food' | 'exercise',
  access?: WriteAccess
): NextResponse | null {
  if (!row) return notFound()
  if (row.userId === null) return null
  if (row.userId === userId) return null
  if (access && access.partnerId === row.userId) {
    return access.canWritePartner ? null : partnerReadOnly(kind)
  }
  return notFound()
}

/** True when every exercise id is a shared starter exercise, the caller's own, or the accepted partner's. */
export async function exercisesUsable(
  ids: unknown[],
  userId: string,
  partnerId?: string | null
): Promise<boolean> {
  if (!ids.every((id) => typeof id === 'string' && id.length > 0)) return false
  const unique = Array.from(new Set(ids as string[]))
  if (unique.length === 0) return true
  const count = await prisma.exercise.count({
    where: { id: { in: unique }, ...usableBy(userId, partnerId) },
  })
  return count === unique.length
}

// --- Partnerships -------------------------------------------------------------------------
// One row per user pair, stored with userAId < userBId so a reversed duplicate is impossible.

export const PARTNERSHIP_STATUSES = ['pending', 'accepted', 'declined'] as const
export type PartnershipStatus = (typeof PARTNERSHIP_STATUSES)[number]

/** Orders a pair so the same two users always map to the same row. */
export function canonicalPair(a: string, b: string): { userAId: string; userBId: string } {
  if (a === b) throw new Error('A partnership needs two different users')
  return a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a }
}

/** The mutable columns of a partnership row. `id`, the two user ids and the timestamps are not. */
export type PartnershipWrite = {
  status?: PartnershipStatus
  canWriteAtoB?: boolean
  canWriteBtoA?: boolean
  /** Who sent the invite. Nullable so a legacy row with no recorded inviter stays writable. */
  invitedById?: string | null
}

/**
 * The only sanctioned write path for a Partnership row. Every create/update must go through it:
 * it runs the pair through canonicalPair and upserts on the `userAId_userBId` compound key, so a
 * reversed duplicate (`{ userAId: 'b', userBId: 'a' }` next to `{ userAId: 'a', userBId: 'b' }`)
 * cannot be inserted even though `@@unique([userAId, userBId])` only constrains the ordered pair.
 * A same-user pair throws from canonicalPair and writes nothing.
 */
export async function upsertPartnership(
  userId: string,
  partnerId: string,
  data: PartnershipWrite
): Promise<Partnership> {
  const { userAId, userBId } = canonicalPair(userId, partnerId)
  return prisma.partnership.upsert({
    where: { userAId_userBId: { userAId, userBId } },
    create: { userAId, userBId, ...data },
    update: data,
  })
}

/**
 * The only sanctioned delete path for a Partnership row. It runs the pair through canonicalPair and
 * deletes on the `userAId_userBId` compound key, so a body id alone can never address a row. The
 * status the caller read is part of the filter, so a row that changed between that read and this
 * write (an invite accepted on another device) is left alone and the count is 0. A same-user pair
 * throws from canonicalPair and deletes nothing. Prisma stores `status` as a plain String, so the
 * parameter is a string rather than the narrower PartnershipStatus.
 */
export async function deletePartnership(
  userId: string,
  partnerId: string,
  status: string
): Promise<number> {
  const { userAId, userBId } = canonicalPair(userId, partnerId)
  const { count } = await prisma.partnership.deleteMany({ where: { userAId, userBId, status } })
  return count
}

/** The partnership row for a pair, in either argument order, whatever its status. */
export async function getPartnership(
  userId: string,
  partnerId: string
): Promise<Partnership | null> {
  // Asking about yourself is not a pair. Return null instead of letting canonicalPair's invariant
  // throw, so a self-id from a request body is a 404 rather than a 500.
  if (userId === partnerId) return null
  const { userAId, userBId } = canonicalPair(userId, partnerId)
  return prisma.partnership.findUnique({ where: { userAId_userBId: { userAId, userBId } } })
}

/**
 * The other user's id when the caller has an accepted partnership, else null. Newest row wins so
 * the answer is deterministic if more than one accepted row exists.
 */
export async function acceptedPartnerId(userId: string): Promise<string | null> {
  const row = await prisma.partnership.findFirst({
    where: { status: 'accepted', OR: [{ userAId: userId }, { userBId: userId }] },
    orderBy: { updatedAt: 'desc' },
  })
  if (!row || row.status !== 'accepted') return null
  return row.userAId === userId ? row.userBId : row.userAId
}

/**
 * `acceptedPartnerId`, but a failed partnership lookup degrades to "no partner" instead of
 * failing the whole read. A caller whose partnership query errors still gets their own rows.
 */
export async function acceptedPartnerIdOrNull(userId: string): Promise<string | null> {
  try {
    return await acceptedPartnerId(userId)
  } catch {
    return null
  }
}

/**
 * Strip the owner id from a food row the caller may no longer read. A co-op twin keeps the partner's
 * `foodId` after the partnership is revoked, so `GET /api/daily-log` would otherwise keep naming the
 * ex-partner as the owner. Name and macros stay: they are the entry's own content and were visible
 * while partnered. Shared starter rows (userId null), the caller's own rows and the accepted
 * partner's rows pass through untouched.
 */
export function redactForeignFoodOwner<T extends { userId: string | null }>(
  food: T,
  userId: string,
  partnerId: string | null
): T {
  if (food.userId === null || food.userId === userId || food.userId === partnerId) return food
  return { ...food, userId: null }
}

/** `redactForeignFoodOwner` over every entry of a day, leaving the log otherwise untouched. */
export function redactForeignFoodOwners<T extends object>(
  log: T,
  userId: string,
  partnerId: string | null
): T {
  const entries = (log as { entries?: { food?: { userId: string | null } | null }[] }).entries
  if (!entries) return log
  return {
    ...log,
    entries: entries.map((entry) =>
      entry?.food ? { ...entry, food: redactForeignFoodOwner(entry.food, userId, partnerId) } : entry
    ),
  }
}

/**
 * The caller→owner write flag on a partnership row, read from the caller's side. The one place the
 * direction is decided, so a reversed read cannot appear in one caller and not the other.
 */
export function canWriteOnRow(row: Partnership, callerId: string): boolean {
  return row.userAId === callerId ? row.canWriteAtoB : row.canWriteBtoA
}

/**
 * True only when the caller has an accepted partnership with the owner and the caller-to-owner
 * write flag is set. Asking about your own library is always false and never queries.
 *
 * Retained for the mobile/parity contract (spec §2.2): it is the exported predicate the generated
 * mobile client and the parity tests read, so it must keep its signature and behaviour. It has no
 * web product caller — the route-level path is `writeAccessFor`, which resolves the same flag once
 * per request and hands it to `writeGuard`. Do not delete it, and do not add a second direction
 * read here: `canWriteOnRow` stays the only place the direction is decided.
 */
export async function canWritePartnerLibrary(callerId: string, ownerId: string): Promise<boolean> {
  if (callerId === ownerId) return false
  const row = await getPartnership(callerId, ownerId)
  if (!row || row.status !== 'accepted') return false
  return canWriteOnRow(row, callerId)
}

/**
 * The partner's own macro targets, or null when the partnership grants no read or the partner has
 * no settings row. AGENTS.md rule 2: the settings read is keyed on the partner id that the
 * partnership row names, never on an id from the request, and the accepted status is re-checked
 * here rather than trusted from the caller. The caller's own targets are never a fallback: a bar
 * drawn against another person's weight, sex and mode is wrong for the partner it describes.
 *
 * `maintenance` is dropped from the projection. It is weightLb * calMultiplier * sexFactor, so at
 * the default multiplier the caller could divide it back out to the partner's body weight. Neither
 * card reads it.
 */
export type PartnerTargets = Omit<ReturnType<typeof calcTargets>, 'maintenance'>

export async function partnerTargetsFor(
  callerId: string,
  partnerId: string
): Promise<PartnerTargets | null> {
  if (callerId === partnerId) return null
  const row = await getPartnership(callerId, partnerId)
  if (!row || row.status !== 'accepted') return null
  const settings = await prisma.userSettings.findUnique({ where: { userId: partnerId } })
  if (!settings) return null
  const targets = calcTargets(settings)
  return {
    calorieMax: targets.calorieMax,
    proteinTarget: targets.proteinTarget,
    proteinMin: targets.proteinMin,
    fatMin: targets.fatMin,
    carbTarget: targets.carbTarget,
    cutDeficit: targets.cutDeficit,
  }
}
