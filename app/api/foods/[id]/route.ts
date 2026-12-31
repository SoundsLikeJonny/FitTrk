export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { findDuplicateFoods } from '@/lib/food-utils'
import { isForeignKeyViolation, writeAccessFor, writeGuard } from '@/lib/ownership'

const REFERENCED = {
  error: 'This food is still used by a food entry. Remove those entries first.',
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const row = await prisma.food.findUnique({ where: { id }, select: { userId: true } })
  const access = await writeAccessFor(session.user.id, row?.userId ?? null)
  const denied = writeGuard(row, session.user.id, 'food', access)
  if (denied) return denied
  const body = await request.json()
  if (body.name && !body.force) {
    const dupes = await findDuplicateFoods(body.name, session.user.id, id)
    if (dupes.length > 0) {
      return NextResponse.json(
        { error: 'duplicate', message: 'Another food with this name already exists', foods: dupes },
        { status: 409 },
      )
    }
  }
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
  // FoodEntry.food carries no onDelete, so Prisma defaults to Restrict. Count first so a
  // referenced row returns a 409 with a message instead of failing the delete.
  const entries = await prisma.foodEntry.count({ where: { foodId: id } })
  if (entries > 0) return NextResponse.json(REFERENCED, { status: 409 })
  try {
    await prisma.food.delete({ where: { id } })
  } catch (error) {
    // An entry can land between the count and the delete; the foreign key still rejects the delete.
    if (isForeignKeyViolation(error)) return NextResponse.json(REFERENCED, { status: 409 })
    throw error
  }
  return NextResponse.json({ success: true })
}
