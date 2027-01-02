export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId } from '@/lib/ownership'

const sessionInclude = {
  setLogs: { include: { exercise: true }, orderBy: [{ order: 'asc' as const }, { setNumber: 'asc' as const }] },
}

type PlannedSet = {
  exerciseId: string
  order: number
  setNumber: number
  weight: number
  reps: number
}

/**
 * The template's planned sets, with the caller's previous best substituted where one exists. Null
 * when the caller does not own the template: a session is never linked to a foreign template.
 */
async function plannedSetsFor(templateId: string, userId: string) {
  const template = await prisma.workoutTemplate.findFirst({
    where: { id: templateId, userId },
    include: { exercises: { include: { exercise: true }, orderBy: { order: 'asc' } } },
  })
  if (!template) return null
  const sets: PlannedSet[] = []
  for (const [index, te] of (template.exercises ?? []).entries()) {
    for (let s = 1; s <= te.sets; s++) {
      const prevLog = await prisma.setLog.findFirst({
        where: {
          exerciseId: te.exerciseId,
          completed: true,
          session: { userId, finishedAt: { not: null } },
        },
        orderBy: { session: { startedAt: 'desc' } },
      })
      sets.push({
        exerciseId: te.exerciseId,
        order: index,
        setNumber: s,
        weight: prevLog?.weight ?? te.weight,
        reps: prevLog?.reps ?? te.reps,
      })
    }
  }
  return { name: template.name, sets }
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
  const presetId =
    typeof body?.coopPresetId === 'string' && body.coopPresetId.length > 0 ? body.coopPresetId : null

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

  if (presetId) {
    // The preset path wins over a named sessionId: a preset start is always a fresh pair.
    const preset = await prisma.coopWorkoutPreset.findFirst({
      where: { id: presetId, OR: [{ userAId: session.user.id }, { userBId: session.user.id }] },
      include: { entries: true },
    })
    if (!preset) return NextResponse.json({ error: 'Preset not found' }, { status: 404 })

    const partnerId = await acceptedPartnerId(session.user.id)
    if (!partnerId) return NextResponse.json({ error: 'Preset not found' }, { status: 404 })
    // A preset belongs to one canonical pair. A preset from a revoked pair is not startable.
    const otherId = preset.userAId === session.user.id ? preset.userBId : preset.userAId
    if (otherId !== partnerId) {
      return NextResponse.json({ error: 'Preset not found' }, { status: 404 })
    }

    const partnerOpen = await prisma.workoutSession.findFirst({
      where: { userId: partnerId, finishedAt: null },
      select: { id: true },
    })
    if (partnerOpen) {
      return NextResponse.json(
        { error: 'Your partner already has an active workout' },
        { status: 409 }
      )
    }

    // Interactive callback, not the array form: each new set id must be written back onto its
    // partner. 3 + S + 2P statements, so the 5s default is raised.
    const created = await prisma.$transaction(
      async (tx) => {
        const caller = await tx.workoutSession.create({
          data: {
            userId: session.user.id,
            templateId: null,
            name: preset.name,
            coopPresetId: preset.id,
          },
        })
        const twin = await tx.workoutSession.create({
          data: {
            userId: partnerId,
            templateId: null,
            name: preset.name,
            coopPresetId: preset.id,
            coopSessionId: caller.id,
          },
        })
        await tx.workoutSession.updateMany({
          where: { id: caller.id, userId: session.user.id },
          data: { coopSessionId: twin.id },
        })

        const mine = new Map<string, string>()
        const theirs = new Map<string, string>()
        for (const entry of preset.entries) {
          const target = entry.userId === session.user.id ? mine : entry.userId === partnerId ? theirs : null
          if (!target) continue
          for (let setNumber = 1; setNumber <= entry.sets; setNumber++) {
            const row = await tx.setLog.create({
              data: {
                sessionId: entry.userId === session.user.id ? caller.id : twin.id,
                exerciseId: entry.exerciseId,
                order: entry.order,
                setNumber,
                weight: entry.weight,
                reps: entry.reps,
                completed: false,
                createdByUserId: session.user.id,
              },
            })
            target.set(`${entry.exerciseId}:${setNumber}`, row.id)
          }
        }

        // A set with no counterpart on the other side keeps coopSetId null.
        for (const [key, callerSetId] of mine) {
          const twinSetId = theirs.get(key)
          if (!twinSetId) continue
          await tx.setLog.updateMany({
            where: { id: callerSetId, sessionId: caller.id, session: { userId: session.user.id } },
            data: { coopSetId: twinSetId },
          })
          await tx.setLog.updateMany({
            where: { id: twinSetId, sessionId: twin.id, session: { userId: partnerId } },
            data: { coopSetId: callerSetId },
          })
        }
        return caller
      },
      { timeout: 15000 }
    )

    const started = await prisma.workoutSession.findFirst({
      where: { id: created.id, userId: session.user.id },
      include: sessionInclude,
    })
    return NextResponse.json(started)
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

  // Honoured only as the literal boolean true, the same idiom as joinId above.
  const coop = body?.coop === true
  if (coop) {
    const partnerId = await acceptedPartnerId(session.user.id)
    if (!partnerId) return NextResponse.json({ error: 'No accepted partner' }, { status: 409 })

    // Any open session blocks the start, a twin included: the join control is the path for that.
    const partnerOpen = await prisma.workoutSession.findFirst({
      where: { userId: partnerId, finishedAt: null },
      select: { id: true },
    })
    if (partnerOpen) {
      return NextResponse.json(
        { error: 'Your partner already has an active workout' },
        { status: 409 }
      )
    }

    const planned = templateId ? await plannedSetsFor(templateId, session.user.id) : null
    if (templateId && !planned) {
      return NextResponse.json({ error: 'Template not found' }, { status: 404 })
    }
    const workoutName = planned?.name ?? name ?? 'Workout'
    const sets = planned?.sets ?? []

    // Interactive callback, not the array form: each new row id must be written back onto its
    // partner. 3 + 3N statements, so the 5s default is raised.
    const created = await prisma.$transaction(
      async (tx) => {
        const caller = await tx.workoutSession.create({
          data: {
            userId: session.user.id,
            templateId: templateId ?? null,
            name: workoutName,
            coopSessionId: null,
          },
        })
        const twin = await tx.workoutSession.create({
          data: {
            userId: partnerId,
            templateId: null,
            name: workoutName,
            coopSessionId: caller.id,
          },
        })
        await tx.workoutSession.updateMany({
          where: { id: caller.id, userId: session.user.id },
          data: { coopSessionId: twin.id },
        })
        for (const set of sets) {
          const callerSet = await tx.setLog.create({
            data: {
              sessionId: caller.id,
              exerciseId: set.exerciseId,
              order: set.order,
              setNumber: set.setNumber,
              weight: set.weight,
              reps: set.reps,
              completed: false,
              createdByUserId: session.user.id,
            },
          })
          const twinSet = await tx.setLog.create({
            data: {
              sessionId: twin.id,
              exerciseId: set.exerciseId,
              order: set.order,
              setNumber: set.setNumber,
              weight: set.weight,
              reps: set.reps,
              completed: false,
              coopSetId: callerSet.id,
              createdByUserId: session.user.id,
            },
          })
          await tx.setLog.updateMany({
            where: { id: callerSet.id, sessionId: caller.id, session: { userId: session.user.id } },
            data: { coopSetId: twinSet.id },
          })
        }
        return caller
      },
      { timeout: 15000 }
    )

    const started = await prisma.workoutSession.findFirst({
      where: { id: created.id, userId: session.user.id },
      include: sessionInclude,
    })
    return NextResponse.json(started)
  }

  let workoutName = name ?? 'Workout'
  let setLogsData: any[] = []

  if (templateId) {
    const planned = await plannedSetsFor(templateId, session.user.id)
    // Never link a session to a template the caller doesn't own.
    if (!planned) return NextResponse.json({ error: 'Template not found' }, { status: 404 })
    workoutName = planned.name
    setLogsData = planned.sets.map((set) => ({
      ...set,
      completed: false,
      createdByUserId: session.user.id,
    }))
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
