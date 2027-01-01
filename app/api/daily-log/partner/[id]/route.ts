export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { acceptedPartnerId, notFound } from '@/lib/ownership'

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  // The partner id comes from the partnership row, never from the request: a `partnerId` body
  // field would be an IDOR. No accepted partnership means no partner day to write.
  const partnerId = await acceptedPartnerId(session.user.id)
  if (!partnerId) return notFound()
  // One row, scoped to the partner's day. The filter names no group id, so a co-op twin in the
  // caller's own log stays: this route removes the partner's copy only.
  const { count } = await prisma.foodEntry.deleteMany({
    where: { id, dailyLog: { userId: partnerId } },
  })
  if (count === 0) return notFound()
  return NextResponse.json({ success: true })
}
