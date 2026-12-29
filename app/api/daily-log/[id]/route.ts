export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { notFound } from '@/lib/ownership'

const ownedEntry = (id: string, userId: string) =>
  prisma.foodEntry.findFirst({ where: { id, dailyLog: { userId } }, select: { id: true } })

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  if (!(await ownedEntry(id, session.user.id))) return notFound()
  const body = await request.json()
  const entry = await prisma.foodEntry.update({
    where: { id },
    data: {
      multiplier: body.multiplier ?? undefined,
      amountG: body.amountG !== undefined ? body.amountG : undefined,
    },
    include: { food: true },
  })
  return NextResponse.json(entry)
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const { count } = await prisma.foodEntry.deleteMany({ where: { id, dailyLog: { userId: session.user.id } } })
  if (count === 0) return notFound()
  return NextResponse.json({ success: true })
}
