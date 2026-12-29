import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    exercise: { findMany: vi.fn(), create: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET, POST } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findMany = vi.mocked(prisma.exercise.findMany)
const create = vi.mocked(prisma.exercise.create)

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

function exercise(overrides: Record<string, unknown> = {}) {
  return {
    id: 'e1',
    name: 'Bench Press',
    bodyPart: 'chest',
    category: 'compound',
    weightType: 'barbell',
    restSeconds: 90,
    defaultSets: 3,
    defaultReps: 10,
    isCustom: false,
    userId: null,
    ...overrides,
  }
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

type ExerciseRow = ReturnType<typeof exercise>

/**
 * A stand-in for Postgres: keeps only the rows the route's `where` actually selects. Without it a
 * mocked `findMany` returns whatever the test hands it, so a body assertion proves nothing about
 * the filter the route built.
 */
function matchesWhere(row: ExerciseRow, where: Record<string, unknown>): boolean {
  const branches = (where.OR ?? []) as { userId?: string | null; isCustom?: boolean }[]
  return branches.some((branch) =>
    branch.userId === null
      ? row.userId === null && row.isCustom === false
      : row.userId === branch.userId
  )
}

function findManyHonouringWhere(rows: ExerciseRow[]) {
  findMany.mockImplementation((async (args: { where: Record<string, unknown> }) =>
    rows.filter((row) => matchesWhere(row, args.where))) as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  findMany.mockResolvedValue([])
})

describe('GET /api/exercises — auth', () => {
  it('returns 401 and queries nothing without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET()

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(findMany).not.toHaveBeenCalled()
  })
})

describe('GET /api/exercises — accepted partner', () => {
  it('resolves the partner once and filters with the three-branch usableBy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET()

    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    expect(findFirstPartnership).toHaveBeenCalledWith({
      where: { status: 'accepted', OR: [{ userAId: CALLER }, { userBId: CALLER }] },
      orderBy: { updatedAt: 'desc' },
    })
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [{ userId: null, isCustom: false }, { userId: CALLER }, { userId: PARTNER }],
        },
      })
    )
  })
})

describe('GET /api/exercises — owner provenance', () => {
  it('tags every row with its owner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findMany.mockResolvedValue([
      exercise({ id: 'e1', name: 'Bench Press', isCustom: false, userId: null }),
      exercise({ id: 'e2', name: 'My Curl', isCustom: true, userId: CALLER }),
      exercise({ id: 'e3', name: "Wife's Row", isCustom: true, userId: PARTNER }),
    ] as never)

    const body = await (await GET()).json()

    expect(body.map((row: { id: string; owner: string }) => [row.id, row.owner])).toEqual([
      ['e1', 'starter'],
      ['e2', 'mine'],
      ['e3', 'partner'],
    ])
    for (const row of body) expect(row).toHaveProperty('owner')
    for (const row of body) {
      expect(row).not.toHaveProperty('canWrite')
      expect(row).not.toHaveProperty('canEdit')
    }
  })
})

describe('GET /api/exercises — query scope', () => {
  it('passes exactly the three OR branches and no other userId literal', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET()

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toHaveLength(3)
    expect(where.OR.map((branch) => branch.userId)).toEqual([null, CALLER, PARTNER])

    const userIds: (string | null | undefined)[] = []
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(walk)
      if (value && typeof value === 'object') {
        for (const [key, nested] of Object.entries(value)) {
          if (key === 'userId') userIds.push(nested as string | null)
          else walk(nested)
        }
      }
    }
    walk(where)
    expect(new Set(userIds)).toEqual(new Set([null, CALLER, PARTNER]))
  })

  it('caps the list at 500 rows so a partner library cannot crowd out the caller', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET()

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 500 }))
  })

  it('breaks bodyPart and name ties on id so a truncated list is stable between requests', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET()

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ bodyPart: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      })
    )
  })
})

describe('GET /api/exercises — partnerships that grant nothing', () => {
  const starterExercise = exercise({ id: 'e1', name: 'Bench Press', isCustom: false, userId: null })
  const myExercise = exercise({ id: 'e2', name: 'My Curl', isCustom: true, userId: CALLER })
  const partnerExercise = exercise({ id: 'e3', name: "Wife's Row", isCustom: true, userId: PARTNER })

  it('keeps the two-branch filter and returns no partner row for a pending partnership', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership({ status: 'pending' }))
    findManyHonouringWhere([starterExercise, myExercise, partnerExercise])

    const body = await (await GET()).json()

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toEqual([{ userId: null, isCustom: false }, { userId: CALLER }])
    expect(where.OR.some((branch) => branch.userId === PARTNER)).toBe(false)
    expect(body.map((row: { id: string }) => row.id)).toEqual(['e1', 'e2'])
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)
  })

  it('keeps the two-branch filter and returns no partner row for a declined partnership', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership({ status: 'declined' }))
    findManyHonouringWhere([starterExercise, myExercise, partnerExercise])

    const body = await (await GET()).json()

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toEqual([{ userId: null, isCustom: false }, { userId: CALLER }])
    expect(where.OR.some((branch) => branch.userId === PARTNER)).toBe(false)
    expect(body.map((row: { id: string }) => row.id)).toEqual(['e1', 'e2'])
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)
  })

  it('keeps the two-branch filter when there is no partnership row', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    findManyHonouringWhere([starterExercise, myExercise, partnerExercise])

    const body = await (await GET()).json()

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toHaveLength(2)
    expect(where.OR.some((branch) => branch.userId === PARTNER)).toBe(false)
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)
  })
})

describe('GET /api/exercises — partnership lookup failure', () => {
  it('still serves the caller own rows when the partnership lookup rejects', async () => {
    signedIn()
    findFirstPartnership.mockRejectedValue(new Error('partnership lookup failed'))
    findMany.mockResolvedValue([
      exercise({ id: 'e2', name: 'My Curl', isCustom: true, userId: CALLER }),
    ] as never)

    const res = await GET()

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.map((row: { id: string; owner: string }) => [row.id, row.owner])).toEqual([
      ['e2', 'mine'],
    ])
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toEqual([{ userId: null, isCustom: false }, { userId: CALLER }])
  })
})

describe('POST /api/exercises', () => {
  function postRequest(body: Record<string, unknown>): NextRequest {
    return new NextRequest('http://localhost/api/exercises', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  it('returns 401 and creates nothing without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(postRequest({ name: 'Row', bodyPart: 'back', category: 'compound' }))

    expect(res.status).toBe(401)
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 400 when name, bodyPart or category is missing', async () => {
    signedIn()

    const res = await POST(postRequest({ name: 'Row' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({
      error: 'Name, bodyPart, and category are required',
    })
    expect(create).not.toHaveBeenCalled()
  })

  it('creates the row owned by the caller with the documented defaults', async () => {
    signedIn()
    create.mockResolvedValue({ id: 'e9', name: 'Row' } as never)

    const res = await POST(postRequest({ name: 'Row', bodyPart: 'back', category: 'compound' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ id: 'e9', name: 'Row' })
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: 'Row',
        bodyPart: 'back',
        category: 'compound',
        weightType: 'barbell',
        restSeconds: 90,
        defaultSets: 3,
        defaultReps: 10,
        isCustom: true,
        userId: CALLER,
      }),
    })
  })
})
