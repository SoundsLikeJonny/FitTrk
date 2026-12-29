export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, notFound } from '@/lib/ownership'

const ownedEntry = (id: string, userId: string) =>
  prisma.foodEntry.findFirst({
    where: { id, dailyLog: { userId } },
    select: { id: true, coopGroupId: true, dailyLog: { select: { date: true } } },
  })

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const owned = await ownedEntry(id, session.user.id)
  if (!owned) return notFound()
  const body = await request.json()
  const data = {
    multiplier: body.multiplier ?? undefined,
    amountG: body.amountG !== undefined ? body.amountG : undefined,
  }
  const partnerId = owned.coopGroupId ? await acceptedPartnerId(session.user.id) : null
  if (!owned.coopGroupId || !partnerId) {
    const entry = await prisma.foodEntry.update({ where: { id }, data, include: { food: true } })
    return NextResponse.json(entry)
  }
  const [entry] = await prisma.$transaction([
    prisma.foodEntry.update({ where: { id }, data, include: { food: true } }),
    prisma.foodEntry.updateMany({
      where: { coopGroupId: owned.coopGroupId, dailyLog: { userId: partnerId, date: owned.dailyLog.date } },
      data,
    }),
  ])
  return NextResponse.json(entry)
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const entry = await prisma.foodEntry.findFirst({
    where: { id, dailyLog: { userId: session.user.id } },
    select: { id: true, coopGroupId: true, dailyLog: { select: { date: true } } },
  })
  if (!entry) return notFound()
  const partnerId = entry.coopGroupId ? await acceptedPartnerId(session.user.id) : null
  if (!entry.coopGroupId || !partnerId) {
    const { count } = await prisma.foodEntry.deleteMany({ where: { id, dailyLog: { userId: session.user.id } } })
    if (count === 0) return notFound()
    return NextResponse.json({ success: true })
  }
  await prisma.$transaction([
    prisma.foodEntry.deleteMany({ where: { id, dailyLog: { userId: session.user.id } } }),
    prisma.foodEntry.deleteMany({
      where: { coopGroupId: entry.coopGroupId, dailyLog: { userId: partnerId, date: entry.dailyLog.date } },
    }),
  ])
  return NextResponse.json({ success: true })
}
