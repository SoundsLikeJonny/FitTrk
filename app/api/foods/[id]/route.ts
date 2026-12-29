export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { writeAccessFor, writeGuard } from '@/lib/ownership'

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const row = await prisma.food.findUnique({ where: { id }, select: { userId: true } })
  const access = await writeAccessFor(session.user.id, row?.userId ?? null)
  const denied = writeGuard(row, session.user.id, 'food', access)
  if (denied) return denied
  const body = await request.json()
  const food = await prisma.food.update({
    where: { id },
    data: {
      name: body.name ?? undefined, amountG: body.amountG ?? undefined,
      cal: body.cal ?? undefined, fatG: body.fatG ?? undefined,
      carbG: body.carbG ?? undefined, proteinG: body.proteinG ?? undefined,
      typicalG: body.typicalG ?? undefined,
      presets: body.presets ? JSON.stringify(body.presets) : undefined,
    },
  })
  return NextResponse.json(food)
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const row = await prisma.food.findUnique({ where: { id }, select: { userId: true } })
  const access = await writeAccessFor(session.user.id, row?.userId ?? null)
  const denied = writeGuard(row, session.user.id, 'food', access)
  if (denied) return denied
  await prisma.food.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
