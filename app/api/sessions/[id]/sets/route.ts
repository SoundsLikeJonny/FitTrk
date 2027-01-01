export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, exercisesUsable, notFound } from '@/lib/ownership'

const ownedSession = (id: string, userId: string) =>
  prisma.workoutSession.findFirst({
    where: { id, userId },
    select: { id: true, coopSessionId: true },
  })

// The twin session is the caller's coopSessionId, re-scoped to the resolved partner. No finishedAt
// filter: a twin whose partner already finished still receives the mirror, and the caller's write
// still succeeds.
const twinSessionFor = async (coopSessionId: string | null, partnerId: string | null) => {
  if (!coopSessionId || !partnerId) return null
  const twin = await prisma.workoutSession.findFirst({
    where: { id: coopSessionId, userId: partnerId },
    select: { id: true },
  })
  return twin?.id ?? null
}

type SetLogReader = { setLog: { findFirst: typeof prisma.setLog.findFirst } }

// One order per (session, exercise): keep the exercise's existing position, else append.
const orderFor = async (tx: SetLogReader, sessionId: string, exerciseId: string) => {
  const existing = await tx.setLog.findFirst({
    where: { sessionId, exerciseId },
    select: { order: true },
  })
  if (existing) return existing.order
  const last = await tx.setLog.findFirst({
    where: { sessionId },
    orderBy: { order: 'desc' },
    select: { order: true },
  })
  return (last?.order ?? -1) + 1
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const body = await request.json()
  const { exerciseId, setNumber, weight, reps } = body ?? {}

  const owned = await ownedSession(id, session.user.id)
  if (!owned) return notFound()
  const partnerId = await acceptedPartnerId(session.user.id)
  if (!(await exercisesUsable([exerciseId], session.user.id, partnerId))) {
    return NextResponse.json({ error: 'Exercise not found' }, { status: 404 })
  }

  const twinSessionId = await twinSessionFor(owned.coopSessionId, partnerId)
  const data = {
    exerciseId,
    setNumber: setNumber ?? 1,
    weight: weight ?? 0,
    reps: reps ?? 0,
    completed: false,
  }

  if (!twinSessionId) {
    const order = await orderFor(prisma, id, exerciseId)
    const setLog = await prisma.setLog.create({
      data: { sessionId: id, ...data, order, coopSetId: null, createdByUserId: session.user.id },
      include: { exercise: true },
    })
    return NextResponse.json(setLog)
  }

  // Interactive callback, not the array form: the caller's new id must be written onto the twin
  // and the twin's new id back onto the caller's row.
  const setLog = await prisma.$transaction(
    async (tx) => {
      const order = await orderFor(tx, id, exerciseId)
      const callerSet = await tx.setLog.create({
        data: { sessionId: id, ...data, order, createdByUserId: session.user.id },
        include: { exercise: true },
      })
      const twinOrder = await orderFor(tx, twinSessionId, exerciseId)
      const twinSet = await tx.setLog.create({
        data: {
          sessionId: twinSessionId,
          ...data,
          order: twinOrder,
          coopSetId: callerSet.id,
          createdByUserId: session.user.id,
        },
      })
      await tx.setLog.updateMany({
        where: { id: callerSet.id, sessionId: id },
        data: { coopSetId: twinSet.id },
      })
      return { ...callerSet, coopSetId: twinSet.id }
    },
    { timeout: 15000 }
  )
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
  const owned = await ownedSession(id, session.user.id)
  if (!owned) return notFound()

  const callerSets = await prisma.setLog.findMany({
    where: { sessionId: id, exerciseId },
    select: { id: true, coopSetId: true },
  })
  const twinIds = callerSets.map((s) => s.coopSetId).filter((v): v is string => v !== null)

  const partnerId = twinIds.length > 0 ? await acceptedPartnerId(session.user.id) : null
  const twinSessionId =
    twinIds.length > 0 ? await twinSessionFor(owned.coopSessionId, partnerId) : null

  if (twinIds.length === 0 || !twinSessionId) {
    await prisma.setLog.deleteMany({ where: { sessionId: id, exerciseId } })
    return NextResponse.json({ success: true })
  }

  await prisma.$transaction([
    prisma.setLog.deleteMany({ where: { sessionId: id, exerciseId } }),
    prisma.setLog.deleteMany({ where: { id: { in: twinIds }, sessionId: twinSessionId } }),
  ])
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
  const { setId, partnerSetId, weight, reps, completed, rpe } = body ?? {}

  if ((setId && partnerSetId) || (!setId && !partnerSetId)) {
    return NextResponse.json(
      { error: partnerSetId ? 'Provide setId or partnerSetId, not both' : 'setId required' },
      { status: 400 }
    )
  }

  const data = {
    weight: weight !== undefined ? weight : undefined,
    reps: reps !== undefined ? reps : undefined,
    completed: completed !== undefined ? completed : undefined,
    rpe: rpe !== undefined ? rpe : undefined,
  }
  // A body carrying only an id leaves every field undefined; mirroring that would reach the other
  // row as updateMany({ data: {} }), so both paths take the single-row path instead.
  const hasChanges = Object.values(data).some((value) => value !== undefined)

  if (partnerSetId) {
    const owned = await ownedSession(id, session.user.id)
    if (!owned) return notFound()
    const partnerId = await acceptedPartnerId(session.user.id)
    const twinSessionId = await twinSessionFor(owned.coopSessionId, partnerId)
    if (!twinSessionId) return notFound()
    const twinSet = await prisma.setLog.findFirst({
      where: { id: partnerSetId, sessionId: twinSessionId },
      select: { id: true, coopSetId: true },
    })
    if (!twinSet) return notFound()

    if (!twinSet.coopSetId || !hasChanges) {
      const updated = await prisma.setLog.update({
        where: { id: partnerSetId, sessionId: twinSessionId },
        data,
        include: { exercise: true },
      })
      return NextResponse.json(updated)
    }

    const [updated] = await prisma.$transaction([
      prisma.setLog.update({ where: { id: partnerSetId, sessionId: twinSessionId }, data, include: { exercise: true } }),
      prisma.setLog.updateMany({
        where: { id: twinSet.coopSetId, sessionId: id },
        data,
      }),
    ])
    return NextResponse.json(updated)
  }

  const owned = await prisma.setLog.findFirst({
    where: { id: setId, sessionId: id, session: { userId: session.user.id } },
    select: { id: true, coopSetId: true, session: { select: { coopSessionId: true } } },
  })
  if (!owned) return notFound()

  const partnerId = owned.coopSetId ? await acceptedPartnerId(session.user.id) : null
  const twinSessionId = owned.coopSetId
    ? await twinSessionFor(owned.session.coopSessionId, partnerId)
    : null

  if (!owned.coopSetId || !twinSessionId || !hasChanges) {
    const updated = await prisma.setLog.update({
      where: { id: setId },
      data,
      include: { exercise: true },
    })
    return NextResponse.json(updated)
  }

  const [updated] = await prisma.$transaction([
    prisma.setLog.update({ where: { id: setId }, data, include: { exercise: true } }),
    prisma.setLog.updateMany({
      where: { id: owned.coopSetId, sessionId: twinSessionId },
      data,
    }),
  ])
  return NextResponse.json(updated)
}
