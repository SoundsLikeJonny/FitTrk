export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, redactForeignFoodOwners } from '@/lib/ownership'

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const dateStr = new URL(request.url).searchParams.get('date') ?? new Date().toISOString().slice(0, 10)
  const date = new Date(dateStr + 'T00:00:00.000Z')
  // The partner id comes from the partnership row, never from the request: a `partnerId` query
  // param would be an IDOR. No accepted partnership means no partner day to read.
  const partnerId = await acceptedPartnerId(session.user.id)
  if (!partnerId) return NextResponse.json({ partnerName: null, entries: [] })
  // A read only: the caller's own day is upserted on demand, but a partner's day must never be
  // created by someone else's request.
  const [partner, log] = await Promise.all([
    prisma.user.findUnique({ where: { id: partnerId }, select: { name: true } }),
    prisma.dailyLog.findUnique({
      where: { userId_date: { userId: partnerId, date } },
      include: { entries: { include: { food: true }, orderBy: { order: 'asc' } } },
    }),
  ])
  const entries = log ? redactForeignFoodOwners(log, session.user.id, partnerId).entries : []
  return NextResponse.json({ partnerName: partner?.name ?? null, entries })
}
