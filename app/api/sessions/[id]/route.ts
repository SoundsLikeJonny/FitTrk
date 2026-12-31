export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, acceptedPartnerIdOrNull, notFound } from '@/lib/ownership'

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

// The partner's session as the read path returns it. The `userId: partnerId` term is what keeps
// rule 2: the twin read is scoped to the resolved partner, never to a body id.
const partnerSessionFor = async (coopSessionId: string | null, partnerId: string | null) => {
  if (!coopSessionId || !partnerId) return null
  return prisma.workoutSession.findFirst({
    where: { id: coopSessionId, userId: partnerId },
    include: {
      setLogs: { include: { exercise: true }, orderBy: [{ order: 'asc' }, { setNumber: 'asc' }] },
    },
  })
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

  // A legacy row carries no author. The fallback runs once, here, so neither surface repeats it.
  // A partnership query that errors degrades to "no partner": the caller still gets their own row.
  // A solo session has no twin link, so it pays no partnership query on any poll tick.
  const partnerId = ws.coopSessionId ? await acceptedPartnerIdOrNull(session.user.id) : null
  const partner = await partnerSessionFor(ws.coopSessionId, partnerId)
  return NextResponse.json({
    ...ws,
    setLogs: ws.setLogs.map((s) => ({ ...s, createdByUserId: s.createdByUserId ?? ws.userId })),
    partner: partner
      ? {
          id: partner.id,
          userId: partner.userId,
          name: partner.name,
          finishedAt: partner.finishedAt,
          restStartedAt: partner.restStartedAt,
          restDurationSec: partner.restDurationSec,
          setLogs: partner.setLogs.map((s) => ({
            ...s,
            createdByUserId: s.createdByUserId ?? partner.userId,
          })),
        }
      : null,
  })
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
  const { finishedAt, durationSec, notes, sets, exerciseOrder, restStartedAt, restDurationSec } =
    body ?? {}
  // `?? undefined` cannot express "clear this column", so a present-key test decides whether the
  // rest fields are written at all. An absent key leaves the stored value alone.
  const hasRestStartedAt = Object.prototype.hasOwnProperty.call(body ?? {}, 'restStartedAt')
  const hasRestDurationSec = Object.prototype.hasOwnProperty.call(body ?? {}, 'restDurationSec')

  // A bad rest value is the caller's mistake, so it is a 400 and never reaches Prisma.
  if (hasRestStartedAt && restStartedAt !== null && restStartedAt !== undefined) {
    if (typeof restStartedAt !== 'string' || Number.isNaN(new Date(restStartedAt).getTime())) {
      return NextResponse.json(
        { error: 'restStartedAt must be a date string or null' },
        { status: 400 }
      )
    }
  }
  if (hasRestDurationSec && restDurationSec !== null && restDurationSec !== undefined) {
    if (
      typeof restDurationSec !== 'number' ||
      !Number.isInteger(restDurationSec) ||
      restDurationSec < 0
    ) {
      return NextResponse.json(
        { error: 'restDurationSec must be a non-negative integer or null' },
        { status: 400 }
      )
    }
  }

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
    restStartedAt: hasRestStartedAt ? (restStartedAt ? new Date(restStartedAt) : null) : undefined,
    restDurationSec: hasRestDurationSec ? (restDurationSec ?? null) : undefined,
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
    const updated = await prisma.workoutSession.update({
      where: { id, userId: session.user.id },
      data,
      include,
    })
    return NextResponse.json(updated)
  }

  // `finishedAt: null` in the twin's where is what makes "closed rather than written to" a database
  // decision: a twin the partner already finished matches 0 rows and keeps its own values.
  const [updated] = await prisma.$transaction(
    [
      prisma.workoutSession.update({ where: { id, userId: session.user.id }, data, include }),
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
