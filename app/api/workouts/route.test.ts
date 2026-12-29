import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    exercise: { count: vi.fn() },
    workoutTemplate: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    templateExercise: { deleteMany: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { usableBy } from '@/lib/ownership'
import { POST } from './route'
import { PUT } from './[id]/route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const countExercise = vi.mocked(prisma.exercise.count)
const createTemplate = vi.mocked(prisma.workoutTemplate.create)
const findFirstTemplate = vi.mocked(prisma.workoutTemplate.findFirst)
const updateTemplate = vi.mocked(prisma.workoutTemplate.update)
const deleteTemplateExercises = vi.mocked(prisma.templateExercise.deleteMany)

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

function jsonRequest(url: string, method: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const params = { params: Promise.resolve({ id: 't1' }) }

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  findFirstTemplate.mockResolvedValue({ id: 't1' } as never)
  createTemplate.mockResolvedValue({ id: 't1' } as never)
  updateTemplate.mockResolvedValue({ id: 't1' } as never)
  deleteTemplateExercises.mockResolvedValue({ count: 0 } as never)
})

describe('POST /api/workouts — partner exercise', () => {
  it('accepts the accepted partner exercise through the three-branch usableBy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await POST(
      jsonRequest('http://localhost/api/workouts', 'POST', {
        name: 'Push',
        exercises: [{ exerciseId: 'e2' }],
      })
    )

    expect(res.status).toBe(200)
    expect(countExercise).toHaveBeenCalledWith({
      where: { id: { in: ['e2'] }, ...usableBy(CALLER, PARTNER) },
    })
    expect(createTemplate).toHaveBeenCalled()
  })

  it('404s an exercise owned by a non-partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    countExercise.mockResolvedValue(0)

    const res = await POST(
      jsonRequest('http://localhost/api/workouts', 'POST', {
        name: 'Push',
        exercises: [{ exerciseId: 'e9' }],
      })
    )

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Exercise not found' })
    expect(createTemplate).not.toHaveBeenCalled()
  })
})

describe('PUT /api/workouts/[id] — partner exercise', () => {
  it('accepts the accepted partner exercise through the three-branch usableBy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await PUT(
      jsonRequest('http://localhost/api/workouts/t1', 'PUT', {
        name: 'Push',
        exercises: [{ exerciseId: 'e2' }],
      }),
      params
    )

    expect(res.status).toBe(200)
    expect(countExercise).toHaveBeenCalledWith({
      where: { id: { in: ['e2'] }, ...usableBy(CALLER, PARTNER) },
    })
    expect(updateTemplate).toHaveBeenCalled()
  })

  it('404s an exercise owned by a non-partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    countExercise.mockResolvedValue(0)

    const res = await PUT(
      jsonRequest('http://localhost/api/workouts/t1', 'PUT', {
        name: 'Push',
        exercises: [{ exerciseId: 'e9' }],
      }),
      params
    )

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Exercise not found' })
    expect(updateTemplate).not.toHaveBeenCalled()
  })
})
