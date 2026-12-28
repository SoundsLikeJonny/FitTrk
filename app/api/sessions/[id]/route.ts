export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { notFound } from '@/lib/ownership'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const ws = await prisma.workoutSession.findFirst({
    where: { id, userId: session.user.id },
    include: {
      setLogs: { include: { exercise: true }, orderBy: [{ order: 'asc' }, { setNumber: 'asc' }] },
    },
  })
  if (!ws) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(ws)
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const owned = await prisma.workoutSession.findFirst({ where: { id, userId: session.user.id }, select: { id: true } })
  if (!owned) return notFound()

  const body = await request.json()
  const { finishedAt, durationSec, notes, sets, exerciseOrder } = body ?? {}

  // Persist the exercise order the user arranged mid-workout.
  if (Array.isArray(exerciseOrder) && exerciseOrder.length > 0) {
    await prisma.$transaction(
      exerciseOrder.map((exerciseId: string, index: number) =>
        prisma.setLog.updateMany({
          where: { sessionId: id, exerciseId, session: { userId: session.user.id } },
          data: { order: index },
        })
      )
    )
  }

  // Update sets if provided
  if (sets && Array.isArray(sets)) {
    for (const s of sets) {
      if (s.id) {
        // Only sets that belong to this (owned) session; foreign set ids are ignored.
        await prisma.setLog.updateMany({
          where: { id: s.id, sessionId: id },
          data: {
            weight: s.weight ?? undefined,
            reps: s.reps ?? undefined,
            completed: s.completed ?? undefined,
            rpe: s.rpe ?? undefined,
          },
        })
      }
    }
  }

  const updated = await prisma.workoutSession.update({
    where: { id },
    data: {
      finishedAt: finishedAt ? new Date(finishedAt) : undefined,
      durationSec: durationSec ?? undefined,
      notes: notes ?? undefined,
    },
    include: {
      setLogs: { include: { exercise: true }, orderBy: [{ order: 'asc' }, { setNumber: 'asc' }] },
    },
  })
  return NextResponse.json(updated)
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const { count } = await prisma.workoutSession.deleteMany({ where: { id, userId: session.user.id } })
  if (count === 0) return notFound()
  return NextResponse.json({ success: true })
}
