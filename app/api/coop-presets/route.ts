export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, canonicalPair, notFound } from '@/lib/ownership'

const setLogInclude = {
  setLogs: { orderBy: [{ order: 'asc' as const }, { setNumber: 'asc' as const }] },
}

type SetRow = {
  exerciseId: string
  order: number
  reps: number
  weight: number
}

/**
 * One entry per exercise per side. The caller's rows decide the exercise list and the order; a
 * side with no row for an exercise gets a zero entry, so both partners start from the same list.
 */
function presetEntries(
  callerId: string,
  partnerId: string,
  callerSets: SetRow[],
  partnerSets: SetRow[]
) {
  const entries: {
    exerciseId: string
    order: number
    userId: string
    sets: number
    reps: number
    weight: number
  }[] = []
  const seen = new Set<string>()
  for (const row of callerSets) {
    if (seen.has(row.exerciseId)) continue
    seen.add(row.exerciseId)
    const mine = callerSets.filter((set) => set.exerciseId === row.exerciseId)
    const theirs = partnerSets.filter((set) => set.exerciseId === row.exerciseId)
    entries.push({
      exerciseId: row.exerciseId,
      order: row.order,
      userId: callerId,
      sets: mine.length,
      reps: mine[0]?.reps ?? 0,
      weight: mine[0]?.weight ?? 0,
    })
    entries.push({
      exerciseId: row.exerciseId,
      order: row.order,
      userId: partnerId,
      sets: theirs.length,
      reps: theirs[0]?.reps ?? 0,
      weight: theirs[0]?.weight ?? 0,
    })
  }
  return entries
}

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // A revoked partnership hides the pair's presets: the caller gets an empty list, not a 404.
  const partnerId = await acceptedPartnerId(session.user.id)
  if (!partnerId) return NextResponse.json([])

  const presets = await prisma.coopWorkoutPreset.findMany({
    where: {
      OR: [
        { userAId: session.user.id, userBId: partnerId },
        { userAId: partnerId, userBId: session.user.id },
      ],
    },
    include: { entries: true },
    orderBy: { updatedAt: 'desc' },
  })
  return NextResponse.json(presets)
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { sessionId, name } = body ?? {}
  if (typeof name !== 'string' || name.trim().length === 0) {
    return NextResponse.json({ error: 'Name is required' }, { status: 400 })
  }
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const owned = await prisma.workoutSession.findFirst({
    where: { id: sessionId, userId: session.user.id },
    include: setLogInclude,
  })
  if (!owned) return notFound()
  // A solo session has no partner to share a preset with.
  if (!owned.coopSessionId) return notFound()

  const partnerId = await acceptedPartnerId(session.user.id)
  if (!partnerId) return notFound()

  const twin = await prisma.workoutSession.findFirst({
    where: { id: owned.coopSessionId, userId: partnerId },
    include: setLogInclude,
  })
  if (!twin) return notFound()

  const { userAId, userBId } = canonicalPair(session.user.id, partnerId)
  const entries = presetEntries(
    session.user.id,
    partnerId,
    owned.setLogs ?? [],
    twin.setLogs ?? []
  )

  const preset = await prisma.coopWorkoutPreset.create({
    data: {
      name,
      userAId,
      userBId,
      createdByUserId: session.user.id,
      entries: { create: entries },
    },
    include: { entries: true },
  })
  return NextResponse.json(preset, { status: 201 })
}
