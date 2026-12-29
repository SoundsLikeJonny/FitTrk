export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { isSex } from '@/lib/nutrition'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  let settings = await prisma.userSettings.findUnique({ where: { userId: session.user.id } })
  if (!settings) {
    settings = await prisma.userSettings.create({ data: { userId: session.user.id } })
  }
  return NextResponse.json(settings)
}

export async function PUT(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json()
  if (body.sex !== undefined && body.sex !== null && !isSex(body.sex)) {
    return NextResponse.json({ error: 'sex must be male or female' }, { status: 400 })
  }
  // Same whitelist for both paths: the client may send id/userId, which must never be written.
  const fields = {
    weightLb: body.weightLb ?? undefined, mode: body.mode ?? undefined,
    cutDeficit: body.cutDeficit ?? undefined, bulkSurplus: body.bulkSurplus ?? undefined,
    calMultiplier: body.calMultiplier ?? undefined, proteinMultiplier: body.proteinMultiplier ?? undefined,
    proteinMinMultiplier: body.proteinMinMultiplier ?? undefined,
    fatMinMultiplier: body.fatMinMultiplier ?? undefined,
    weightUnit: body.weightUnit ?? undefined, restTimerDefault: body.restTimerDefault ?? undefined,
    // Only present when the body carries an accepted value, so an absent or null sex leaves the
    // stored value untouched and a new row falls back to the column default.
    ...(isSex(body.sex) ? { sex: body.sex } : {}),
  }
  const settings = await prisma.userSettings.upsert({
    where: { userId: session.user.id },
    update: fields,
    create: { ...fields, userId: session.user.id },
  })
  return NextResponse.json(settings)
}
