import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    foodEntry: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    food: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findManyEntry = vi.mocked(prisma.foodEntry.findMany)
const findManyFood = vi.mocked(prisma.food.findMany)

const CALLER = 'u1'
const PARTNER = 'u2'
const NOW = '2026-12-30T12:00:00.000Z'

const routeSource = readFileSync(
  path.resolve(process.cwd(), 'app/api/foods/suggested/route.ts'),
  'utf8'
)

type FoodRow = {
  id: string
  name: string
  amountG: number
  cal: number
  fatG: number
  carbG: number
  proteinG: number
  typicalG: number
  isCustom: boolean
  userId: string | null
  presets: string | null
}

type EntryRow = {
  id: string
  foodId: string
  food: { name: string }
  dailyLog: { userId: string; date: Date }
}

function food(overrides: Partial<FoodRow> = {}): FoodRow {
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

function entry(foodId: string, date: string, name = foodId): EntryRow {
  return {
    id: `${foodId}-${date}`,
    foodId,
    food: { name },
    dailyLog: { userId: CALLER, date: new Date(`${date}T00:00:00.000Z`) },
  }
}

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

function request(query = ''): NextRequest {
  return new NextRequest(`http://localhost/api/foods/suggested${query}`)
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

/**
 * A stand-in for Postgres on the entry read: keeps only the rows the route's `where` selects, so a
 * fixed return value cannot stand in for the caller scope and the window filter.
 */
function matchesEntryWhere(row: EntryRow, where: Record<string, unknown>): boolean {
  const scope = (where.dailyLog ?? {}) as {
    userId?: string
    date?: { gte?: Date }
  }
  if (scope.userId !== undefined && row.dailyLog.userId !== scope.userId) return false
  const gte = scope.date?.gte
  if (gte instanceof Date && row.dailyLog.date.getTime() < gte.getTime()) return false
  return true
}

function matchesFoodWhere(row: FoodRow, where: Record<string, unknown>): boolean {
  const branches = (where.OR ?? []) as { userId?: string | null; isCustom?: boolean }[]
  const branchMatches = branches.some((branch) =>
    branch.userId === null
      ? row.userId === null && row.isCustom === false
      : row.userId === branch.userId
  )
  if (!branchMatches) return false
  const ids = (where.id as { in?: string[] } | undefined)?.in
  if (ids && !ids.includes(row.id)) return false
  return true
}

function stubEntries(rows: EntryRow[]) {
  findManyEntry.mockImplementation((async (args: { where: Record<string, unknown> }) =>
    rows.filter((row) => matchesEntryWhere(row, args.where))) as never)
}

function stubFoods(rows: FoodRow[]) {
  findManyFood.mockImplementation((async (args: { where: Record<string, unknown> }) =>
    rows.filter((row) => matchesFoodWhere(row, args.where))) as never)
}

function entryArgs() {
  const call = findManyEntry.mock.calls[0]?.[0] as unknown as Record<string, unknown>
  if (!call) throw new Error('no foodEntry.findMany call')
  return call
}

function foodArgs() {
  const call = findManyFood.mock.calls[0]?.[0] as unknown as Record<string, unknown>
  if (!call) throw new Error('no food.findMany call')
  return call
}

function windowStart(): Date {
  const where = entryArgs().where as { dailyLog: { date: { gte: Date } } }
  return where.dailyLog.date.gte
}

function ids(body: { id: string }[]): string[] {
  return body.map((row) => row.id)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  findFirstPartnership.mockResolvedValue(null)
  findManyEntry.mockResolvedValue([])
  findManyFood.mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/foods/suggested — module shape', () => {
  it('puts force-dynamic on line 1 before every import', () => {
    const lines = routeSource.split('\n')

    expect(lines[0]).toBe("export const dynamic = 'force-dynamic'")
    const firstImport = lines.findIndex((line) => line.startsWith('import '))
    expect(firstImport).toBeGreaterThan(0)
  })
})

describe('GET /api/foods/suggested — auth', () => {
  it('returns 401 and queries nothing without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET(request())

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(findManyEntry).not.toHaveBeenCalled()
    expect(findManyFood).not.toHaveBeenCalled()
  })
})

