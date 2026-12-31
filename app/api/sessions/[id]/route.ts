export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, notFound } from '@/lib/ownership'

// The twin session is the caller's coopSessionId, re-scoped to the resolved partner. No finishedAt
// filter: an already-finished twin is still resolved, and the write below is what declines to touch
// it, so the caller's own update never depends on the twin's state.
const twinSessionFor = async (coopSessionId: string | null, partnerId: string | null) => {
  if (!coopSessionId || !partnerId) return null
  const twin = await prisma.workoutSession.findFirst({
    where: { id: coopSessionId, userId: partnerId },
    select: { id: true },
  })
  return twin?.id ?? null
}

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

  const owned = await prisma.workoutSession.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true, coopSessionId: true },
  })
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

  const data = {
    finishedAt: finishedAt ? new Date(finishedAt) : undefined,
    durationSec: durationSec ?? undefined,
    notes: notes ?? undefined,
  }
  const include = {
    setLogs: {
      include: { exercise: true },
      orderBy: [{ order: 'asc' as const }, { setNumber: 'asc' as const }],
    },
  }

  // A notes-only PUT must not finish the twin: the twin write is gated on the caller's finish, and
  // a session with no twin link never pays for the partnership lookup.
  const partnerId =
    finishedAt && owned.coopSessionId ? await acceptedPartnerId(session.user.id) : null
  const twinSessionId = finishedAt ? await twinSessionFor(owned.coopSessionId, partnerId) : null

  if (!twinSessionId || !partnerId) {
    const updated = await prisma.workoutSession.update({ where: { id }, data, include })
    return NextResponse.json(updated)
  }

  // `finishedAt: null` in the twin's where is what makes "closed rather than written to" a database
  // decision: a twin the partner already finished matches 0 rows and keeps its own values.
  const [updated] = await prisma.$transaction(
    [
      prisma.workoutSession.update({ where: { id }, data, include }),
      prisma.workoutSession.updateMany({
        where: { id: twinSessionId, userId: partnerId, finishedAt: null },
        data: { finishedAt: data.finishedAt, durationSec: data.durationSec },
      }),
    ],
    { timeout: 15000 }
  )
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
