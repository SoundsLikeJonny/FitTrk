import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    workoutSession: { findFirst: vi.fn() },
    exercise: { count: vi.fn() },
    setLog: { findFirst: vi.fn(), create: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { usableBy } from '@/lib/ownership'
import { POST } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)
const countExercise = vi.mocked(prisma.exercise.count)
const findFirstSetLog = vi.mocked(prisma.setLog.findFirst)
const createSetLog = vi.mocked(prisma.setLog.create)

const CALLER = 'u1'
const PARTNER = 'u2'

function partnership(overrides: Partial<Partnership> = {}): Partnership {
  return {
    id: 'p1',
    userAId: CALLER,
    userBId: PARTNER,
    status: 'accepted',
    canWriteAtoB: false,
    canWriteBtoA: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    invitedById: null,
    ...overrides,
  }
}

function jsonRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/sessions/s1/sets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const params = { params: Promise.resolve({ id: 's1' }) }

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  findFirstSession.mockResolvedValue({ id: 's1' } as never)
  findFirstSetLog.mockResolvedValue(null)
  createSetLog.mockResolvedValue({ id: 'sl1', exerciseId: 'e2' } as never)
})

describe('POST /api/sessions/[id]/sets — auth and session ownership', () => {
  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(401)
    expect(countExercise).not.toHaveBeenCalled()
  })

  it('404s a session the caller does not own without checking the exercise', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(countExercise).not.toHaveBeenCalled()
  })
})

describe('POST /api/sessions/[id]/sets — partner exercise', () => {
  it('accepts the accepted partner exercise through the three-branch usableBy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e2' }), params)

    expect(res.status).toBe(200)
    expect(countExercise).toHaveBeenCalledWith({
      where: { id: { in: ['e2'] }, ...usableBy(CALLER, PARTNER) },
    })
    expect(createSetLog).toHaveBeenCalled()
  })

  it('404s an exercise owned by a non-partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    countExercise.mockResolvedValue(0)

    const res = await POST(jsonRequest({ exerciseId: 'e9' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Exercise not found' })
    expect(createSetLog).not.toHaveBeenCalled()
  })
})
