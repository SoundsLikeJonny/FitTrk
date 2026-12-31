export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { findDuplicateFoods } from '@/lib/food-utils'
import { acceptedPartnerIdOrNull, libraryOwner, usableBy } from '@/lib/ownership'

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const q = new URL(request.url).searchParams.get('q') ?? ''
  const partnerId = await acceptedPartnerIdOrNull(session.user.id)
  const foods = await prisma.food.findMany({
    where: {
      ...usableBy(session.user.id, partnerId),
      ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: 500,
  })
  return NextResponse.json(
    foods.map((row) => ({ ...row, owner: libraryOwner(row, session.user.id) }))
  )
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json()
  const { name, amountG, cal, fatG, carbG, proteinG, typicalG, presets, force } = body ?? {}
  if (!name) return NextResponse.json({ error: 'Name required' }, { status: 400 })
  if (!force) {
    const dupes = await findDuplicateFoods(name, session.user.id)
    if (dupes.length > 0) {
      return NextResponse.json(
        { error: 'duplicate', message: 'A food with this name already exists', foods: dupes },
        { status: 409 },
      )
    }
  }
  const food = await prisma.food.create({
    data: {
      name, amountG: amountG ?? 100, cal: cal ?? 0, fatG: fatG ?? 0,
      carbG: carbG ?? 0, proteinG: proteinG ?? 0, typicalG: typicalG ?? 100,
      isCustom: true, userId: session.user.id,
      presets: presets ? JSON.stringify(presets) : '[0.5, 1, 2]',
    },
  })
  return NextResponse.json(food)
}
