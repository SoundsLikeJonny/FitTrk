export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerIdOrNull, libraryOwner, usableBy } from '@/lib/ownership'
import {
  SUGGESTED_ENTRY_SCAN_CAP,
  clampDays,
  clampLimit,
  rankSuggested,
  suggestedWindowStart,
  type SuggestedCandidate,
} from '@/lib/suggested-foods'

/** The day part of a `@db.Date` value, which Prisma hands back as UTC midnight. */
function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const params = new URL(request.url).searchParams
  const limit = clampLimit(params.get('limit'))
  const days = clampDays(params.get('days'))
  try {
    const partnerId = await acceptedPartnerIdOrNull(session.user.id)
    const entries = await prisma.foodEntry.findMany({
      where: {
        dailyLog: { userId: session.user.id, date: { gte: suggestedWindowStart(new Date(), days) } },
      },
      select: { foodId: true, dailyLog: { select: { date: true } }, food: { select: { name: true } } },
      take: SUGGESTED_ENTRY_SCAN_CAP,
      orderBy: [{ dailyLog: { date: 'desc' } }, { id: 'asc' }],
    })

    // The name rides on the entry read because it is the third ranking key, and the slice to `limit`
    // must happen after every key is known.
    const counts = new Map<string, { name: string; count: number; lastLoggedAt: string }>()
    for (const row of entries) {
      const key = dateKey(row.dailyLog.date)
      const seen = counts.get(row.foodId)
      if (!seen) {
        counts.set(row.foodId, { name: row.food.name, count: 1, lastLoggedAt: key })
        continue
      }
      seen.count += 1
      if (key > seen.lastLoggedAt) seen.lastLoggedAt = key
    }

    const ranked = rankSuggested(
      Array.from(counts, ([foodId, standing]): SuggestedCandidate => ({
        foodId,
        name: standing.name,
        count: standing.count,
        lastLoggedAt: standing.lastLoggedAt,
      })),
      limit
    )

    const foods = await prisma.food.findMany({
      where: { id: { in: ranked.map((row) => row.foodId) }, ...usableBy(session.user.id, partnerId) },
      take: limit,
    })
    const byId = new Map(foods.map((row) => [row.id, row]))

    // A food the caller may no longer read is dropped and not replaced: a backfill would read more
    // rows than the ranking names.
    const suggested = ranked.flatMap((row) => {
      const food = byId.get(row.foodId)
      if (!food) return []
      return [
        {
          ...food,
          owner: libraryOwner(food, session.user.id),
          count: row.count,
          lastLoggedAt: row.lastLoggedAt,
        },
      ]
    })

    return NextResponse.json(suggested, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    // The body is fixed: a driver message would carry a host, a port or a row.
    return NextResponse.json({ error: 'Unavailable' }, { status: 503 })
  }
}
