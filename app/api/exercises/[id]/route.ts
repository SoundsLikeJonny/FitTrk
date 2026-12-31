export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { isForeignKeyViolation, writeAccessFor, writeGuard } from '@/lib/ownership'

const REFERENCED = {
  error: 'This exercise is still used by a set log or a template exercise. Remove those first.',
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const row = await prisma.exercise.findUnique({ where: { id }, select: { userId: true } })
  const access = await writeAccessFor(session.user.id, row?.userId ?? null)
  const denied = writeGuard(row, session.user.id, 'exercise', access)
  if (denied) return denied
  const body = await request.json()
  const exercise = await prisma.exercise.update({
    where: { id },
    data: {
      name: body.name ?? undefined, bodyPart: body.bodyPart ?? undefined,
      category: body.category ?? undefined, weightType: body.weightType ?? undefined,
      restSeconds: body.restSeconds ?? undefined,
      defaultSets: body.defaultSets ?? undefined,
      defaultReps: body.defaultReps ?? undefined,
    },
  })
  return NextResponse.json(exercise)
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const row = await prisma.exercise.findUnique({ where: { id }, select: { userId: true } })
  const access = await writeAccessFor(session.user.id, row?.userId ?? null)
  const denied = writeGuard(row, session.user.id, 'exercise', access)
  if (denied) return denied
  // SetLog.exercise and TemplateExercise.exercise carry no onDelete, so Prisma defaults to
  // Restrict. Count first so a referenced row returns a 409 with a message instead of failing
  // the delete.
  const setLogs = await prisma.setLog.count({ where: { exerciseId: id } })
  const templates = setLogs > 0 ? 0 : await prisma.templateExercise.count({ where: { exerciseId: id } })
  if (setLogs > 0 || templates > 0) return NextResponse.json(REFERENCED, { status: 409 })
  try {
    await prisma.exercise.delete({ where: { id } })
  } catch (error) {
    // A reference can land between the count and the delete; the foreign key still rejects it.
    if (isForeignKeyViolation(error)) return NextResponse.json(REFERENCED, { status: 409 })
    throw error
  }
  return NextResponse.json({ success: true })
}
