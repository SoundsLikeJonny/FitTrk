import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    food: { findMany: vi.fn(), create: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET, POST } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findMany = vi.mocked(prisma.food.findMany)
const create = vi.mocked(prisma.food.create)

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

function food(overrides: Record<string, unknown> = {}) {
  return {
    id: 'f1',
    name: 'Greek Yogurt',
    amountG: 100,
    cal: 59,
    fatG: 0.4,
    carbG: 3.6,
    proteinG: 10,
    typicalG: 170,
    isCustom: false,
    userId: null,
    presets: '[0.5, 1, 2]',
    ...overrides,
  }
}

function request(url = 'http://localhost/api/foods'): NextRequest {
  return new NextRequest(url)
}

type FoodRow = ReturnType<typeof food>

/**
 * A stand-in for Postgres: keeps only the rows the route's `where` actually selects. Without it a
 * mocked `findMany` returns whatever the test hands it, so a body assertion proves nothing about
 * the filter the route built.
 */
function matchesWhere(row: FoodRow, where: Record<string, unknown>): boolean {
  const branches = (where.OR ?? []) as { userId?: string | null; isCustom?: boolean }[]
  const branchMatches = branches.some((branch) =>
    branch.userId === null
      ? row.userId === null && row.isCustom === false
      : row.userId === branch.userId
  )
  if (!branchMatches) return false
  const contains = (where.name as { contains?: string } | undefined)?.contains
  if (contains && !String(row.name).toLowerCase().includes(contains.toLowerCase())) return false
  return true
}

function findManyHonouringWhere(rows: FoodRow[]) {
  findMany.mockImplementation((async (args: { where: Record<string, unknown> }) =>
    rows.filter((row) => matchesWhere(row, args.where))) as never)
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  findMany.mockResolvedValue([])
})

describe('GET /api/foods — auth', () => {
  it('returns 401 and queries nothing without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET(request())

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(findMany).not.toHaveBeenCalled()
  })
})

describe('GET /api/foods — accepted partner', () => {
  it('resolves the partner once and filters with the three-branch usableBy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET(request())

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

describe('GET /api/foods — owner provenance', () => {
  it('tags every row with its owner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findMany.mockResolvedValue([
      food({ id: 'f1', name: 'Greek Yogurt', isCustom: false, userId: null }),
      food({ id: 'f2', name: 'My Oats', isCustom: true, userId: CALLER }),
      food({ id: 'f3', name: "Wife's Pancakes", isCustom: true, userId: PARTNER }),
    ] as never)

    const body = await (await GET(request())).json()

    expect(body.map((row: { id: string; owner: string }) => [row.id, row.owner])).toEqual([
      ['f1', 'starter'],
      ['f2', 'mine'],
      ['f3', 'partner'],
    ])
    for (const row of body) expect(row).toHaveProperty('owner')
    for (const row of body) {
      expect(row).not.toHaveProperty('canWrite')
      expect(row).not.toHaveProperty('canEdit')
    }
  })
})

describe('GET /api/foods — query scope', () => {
  it('passes exactly the three OR branches and no other userId literal', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET(request())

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

    await GET(request())

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 500 }))
  })

  it('breaks name ties on id so a truncated list is stable between requests', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET(request())

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ name: 'asc' }, { id: 'asc' }] })
    )
  })
})

describe('GET /api/foods — partnerships that grant nothing', () => {
  const starterFood = food({ id: 'f1', name: 'Greek Yogurt', isCustom: false, userId: null })
  const myFood = food({ id: 'f2', name: 'My Oats', isCustom: true, userId: CALLER })
  const partnerFood = food({ id: 'f3', name: "Wife's Pancakes", isCustom: true, userId: PARTNER })

  it('keeps the two-branch filter and returns no partner row for a pending partnership', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership({ status: 'pending' }))
    findManyHonouringWhere([starterFood, myFood, partnerFood])

    const body = await (await GET(request())).json()

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toEqual([{ userId: null, isCustom: false }, { userId: CALLER }])
    expect(where.OR.some((branch) => branch.userId === PARTNER)).toBe(false)
    expect(body.map((row: { id: string }) => row.id)).toEqual(['f1', 'f2'])
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)
  })

  it('keeps the two-branch filter and returns no partner row for a declined partnership', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership({ status: 'declined' }))
    findManyHonouringWhere([starterFood, myFood, partnerFood])

    const body = await (await GET(request())).json()

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toEqual([{ userId: null, isCustom: false }, { userId: CALLER }])
    expect(where.OR.some((branch) => branch.userId === PARTNER)).toBe(false)
    expect(body.map((row: { id: string }) => row.id)).toEqual(['f1', 'f2'])
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)
  })

  it('keeps the two-branch filter when there is no partnership row', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    findManyHonouringWhere([starterFood, myFood, partnerFood])

    const body = await (await GET(request())).json()

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toHaveLength(2)
    expect(where.OR.some((branch) => branch.userId === PARTNER)).toBe(false)
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)
  })

  it('keeps the q name filter alongside the three-branch OR', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())

    await GET(request('http://localhost/api/foods?q=yog'))

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [{ userId: null, isCustom: false }, { userId: CALLER }, { userId: PARTNER }],
          name: { contains: 'yog', mode: 'insensitive' },
        },
      })
    )
  })
})

describe('GET /api/foods — partnership lookup failure', () => {
  it('still serves the caller own rows when the partnership lookup rejects', async () => {
    signedIn()
    findFirstPartnership.mockRejectedValue(new Error('partnership lookup failed'))
    findMany.mockResolvedValue([
      food({ id: 'f2', name: 'My Oats', isCustom: true, userId: CALLER }),
    ] as never)

    const res = await GET(request())

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.map((row: { id: string; owner: string }) => [row.id, row.owner])).toEqual([
      ['f2', 'mine'],
    ])
    expect(body.some((row: { owner: string }) => row.owner === 'partner')).toBe(false)

    const where = findMany.mock.calls[0][0]?.where as { OR: { userId?: string | null }[] }
    expect(where.OR).toEqual([{ userId: null, isCustom: false }, { userId: CALLER }])
  })
})

describe('POST /api/foods', () => {
  function postRequest(body: Record<string, unknown>): NextRequest {
    return new NextRequest('http://localhost/api/foods', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  it('returns 401 and creates nothing without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(postRequest({ name: 'Oats' }))

    expect(res.status).toBe(401)
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 400 when the name is missing', async () => {
    signedIn()

    const res = await POST(postRequest({ cal: 100 }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Name required' })
    expect(create).not.toHaveBeenCalled()
  })

  it('creates the row owned by the caller with the documented defaults', async () => {
    signedIn()
    create.mockResolvedValue({ id: 'f9', name: 'Oats' } as never)

    const res = await POST(postRequest({ name: 'Oats' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ id: 'f9', name: 'Oats' })
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: 'Oats',
        amountG: 100,
        cal: 0,
        typicalG: 100,
        isCustom: true,
        userId: CALLER,
        presets: '[0.5, 1, 2]',
      }),
    })
  })

  it('serialises presets when they are supplied', async () => {
    signedIn()
    create.mockResolvedValue({ id: 'f9' } as never)

    await POST(postRequest({ name: 'Oats', presets: [1, 2] }))

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ presets: '[1,2]' }),
    })
  })
})
