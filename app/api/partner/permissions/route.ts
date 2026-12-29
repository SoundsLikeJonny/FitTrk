export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { getPartnership, notFound, upsertPartnership } from '@/lib/ownership'
import { readRequiredString, toPartnerState } from '@/lib/partner'

export async function PUT(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const partnerId = readRequiredString(body, 'partnerId')
  if (!partnerId) return NextResponse.json({ error: 'partnerId required' }, { status: 400 })
  const flag = (body as Record<string, unknown> | null)?.partnerCanWriteMyLibrary
  if (typeof flag !== 'boolean') {
    return NextResponse.json({ error: 'partnerCanWriteMyLibrary required' }, { status: 400 })
  }
  // Pair-scoped, not single-id: getPartnership returns null unless the caller is one side, so a
  // probe for a pair the caller is not in is a 404 and reveals nothing.
  const row = await getPartnership(session.user.id, partnerId)
  if (!row) return notFound()
  if (row.status !== 'accepted') {
    return NextResponse.json({ error: 'No accepted partnership' }, { status: 409 })
  }
  // The caller may only flip the flag that governs their own library. The other direction is the
  // partner's to set, so a body carrying it is rejected rather than silently ignored.
  if (body !== null && typeof body === 'object' && 'canWritePartnerLibrary' in body) {
    return NextResponse.json(
      { error: 'You can only change whether your partner may edit your library' },
      { status: 403 }
    )
  }
  // Exactly one key: the partner→caller flag is canWriteAtoB when the caller is userBId, else
  // canWriteBtoA.
  const write =
    row.userBId === session.user.id ? { canWriteAtoB: flag } : { canWriteBtoA: flag }
  const updated = await upsertPartnership(session.user.id, partnerId, write)
  // Name only, and only after a row proving the caller is one of the two participants was read.
  const partner = await prisma.user.findUnique({ where: { id: partnerId }, select: { name: true } })
  return NextResponse.json({
    partnership: toPartnerState(updated, session.user.id, partner?.name ?? null),
  })
}
