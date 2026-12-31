export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { getPartnership, notFound, upsertPartnership } from '@/lib/ownership'
import { readRequiredString, toPartnerState } from '@/lib/partner'

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const partnerId = readRequiredString(body, 'partnerId')
  if (!partnerId) return NextResponse.json({ error: 'partnerId required' }, { status: 400 })
  // Pair-scoped, not single-id: getPartnership returns null unless the caller is one side, so a
  // probe for a pair the caller is not in is a 404 and reveals nothing.
  const row = await getPartnership(session.user.id, partnerId)
  if (!row) return notFound()
  if (row.status !== 'pending') {
    return NextResponse.json({ error: 'No pending invite' }, { status: 409 })
  }
  if (row.invitedById === session.user.id) {
    return NextResponse.json({ error: "You can't decline your own invite" }, { status: 403 })
  }
  const declined = await upsertPartnership(session.user.id, partnerId, { status: 'declined' })
  // Name only, and only after a row proving the caller is one of the two participants was read.
  const partner = await prisma.user.findUnique({ where: { id: partnerId }, select: { name: true } })
  return NextResponse.json({
    partnership: toPartnerState(declined, session.user.id, partner?.name ?? null),
  })
}
