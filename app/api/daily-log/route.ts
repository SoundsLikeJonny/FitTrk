export const dynamic = 'force-dynamic'
import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, acceptedPartnerIdOrNull, redactForeignFoodOwner, redactForeignFoodOwners, usableBy } from '@/lib/ownership'

// The partner-only pre-check keys on a `coopGroupId` the caller supplies, so the row it finds can
// already sit on the partner day under a third user's food. Redact that owner, as GET does, before
// the row leaves the route. A shared starter food, the caller's food and the partner's food pass
// through untouched.
function redactEntryFood<T extends { food?: { userId: string | null } | null }>(
  entry: T,
  userId: string,
  partnerId: string | null
): T {
  if (!entry?.food) return entry
  return { ...entry, food: redactForeignFoodOwner(entry.food, userId, partnerId) }
}

// A concurrent read of the same day upserts the same (userId, date) row, so the loser of that race
// gets P2002 on DailyLog_userId_date_key. Re-read the day instead of failing the add.
async function upsertDay(userId: string, date: Date) {
  try {
    return await prisma.dailyLog.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date },
      update: {},
    })
  } catch (err) {
    if ((err as { code?: string })?.code !== 'P2002') throw err
    const existing = await prisma.dailyLog.findUnique({ where: { userId_date: { userId, date } } })
    if (!existing) throw err
    return existing
  }
}

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const dateStr = new URL(request.url).searchParams.get('date') ?? new Date().toISOString().slice(0, 10)
  const date = new Date(dateStr + 'T00:00:00.000Z')
  // A co-op twin keeps the partner's foodId after the partnership is revoked, so the food include can
  // still name an ex-partner. Resolve the partner once and redact any owner the caller may not read.
  const partnerId = await acceptedPartnerIdOrNull(session.user.id)
  let log = await prisma.dailyLog.findUnique({
    where: { userId_date: { userId: session.user.id, date } },
    include: { entries: { include: { food: true }, orderBy: { order: 'asc' } } },
  })
  if (!log) {
    log = await prisma.dailyLog.upsert({
      where: { userId_date: { userId: session.user.id, date } },
      create: { userId: session.user.id, date },
      update: {},
      include: { entries: { include: { food: true }, orderBy: { order: 'asc' } } },
    })
  }
  return NextResponse.json(redactForeignFoodOwners(log, session.user.id, partnerId))
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json()
  const { date, foodId, multiplier, amountG, coop, coopGroupId, coopFor } = body ?? {}
  if (typeof foodId !== 'string' || !foodId) return NextResponse.json({ error: 'foodId required' }, { status: 400 })
  const partnerId = await acceptedPartnerId(session.user.id)
  const food = await prisma.food.findFirst({ where: { id: foodId, ...usableBy(session.user.id, partnerId) }, select: { id: true } })
  if (!food) return NextResponse.json({ error: 'Food not found' }, { status: 404 })
  const d = new Date((date ?? new Date().toISOString().slice(0, 10)) + 'T00:00:00.000Z')
  const data = { foodId, multiplier: multiplier ?? 1, amountG: amountG ?? null }

  const groupId = coop === true
    ? (typeof coopGroupId === 'string' && coopGroupId ? coopGroupId : randomUUID())
    : null
  const partnerOnly = coop === true && coopFor === 'partner'

  // The partner-only branch sits before the caller's upsert, so no caller day and no caller entry
  // is written on that path. One row cannot half-commit, so it needs no transaction.
  if (partnerOnly && groupId) {
    if (!partnerId) return NextResponse.json({ error: 'No accepted partner' }, { status: 409 })
    const partnerLog = await upsertDay(partnerId, d)
    const partnerCount = await prisma.foodEntry.count({ where: { dailyLogId: partnerLog.id } })
    const existing = await prisma.foodEntry.findFirst({
      where: { dailyLogId: partnerLog.id, coopGroupId: groupId },
      include: { food: true },
    })
    if (existing) return NextResponse.json(redactEntryFood(existing, session.user.id, partnerId))
    try {
      const entry = await prisma.foodEntry.create({
        data: { dailyLogId: partnerLog.id, ...data, order: partnerCount, coopGroupId: groupId },
        include: { food: true },
      })
      return NextResponse.json(entry)
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err
      const existing = await prisma.foodEntry.findFirst({
        where: { dailyLogId: partnerLog.id, coopGroupId: groupId },
        include: { food: true },
      })
      if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json(redactEntryFood(existing, session.user.id, partnerId))
    }
  }

  const log = await upsertDay(session.user.id, d)
  const count = await prisma.foodEntry.count({ where: { dailyLogId: log.id } })

  if (!groupId || !partnerId) {
    const entry = await prisma.foodEntry.create({
      data: { dailyLogId: log.id, ...data, order: count, coopGroupId: null },
      include: { food: true },
    })
    return NextResponse.json(entry)
  }

  const partnerLog = await upsertDay(partnerId, d)
  const partnerCount = await prisma.foodEntry.count({ where: { dailyLogId: partnerLog.id } })

  // Idempotency is a pre-check, not a unique constraint: `prisma db push` refuses to add a unique
  // constraint to a table that already has rows without --accept-data-loss, and vercel.json must not
  // carry that flag. The P2002 catch below stays as a safety net if one is ever added.
  const existing = await prisma.foodEntry.findFirst({
    where: { dailyLogId: log.id, coopGroupId: groupId },
    include: { food: true },
  })
  if (existing) return NextResponse.json(existing)

  try {
    const [entry] = await prisma.$transaction([
      prisma.foodEntry.create({
        data: { dailyLogId: log.id, ...data, order: count, coopGroupId: groupId },
        include: { food: true },
      }),
      prisma.foodEntry.create({
        data: { dailyLogId: partnerLog.id, ...data, order: partnerCount, coopGroupId: groupId },
        include: { food: true },
      }),
    ])
    return NextResponse.json(entry)
  } catch (err) {
    if ((err as { code?: string })?.code !== 'P2002') throw err
    const existing = await prisma.foodEntry.findFirst({
      where: { dailyLogId: log.id, coopGroupId: groupId },
      include: { food: true },
    })
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(existing)
  }
}
