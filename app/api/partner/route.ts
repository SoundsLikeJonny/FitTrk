export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, getPartnership, upsertPartnership } from '@/lib/ownership'
import { toPartnerState } from '@/lib/partner'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // Caller-scoped, not keyed on a single id: the caller must be one of the two participants.
  // `status` sorts ascending as accepted < declined < pending, so an accepted partnership is
  // always preferred over a newer pending invite and can never be hidden by one.
  const row = await prisma.partnership.findFirst({
    where: { OR: [{ userAId: session.user.id }, { userBId: session.user.id }] },
    orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
  })
  if (!row) return NextResponse.json({ partnership: null, partnerActiveSessionId: null })
  const partnerId = row.userAId === session.user.id ? row.userBId : row.userAId
  // The only cross-user User read in this task: name only, and only after a row proving the
  // caller is one of the two participants has been read.
  const partner = await prisma.user.findUnique({ where: { id: partnerId }, select: { name: true } })
  // Only an accepted partnership grants a read of the partner's sessions. The predicate mirrors
  // the join path in `POST /api/sessions`, so the control cannot offer a session the join rejects
  // for its own filters. `partnerId` comes from the row above, never from the request.
  const partnerActiveSessionId =
    row.status === 'accepted'
      ? ((
          await prisma.workoutSession.findFirst({
            where: { userId: partnerId, finishedAt: null, coopSessionId: null },
            select: { id: true },
            orderBy: { startedAt: 'desc' },
          })
        )?.id ?? null)
      : null
  return NextResponse.json({
    partnership: toPartnerState(row, session.user.id, partner?.name ?? null),
    partnerActiveSessionId,
  })
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 })
  // Case-insensitive because accounts created before signup normalised the address may still
  // store it with uppercase. `mode: 'insensitive'` is Postgres-only, which is the only engine here.
  const partner = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
  })
  if (!partner) return NextResponse.json({ error: 'No account with that email' }, { status: 404 })
  if (partner.id === session.user.id) {
    return NextResponse.json({ error: "You can't invite yourself" }, { status: 400 })
  }
  // One accepted partner at a time: a second invite would create a second row, hide the accepted
  // partnership from GET and move library sharing once the new invite is accepted.
  const acceptedPartner = await acceptedPartnerId(session.user.id)
  if (acceptedPartner && acceptedPartner !== partner.id) {
    return NextResponse.json(
      { error: 'You already have a partner', partnerId: acceptedPartner },
      { status: 409 }
    )
  }
  const existing = await getPartnership(session.user.id, partner.id)
  if (existing?.status === 'accepted') {
    return NextResponse.json({ error: 'You are already partners' }, { status: 409 })
  }
  if (existing?.status === 'pending') {
    return NextResponse.json(
      {
        error: 'An invite is already pending',
        direction: existing.invitedById === session.user.id ? 'outgoing' : 'incoming',
      },
      { status: 409 }
    )
  }
  const row = await upsertPartnership(session.user.id, partner.id, {
    status: 'pending',
    invitedById: session.user.id,
  })
  return NextResponse.json({
    partnership: toPartnerState(row, session.user.id, partner.name ?? null),
  })
}
