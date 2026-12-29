export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, exercisesUsable, notFound } from '@/lib/ownership'

const ownedSession = (id: string, userId: string) =>
  prisma.workoutSession.findFirst({ where: { id, userId }, select: { id: true } })

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const body = await request.json()
  const { exerciseId, setNumber, weight, reps } = body ?? {}

  if (!(await ownedSession(id, session.user.id))) return notFound()
  const partnerId = await acceptedPartnerId(session.user.id)
  if (!(await exercisesUsable([exerciseId], session.user.id, partnerId))) {
    return NextResponse.json({ error: 'Exercise not found' }, { status: 404 })
  }

  // Keep the exercise's existing position, or append a newly added exercise to the end.
  const existing = await prisma.setLog.findFirst({
    where: { sessionId: id, exerciseId },
    select: { order: true },
  })
  let order = existing?.order
  if (order === undefined) {
    const last = await prisma.setLog.findFirst({
      where: { sessionId: id },
      orderBy: { order: 'desc' },
      select: { order: true },
    })
    order = (last?.order ?? -1) + 1
  }

  const setLog = await prisma.setLog.create({
    data: {
      sessionId: id,
      exerciseId,
      order,
      setNumber: setNumber ?? 1,
      weight: weight ?? 0,
      reps: reps ?? 0,
      completed: false,
    },
    include: { exercise: true },
  })
  return NextResponse.json(setLog)
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const url = new URL(request.url)
  const exerciseId = url.searchParams.get('exerciseId')
  if (!exerciseId) return NextResponse.json({ error: 'exerciseId required' }, { status: 400 })
  if (!(await ownedSession(id, session.user.id))) return notFound()

  await prisma.setLog.deleteMany({ where: { sessionId: id, exerciseId } })
  return NextResponse.json({ success: true })
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const body = await request.json()
  const { setId, weight, reps, completed, rpe } = body ?? {}

  if (!setId) return NextResponse.json({ error: 'setId required' }, { status: 400 })
  const owned = await prisma.setLog.findFirst({
    where: { id: setId, sessionId: id, session: { userId: session.user.id } },
    select: { id: true },
  })
  if (!owned) return notFound()

  const updated = await prisma.setLog.update({
    where: { id: setId },
    data: {
      weight: weight !== undefined ? weight : undefined,
      reps: reps !== undefined ? reps : undefined,
      completed: completed !== undefined ? completed : undefined,
      rpe: rpe !== undefined ? rpe : undefined,
    },
    include: { exercise: true },
  })
  return NextResponse.json(updated)
}