describe('GET /api/foods/suggested — ranking order', () => {
  it('ranks by count then by most recent date', async () => {
    signedIn()
    stubEntries([
      entry('f1', '2026-12-20', 'Oats'),
      entry('f1', '2026-12-21', 'Oats'),
      entry('f1', '2026-12-22', 'Oats'),
      entry('f1', '2026-12-23', 'Oats'),
      entry('f1', '2026-12-24', 'Oats'),
      entry('f2', '2026-12-20', 'Rice'),
      entry('f2', '2026-12-21', 'Rice'),
      entry('f2', '2026-12-22', 'Rice'),
      entry('f3', '2026-12-26', 'Beans'),
      entry('f3', '2026-12-27', 'Beans'),
      entry('f3', '2026-12-28', 'Beans'),
    ])
    stubFoods([
      food({ id: 'f1', name: 'Oats' }),
      food({ id: 'f2', name: 'Rice' }),
      food({ id: 'f3', name: 'Beans' }),
    ])

    const res = await GET(request())

    expect(res.status).toBe(200)
    expect(ids(await res.json())).toEqual(['f1', 'f3', 'f2'])
  })

  it('breaks a full tie on name then id', async () => {
    signedIn()
    stubEntries([
      entry('f1', '2026-12-20', 'Rice'),
      entry('f2', '2026-12-20', 'Apple'),
      entry('f3', '2026-12-20', 'Oats'),
      entry('f4', '2026-12-20', 'Oats'),
    ])
    stubFoods([
      food({ id: 'f1', name: 'Rice' }),
      food({ id: 'f2', name: 'Apple' }),
      food({ id: 'f3', name: 'Oats' }),
      food({ id: 'f4', name: 'Oats' }),
    ])

    const res = await GET(request())

    expect(ids(await res.json())).toEqual(['f2', 'f3', 'f4', 'f1'])
  })
})

describe('GET /api/foods/suggested — clamps', () => {
  it.each([
    ['?limit=0', 1],
    ['?limit=999', 20],
    ['?limit=abc', 6],
    ['', 6],
  ])('clamps limit for %p to a take of %i', async (query, take) => {
    signedIn()

    await GET(request(query))

    expect(foodArgs().take).toBe(take)
  })

  it.each([
    ['?days=0', '2026-12-29T00:00:00.000Z'],
    ['?days=999', '2025-12-30T00:00:00.000Z'],
    ['?days=abc', '2026-12-16T00:00:00.000Z'],
    ['', '2026-12-16T00:00:00.000Z'],
  ])('clamps days for %p to a window start of %s', async (query, start) => {
    signedIn()

    await GET(request(query))

    expect(windowStart().toISOString()).toBe(start)
  })

  it('scopes the entry read to the caller, the window, the cap and the order', async () => {
    signedIn()

    await GET(request())

    expect(entryArgs()).toEqual({
      where: {
        dailyLog: { userId: CALLER, date: { gte: new Date('2026-12-16T00:00:00.000Z') } },
      },
      select: {
        foodId: true,
        dailyLog: { select: { date: true } },
        food: { select: { name: true } },
      },
      take: 2000,
      orderBy: [{ dailyLog: { date: 'desc' } }, { id: 'asc' }],
    })
  })

  it('scopes the food read to the usable branches and the limit', async () => {
    signedIn()

    await GET(request('?limit=3'))

    expect(foodArgs()).toEqual({
      where: {
        id: { in: [] },
        OR: [{ userId: null, isCustom: false }, { userId: CALLER }],
      },
      take: 3,
    })
  })
})

describe('GET /api/foods/suggested — empty result', () => {
  it('returns an empty array', async () => {
    signedIn()

    const res = await GET(request())

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual([])
  })
})

describe('GET /api/foods/suggested — ownership', () => {
  it('drops a food owned by a revoked partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    stubEntries([entry('f1', '2026-12-20'), entry('f1', '2026-12-21'), entry('f2', '2026-12-20')])
    stubFoods([
      food({ id: 'f1', name: 'Ex private', userId: PARTNER, isCustom: true }),
      food({ id: 'f2', name: 'Oats' }),
    ])

    const res = await GET(request())

    const body = await res.json()
    expect(ids(body)).toEqual(['f2'])
    expect(body).toHaveLength(1)
  })

  it('keeps the accepted partner food and resolves the partner once', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    stubEntries([entry('f1', '2026-12-20')])
    stubFoods([food({ id: 'f1', name: 'Partner oats', userId: PARTNER, isCustom: true })])

    const res = await GET(request())

    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    expect(ids(await res.json())).toEqual(['f1'])
  })

  it('tags every row with its owner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    stubEntries([
      entry('f1', '2026-12-20'),
      entry('f2', '2026-12-20'),
      entry('f3', '2026-12-20'),
    ])
    stubFoods([
      food({ id: 'f1', name: 'Starter oats' }),
      food({ id: 'f2', name: 'My oats', userId: CALLER, isCustom: true }),
      food({ id: 'f3', name: 'Partner oats', userId: PARTNER, isCustom: true }),
    ])

    const res = await GET(request())

    const body = (await res.json()) as { id: string; owner: string }[]
    expect(body.map((row) => row.owner)).toEqual(['starter', 'mine', 'partner'])
  })
})

