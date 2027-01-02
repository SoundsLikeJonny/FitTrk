export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, notFound } from '@/lib/ownership'

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  const body = await request.json()
  const { setId, weight, reps } = body ?? {}
  if (!setId) return NextResponse.json({ error: 'setId required' }, { status: 400 })
  // The partner's check is the partner's own write. A body that names it is refused rather than
  // silently dropped, so a caller cannot believe the toggle landed.
  if (body && typeof body === 'object' && 'completed' in body) {
    return NextResponse.json(
      { error: 'completed is not editable on a partner set' },
      { status: 400 }
    )
  }
  if (weight === undefined && reps === undefined) {
    return NextResponse.json({ error: 'weight or reps required' }, { status: 400 })
  }
  // SetLog.weight is Float and SetLog.reps is Int. A value of the wrong type reaches Prisma and
  // throws, so the caller gets a 500 instead of a 400 and the twin mirror is lost with it.
  if (weight !== undefined && !Number.isFinite(weight)) {
    return NextResponse.json({ error: 'weight must be a finite number' }, { status: 400 })
  }
  if (reps !== undefined && !Number.isInteger(reps)) {
    return NextResponse.json({ error: 'reps must be an integer' }, { status: 400 })
  }

  const owned = await prisma.workoutSession.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true, coopSessionId: true },
  })
  if (!owned) return notFound()

  // The partner id comes from the partnership row only, never from the request body.
  const partnerId = await acceptedPartnerId(session.user.id)
  if (!partnerId) return notFound()

  const twin = owned.coopSessionId
    ? await prisma.workoutSession.findFirst({
        where: { id: owned.coopSessionId, userId: partnerId },
        select: { id: true },
      })
    : null
  if (!twin) return notFound()

  const partnerSet = await prisma.setLog.findFirst({
    where: { id: setId, sessionId: twin.id, session: { userId: partnerId } },
    select: { id: true, coopSetId: true },
  })
  // A set with no coopSetId has no caller twin to mirror to, so the write has no pair to keep in
  // step and the route refuses it.
  if (!partnerSet || !partnerSet.coopSetId) return notFound()

  const data = {
    weight: weight !== undefined ? weight : undefined,
    reps: reps !== undefined ? reps : undefined,
  }

  // One transaction, so a partner write without its twin mirror cannot commit.
  const [updated] = await prisma.$transaction(
    [
      prisma.setLog.update({
        where: { id: setId, sessionId: twin.id },
        data,
        include: { exercise: true },
      }),
      prisma.setLog.updateMany({
        where: { id: partnerSet.coopSetId, sessionId: id, session: { userId: session.user.id } },
        data,
      }),
    ],
    { timeout: 15000 }
  )
  return NextResponse.json(updated)
}
