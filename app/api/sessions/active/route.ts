export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const activeSession = await prisma.workoutSession.findFirst({
    where: { userId: session.user.id, finishedAt: null },
    include: {
      setLogs: {
        include: { exercise: true },
        orderBy: [{ order: 'asc' }, { setNumber: 'asc' }],
      },
      template: true,
    },
    orderBy: { startedAt: 'desc' },
  })
  return NextResponse.json(activeSession ?? null)
}
