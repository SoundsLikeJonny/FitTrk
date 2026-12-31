export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerIdOrNull, libraryOwner, usableBy } from '@/lib/ownership'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const partnerId = await acceptedPartnerIdOrNull(session.user.id)
  const exercises = await prisma.exercise.findMany({
    where: usableBy(session.user.id, partnerId),
    orderBy: [{ bodyPart: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    take: 500,
  })
  return NextResponse.json(
    exercises.map((row) => ({ ...row, owner: libraryOwner(row, session.user.id) }))
  )
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { name, bodyPart, category, weightType, restSeconds, defaultSets, defaultReps } = body ?? {}

  if (!name || !bodyPart || !category) {
    return NextResponse.json({ error: 'Name, bodyPart, and category are required' }, { status: 400 })
  }

  const exercise = await prisma.exercise.create({
    data: {
      name,
      bodyPart,
      category: category ?? 'compound',
      weightType: weightType ?? 'barbell',
      restSeconds: restSeconds ?? 90,
      defaultSets: defaultSets ?? 3,
      defaultReps: defaultReps ?? 10,
      isCustom: true,
      userId: session.user.id,
    },
  })
  return NextResponse.json(exercise)
}
