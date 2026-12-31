export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerIdOrNull, libraryOwner, usableBy } from '@/lib/ownership'

// A code-unit compare keeps the order identical on every runtime. localeCompare follows the
// default locale of the process, so the same rows can order differently on another host.
function compareText(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const partnerId = await acceptedPartnerIdOrNull(session.user.id)
  const rawLimit = new URL(request.url).searchParams.get('limit')
  const parsedLimit = rawLimit === null || rawLimit.trim() === '' ? NaN : Number(rawLimit)
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(12, Math.max(1, Math.floor(parsedLimit)))
    : 6
  const ranked = await prisma.foodEntry.groupBy({
    by: ['foodId'],
    where: { dailyLog: { userId: session.user.id } },
    _count: { foodId: true },
    // The foodId tie-break makes the pool order deterministic. No take cut sits here: a cut would
    // remove rows before the latest-use sort runs, so the newest foods could never enter the pool.
    orderBy: [{ _count: { foodId: 'desc' } }, { foodId: 'asc' }],
  })
  const ids = ranked.map((row) => row.foodId)
  const latest = await prisma.foodEntry.findMany({
    where: { foodId: { in: ids }, dailyLog: { userId: session.user.id } },
    distinct: ['foodId'],
    orderBy: { dailyLog: { date: 'desc' } },
    select: { foodId: true, dailyLog: { select: { date: true } } },
  })
  const readable = await prisma.food.findMany({
    where: { id: { in: ids }, ...usableBy(session.user.id, partnerId) },
  })
  const countByFood = new Map(ranked.map((row) => [row.foodId, row._count.foodId]))
  const latestByFood = new Map(latest.map((row) => [row.foodId, row.dailyLog.date.getTime()]))
  const suggested = readable
    .slice()
    .sort((a, b) => {
      const byCount = (countByFood.get(b.id) ?? 0) - (countByFood.get(a.id) ?? 0)
      if (byCount !== 0) return byCount
      const byDate = (latestByFood.get(b.id) ?? 0) - (latestByFood.get(a.id) ?? 0)
      if (byDate !== 0) return byDate
      return compareText(a.name, b.name) || compareText(a.id, b.id)
    })
    .slice(0, limit)
  const fallback =
    suggested.length > 0
      ? suggested
      : (
          await prisma.food.findMany({
            where: { userId: null, isCustom: false },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take: limit,
          })
        )
          // The database order follows the collation, so the fallback is re-sorted with the same
          // code-unit compare the ranked path uses. Both paths then agree on the same two names.
          .slice()
          .sort((a, b) => compareText(a.name, b.name) || compareText(a.id, b.id))
  return NextResponse.json(
    fallback.map((row) => ({ ...row, owner: libraryOwner(row, session.user.id) }))
  )
}