describe('GET /api/foods/suggested — element shape', () => {
  it('carries count and lastLoggedAt', async () => {
    signedIn()
    stubEntries([entry('f1', '2026-12-20'), entry('f1', '2026-12-24'), entry('f1', '2026-12-22')])
    stubFoods([food({ id: 'f1', name: 'Oats' })])

    const res = await GET(request())

    const body = (await res.json()) as { count: number; lastLoggedAt: string }[]
    expect(body[0].count).toBe(3)
    expect(body[0].lastLoggedAt).toBe('2026-12-24')
    expect(body[0].lastLoggedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('keeps the Food scalar fields and the userId', async () => {
    signedIn()
    stubEntries([entry('f1', '2026-12-20')])
    stubFoods([food({ id: 'f1', name: 'Oats', userId: CALLER, isCustom: true })])

    const res = await GET(request())

    const body = (await res.json()) as Record<string, unknown>[]
    expect(body[0]).toMatchObject({
      id: 'f1',
      name: 'Oats',
      amountG: 100,
      cal: 59,
      fatG: 0.4,
      carbG: 3.6,
      proteinG: 10,
      typicalG: 170,
      isCustom: true,
      userId: CALLER,
      presets: '[0.5, 1, 2]',
      owner: 'mine',
      count: 1,
      lastLoggedAt: '2026-12-20',
    })
  })
})

describe('GET /api/foods/suggested — a rejected read', () => {
  it('answers 503 with a fixed body when the entry read rejects', async () => {
    signedIn()
    findManyEntry.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:5432'))

    const res = await GET(request())

    expect(res.status).toBe(503)
    await expect(res.json()).resolves.toEqual({ error: 'Unavailable' })
  })

  it('answers 503 with a fixed body when the food read rejects', async () => {
    signedIn()
    stubEntries([entry('f1', '2026-12-20')])
    findManyFood.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:5432'))

    const res = await GET(request())

    expect(res.status).toBe(503)
    await expect(res.json()).resolves.toEqual({ error: 'Unavailable' })
  })
})

describe('GET /api/foods/suggested — cache', () => {
  it('marks the 200 response private and no-store', async () => {
    signedIn()
    stubEntries([entry('f1', '2026-12-20')])
    stubFoods([food({ id: 'f1', name: 'Oats' })])

    const res = await GET(request())

    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })
})

describe('GET /api/foods/suggested — openapi contract', () => {
  it('carries owner on the 200 item schema', () => {
    const doc = JSON.parse(readFileSync(path.resolve(process.cwd(), 'openapi.json'), 'utf8'))
    const items =
      doc.paths['/api/foods/suggested'].get.responses['200'].content['application/json'].schema
        .items
    const extra = items.allOf[1]

    expect(extra.properties.owner).toEqual({
      type: 'string',
      enum: ['starter', 'mine', 'partner'],
      description: 'Library the food belongs to, from libraryOwner()',
    })
    expect(extra.required).toContain('owner')
  })
})

describe('GET /api/foods/suggested — no writes', () => {
  it('writes no row', async () => {
    signedIn()
    stubEntries([entry('f1', '2026-12-20')])
    stubFoods([food({ id: 'f1', name: 'Oats' })])

    await GET(request())

    expect(prisma.foodEntry.create).not.toHaveBeenCalled()
    expect(prisma.foodEntry.update).not.toHaveBeenCalled()
    expect(prisma.foodEntry.upsert).not.toHaveBeenCalled()
    expect(prisma.foodEntry.delete).not.toHaveBeenCalled()
    expect(prisma.foodEntry.deleteMany).not.toHaveBeenCalled()
    expect(prisma.food.create).not.toHaveBeenCalled()
    expect(prisma.food.update).not.toHaveBeenCalled()
    expect(prisma.food.upsert).not.toHaveBeenCalled()
    expect(prisma.food.delete).not.toHaveBeenCalled()
    expect(prisma.food.deleteMany).not.toHaveBeenCalled()
  })
})
