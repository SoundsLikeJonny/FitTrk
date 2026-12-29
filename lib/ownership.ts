import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'

// Foods and exercises are either shared starter rows (userId null, isCustom false), readable and
// usable by everyone, or private rows owned by one user. Matches the GET /api/foods and
// GET /api/exercises list filters.
export const usableBy = (userId: string) => ({
  OR: [{ userId: null, isCustom: false }, { userId }],
})

export const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })

export const sharedReadOnly = (kind: 'food' | 'exercise') =>
  NextResponse.json(
    { error: `Shared starter ${kind === 'food' ? 'foods' : 'exercises'} can't be edited or deleted. Add your own instead.` },
    { status: 403 }
  )

/**
 * Decide whether the caller may edit/delete a food or exercise row.
 * Returns null when allowed, otherwise the response to send.
 */
export function writeGuard(
  row: { userId: string | null } | null,
  userId: string,
  kind: 'food' | 'exercise'
): NextResponse | null {
  if (!row) return notFound()
  if (row.userId === null) return sharedReadOnly(kind)
  if (row.userId !== userId) return notFound()
  return null
}

/** True when every exercise id is a shared starter exercise or one of the caller's own. */
export async function exercisesUsable(ids: unknown[], userId: string): Promise<boolean> {
  if (!ids.every((id) => typeof id === 'string' && id.length > 0)) return false
  const unique = Array.from(new Set(ids as string[]))
  if (unique.length === 0) return true
  const count = await prisma.exercise.count({ where: { id: { in: unique }, ...usableBy(userId) } })
  return count === unique.length
}
