export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { deletePartnership, getPartnership, isMissingRecord, notFound } from '@/lib/ownership'
import { readRequiredString } from '@/lib/partner'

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
  if (row.status === 'declined') {
    return NextResponse.json({ error: 'Nothing to remove' }, { status: 409 })
  }
  // A pending row belongs to the sender: the recipient's control is Decline, which keeps the row.
  if (row.status === 'pending' && row.invitedById !== session.user.id) {
    return NextResponse.json({ error: 'Use Decline to answer this invite' }, { status: 403 })
  }
  try {
    const removed = await deletePartnership(session.user.id, partnerId, row.status)
    // The row changed between the read and the write, so nothing was deleted and no accepted row
    // was lost.
    if (removed === 0) {
      return NextResponse.json({ error: 'Nothing to remove' }, { status: 409 })
    }
  } catch (error) {
    // A double tap, a second device or a retry can pass the read above and then find the row gone.
    if (isMissingRecord(error)) return notFound()
    return NextResponse.json({ error: 'Failed to remove partner' }, { status: 500 })
  }
  return NextResponse.json({ partnership: null })
}
