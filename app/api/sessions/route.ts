export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId } from '@/lib/ownership'

const sessionInclude = {
  setLogs: { include: { exercise: true }, orderBy: [{ order: 'asc' as const }, { setNumber: 'asc' as const }] },
}

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(request.url)
  const active = url.searchParams.get('active')

  if (active === 'true') {
    const activeSession = await prisma.workoutSession.findFirst({
      where: { userId: session.user.id, finishedAt: null },
      include: { ...sessionInclude, template: true },
      orderBy: { startedAt: 'desc' },
    })
    return NextResponse.json(activeSession ?? null)
  }

  const limit = parseInt(url.searchParams.get('limit') ?? '50', 10)
  const offset = parseInt(url.searchParams.get('offset') ?? '0', 10)

  const sessions = await prisma.workoutSession.findMany({
    where: { userId: session.user.id, finishedAt: { not: null } },
    include: { ...sessionInclude, template: true },
    orderBy: { startedAt: 'desc' },
    take: limit,
    skip: offset,
  })
  return NextResponse.json(sessions)
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { templateId, name, sessionId } = body ?? {}
  // Honoured only as a non-empty string; anything else takes the pre-existing path.
  const joinId = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : null

  const existing = await prisma.workoutSession.findFirst({
    where: { userId: session.user.id, finishedAt: null },
    select: { id: true, name: true, coopSessionId: true },
    // Deterministic: the repeat-join comparison below reads this row, so with two open sessions
    // the newest must be the one compared.
    orderBy: { startedAt: 'desc' },
  })
  if (existing) {
    // Repeat join: the caller's active session is already this session's twin.
    if (joinId && existing.coopSessionId === joinId) {
      const joined = await prisma.workoutSession.findFirst({
        where: { id: existing.id, userId: session.user.id },
        include: sessionInclude,
      })
      return NextResponse.json(joined)
    }
    return NextResponse.json(
      { error: 'You already have an active workout', sessionId: existing.id, name: existing.name },
      { status: 409 }
    )
  }

  if (joinId) {
    const partnerId = await acceptedPartnerId(session.user.id)
    if (!partnerId) return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    // An already-twinned session is not joinable: a three-way link is unrepresentable.
    const partnerSession = await prisma.workoutSession.findFirst({
      where: { id: joinId, userId: partnerId, finishedAt: null, coopSessionId: null },
      include: { setLogs: { orderBy: [{ order: 'asc' }, { setNumber: 'asc' }] } },
    })
    if (!partnerSession) return NextResponse.json({ error: 'Session not found' }, { status: 404 })

    // Interactive callback, not the array form: each new SetLog id must be written back onto the
    // partner's row. 2 + 2N statements, so the 5s default is raised.
    const twin = await prisma.$transaction(
      async (tx) => {
        const created = await tx.workoutSession.create({
          data: {
            userId: session.user.id,
            templateId: null,
            name: partnerSession.name,
            coopSessionId: partnerSession.id,
          },
        })
        await tx.workoutSession.updateMany({
          where: { id: partnerSession.id, userId: partnerId },
          data: { coopSessionId: created.id },
        })
        for (const set of partnerSession.setLogs) {
          const copy = await tx.setLog.create({
            data: {
              sessionId: created.id,
              exerciseId: set.exerciseId,
              order: set.order,
              setNumber: set.setNumber,
              weight: set.weight,
              reps: set.reps,
              completed: false,
              coopSetId: set.id,
              // The copy reproduces the partner's set, so attribution follows the author.
              createdByUserId: set.createdByUserId ?? partnerId,
            },
          })
          await tx.setLog.updateMany({
            where: { id: set.id, sessionId: partnerSession.id, session: { userId: partnerId } },
            data: { coopSetId: copy.id },
          })
        }
        return created
      },
      { timeout: 15000 }
    )

    const joined = await prisma.workoutSession.findFirst({
      where: { id: twin.id, userId: session.user.id },
      include: sessionInclude,
    })
    return NextResponse.json(joined)
  }

  let workoutName = name ?? 'Workout'
  let setLogsData: any[] = []

  if (templateId) {
    const template = await prisma.workoutTemplate.findFirst({
      where: { id: templateId, userId: session.user.id },
      include: { exercises: { include: { exercise: true }, orderBy: { order: 'asc' } } },
    })
    // Never link a session to a template the caller doesn't own.
    if (!template) return NextResponse.json({ error: 'Template not found' }, { status: 404 })
    if (template) {
      workoutName = template.name
      // Get previous performance for each exercise
      for (const [index, te] of (template.exercises ?? []).entries()) {
        for (let s = 1; s <= te.sets; s++) {
          // Find previous best for this exercise
          const prevLog = await prisma.setLog.findFirst({
            where: {
              exerciseId: te.exerciseId,
              completed: true,
              session: { userId: session.user.id, finishedAt: { not: null } },
            },
            orderBy: { session: { startedAt: 'desc' } },
          })
          setLogsData.push({
            exerciseId: te.exerciseId,
            order: index,
            setNumber: s,
            weight: prevLog?.weight ?? te.weight,
            reps: prevLog?.reps ?? te.reps,
            completed: false,
            createdByUserId: session.user.id,
          })
        }
      }
    }
  }

  const workoutSession = await prisma.workoutSession.create({
    data: {
      userId: session.user.id,
      templateId: templateId ?? null,
      coopSessionId: null,
      name: workoutName,
      setLogs: {
        create: setLogsData,
      },
    },
    include: sessionInclude,
  })
  return NextResponse.json(workoutSession)
}
