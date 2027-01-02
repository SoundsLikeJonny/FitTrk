export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { notFound } from '@/lib/ownership'

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  // Either side of the pair may delete. The count is 0 for a preset the caller is not part of, so
  // a foreign id and a missing id answer the same 404.
  const { count } = await prisma.coopWorkoutPreset.deleteMany({
    where: { id, OR: [{ userAId: session.user.id }, { userBId: session.user.id }] },
  })
  if (count === 0) return notFound()
  return NextResponse.json({ success: true })
}
