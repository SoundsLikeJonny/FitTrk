import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    foodEntry: {
      groupBy: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    food: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { usableBy } from '@/lib/ownership'
import { GET } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const groupEntries = vi.mocked(prisma.foodEntry.groupBy)
const findEntries = vi.mocked(prisma.foodEntry.findMany)
const findFoods = vi.mocked(prisma.food.findMany)
const createEntry = vi.mocked(prisma.foodEntry.create)
const updateEntry = vi.mocked(prisma.foodEntry.update)
const deleteEntry = vi.mocked(prisma.foodEntry.delete)
const transaction = vi.mocked(prisma.$transaction)

const routeSource = readFileSync(
  path.resolve(process.cwd(), 'app/api/foods/suggested/route.ts'),
  'utf8'
)

const CALLER = 'u1'
const PARTNER = 'u2'

function getRequest(query = ''): NextRequest {
  return new NextRequest(`http://localhost/api/foods/suggested${query}`, { method: 'GET' })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

function food(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name,
    amountG: 100,
    cal: 380,
    fatG: 7,
    carbG: 60,
    proteinG: 13,
    typicalG: 40,
    isCustom: false,
    userId: null,
    presets: null,
    ...overrides,
  }
}

function acceptedPartnership(): Partnership { return {
    id: 'p1',
    userAId: CALLER,
    userBId: PARTNER,
    status: 'accepted',
    canWriteAtoB: false,
    canWriteBtoA: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    invitedById: null,
  }
}

function declinedPartnership(): Partnership { return {
    ...acceptedPartnership(),
    status: 'declined',
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  groupEntries.mockResolvedValue([] as never)
  findEntries.mockResolvedValue([] as never)
  findFoods.mockResolvedValue([] as never)
})

describe('GET /api/foods/suggested — module shape', () => {
  it('starts with the force-dynamic export before the imports', () => {
    const lines = routeSource.split('\n')
    expect(lines[0]).toBe("export const dynamic = 'force-dynamic'")
    expect(lines.findIndex((line) => line.startsWith('import '))).toBeGreaterThan(0)
  })
})

describe('GET /api/foods/suggested — auth', () => {
  it('returns 401 without a session and queries nothing', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET(getRequest())

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(groupEntries).not.toHaveBeenCalled()
    expect(findEntries).not.toHaveBeenCalled()
    expect(findFoods).not.toHaveBeenCalled()
  })
})

function rankedRows(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `r${index + 1}`,
    name: `Food ${String(index + 1).padStart(2, '0')}`,
    count: count - index,
    date: new Date('2026-01-05T00:00:00.000Z'),
  }))
}

function mockRanked(count: number) {
  const rows = rankedRows(count)
  groupEntries.mockResolvedValue(
    rows.map((row) => ({ foodId: row.id, _count: { foodId: row.count } })) as never
  )
  findEntries.mockResolvedValue(
    rows.map((row) => ({ foodId: row.id, dailyLog: { date: row.date } })) as never
  )
  findFoods.mockResolvedValue(rows.map((row) => food(row.id, row.name)) as never)
}

describe('GET /api/foods/suggested — limit default', () => {
  it.each(['', '?limit=', '?limit=abc', '?limit=NaN', '?limit=Infinity'])(
    'resolves %s to 6 rows',
    async (query) => {
      signedIn()
      mockRanked(10)

      const res = await GET(getRequest(query))
      const body = (await res.json()) as { id: string }[]

      expect(body).toHaveLength(6)
    }
  )
})

describe('GET /api/foods/suggested — limit clamp', () => {
  it.each([
    ['?limit=0', 1],
    ['?limit=99', 12],
    ['?limit=7.9', 7],
  ])('resolves %s to %i rows', async (query, rows) => {
    signedIn()
    mockRanked(20)

    const res = await GET(getRequest(query))
    const body = (await res.json()) as { id: string }[]

    expect(body).toHaveLength(rows)
  })
})

describe('GET /api/foods/suggested — ranking query', () => {
  it('groups the caller entries by foodId with the documented arguments and no take cut', async () => {
    signedIn()

    await GET(getRequest())

    expect(groupEntries).toHaveBeenCalledWith({
      by: ['foodId'],
      where: { dailyLog: { userId: CALLER } },
      _count: { foodId: true },
      orderBy: [{ _count: { foodId: 'desc' } }, { foodId: 'asc' }],
    })
  })

  it('reads the latest use date for the ranked ids with the four documented arguments', async () => {
    signedIn()
    groupEntries.mockResolvedValue([
      { foodId: 'f1', _count: { foodId: 3 } },
      { foodId: 'f2', _count: { foodId: 1 } },
    ] as never)

    await GET(getRequest())

    expect(findEntries).toHaveBeenCalledWith({
      where: { foodId: { in: ['f1', 'f2'] }, dailyLog: { userId: CALLER } },
      distinct: ['foodId'],
      orderBy: { dailyLog: { date: 'desc' } },
      select: { foodId: true, dailyLog: { select: { date: true } } },
    })
  })
})

describe('GET /api/foods/suggested — read filter', () => {
  it('reads the ranked ids through usableBy with the accepted partner id', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(acceptedPartnership() as never)
    groupEntries.mockResolvedValue([
      { foodId: 'f1', _count: { foodId: 3 } },
      { foodId: 'f2', _count: { foodId: 1 } },
    ] as never)

    await GET(getRequest())

    expect(findFoods).toHaveBeenCalledWith({
      where: { id: { in: ['f1', 'f2'] }, ...usableBy(CALLER, PARTNER) },
    })
  })

  it('resolves the accepted partner once per request', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(acceptedPartnership() as never)

    await GET(getRequest())
    expect(findFirstPartnership).toHaveBeenCalledTimes(1)

    await GET(getRequest())
    expect(findFirstPartnership).toHaveBeenCalledTimes(2)
  })
})

describe('GET /api/foods/suggested — ranking order', () => {
  it('orders equal counts by latest use date descending', async () => {
    signedIn()
    groupEntries.mockResolvedValue([
      { foodId: 'f1', _count: { foodId: 2 } },
      { foodId: 'f2', _count: { foodId: 2 } },
    ] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f1', dailyLog: { date: new Date('2026-01-01T00:00:00.000Z') } },
      { foodId: 'f2', dailyLog: { date: new Date('2026-01-05T00:00:00.000Z') } },
    ] as never)
    findFoods.mockResolvedValue([food('f1', 'Oats'), food('f2', 'Rice')] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    expect(body.map((row) => row.id)).toEqual(['f2', 'f1'])
  })

  it('orders equal counts and equal dates by name then id ascending', async () => {
    signedIn()
    const date = new Date('2026-01-05T00:00:00.000Z')
    groupEntries.mockResolvedValue([
      { foodId: 'f3', _count: { foodId: 2 } },
      { foodId: 'f2', _count: { foodId: 2 } },
      { foodId: 'f1', _count: { foodId: 2 } },
    ] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f3', dailyLog: { date } },
      { foodId: 'f2', dailyLog: { date } },
      { foodId: 'f1', dailyLog: { date } },
    ] as never)
    findFoods.mockResolvedValue([
      food('f3', 'Zebra'),
      food('f2', 'Apple'),
      food('f1', 'Apple'),
    ] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    expect(body.map((row) => row.id)).toEqual(['f1', 'f2', 'f3'])
  })

  it('orders names by code unit so the order does not depend on the runtime locale', async () => {
    signedIn()
    const date = new Date('2026-01-05T00:00:00.000Z')
    groupEntries.mockResolvedValue([
      { foodId: 'f1', _count: { foodId: 2 } },
      { foodId: 'f2', _count: { foodId: 2 } },
    ] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f1', dailyLog: { date } },
      { foodId: 'f2', dailyLog: { date } },
    ] as never)
    findFoods.mockResolvedValue([food('f1', 'apple'), food('f2', 'Banana')] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    // 'B' is 0x42 and 'a' is 0x61, so a code-unit compare puts Banana first. localeCompare under an
    // en-US collation puts apple first, and another runtime locale can reorder it again.
    expect(body.map((row) => row.id)).toEqual(['f2', 'f1'])
  })

  it('gives the same order when the pool arrives in the opposite order', async () => {
    signedIn()
    const date = new Date('2026-01-05T00:00:00.000Z')
    groupEntries.mockResolvedValue([
      { foodId: 'f2', _count: { foodId: 2 } },
      { foodId: 'f1', _count: { foodId: 2 } },
    ] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f2', dailyLog: { date } },
      { foodId: 'f1', dailyLog: { date } },
    ] as never)
    findFoods.mockResolvedValue([food('f2', 'Banana'), food('f1', 'apple')] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    expect(body.map((row) => row.id)).toEqual(['f2', 'f1'])
  })

  it('slices the ranked list to the limit', async () => {
    signedIn()
    const date = new Date('2026-01-05T00:00:00.000Z')
    groupEntries.mockResolvedValue([
      { foodId: 'f1', _count: { foodId: 3 } },
      { foodId: 'f2', _count: { foodId: 2 } },
      { foodId: 'f3', _count: { foodId: 1 } },
    ] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f1', dailyLog: { date } },
      { foodId: 'f2', dailyLog: { date } },
      { foodId: 'f3', dailyLog: { date } },
    ] as never)
    findFoods.mockResolvedValue([
      food('f1', 'Oats'),
      food('f2', 'Rice'),
      food('f3', 'Eggs'),
    ] as never)

    const res = await GET(getRequest('?limit=2'))
    const body = (await res.json()) as { id: string }[]

    expect(body.map((row) => row.id)).toEqual(['f1', 'f2'])
  })
})

describe('GET /api/foods/suggested — pool truncation', () => {
  it('keeps the newest foods when more than 24 foods tie on count', async () => {
    signedIn()
    // 30 foods with one entry each, so every count is 1. Dates run 2026-01-01 to 2026-01-30.
    const tied = Array.from({ length: 30 }, (_, index) => ({
      id: `t${index + 1}`,
      name: `Food ${String(index + 1).padStart(2, '0')}`,
      date: new Date(`2026-01-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`),
    }))
    // The mock applies the take cut that the database would apply, so a truncated pool shows up.
    groupEntries.mockImplementation((async (args: { take?: number }) => {
      const rows = tied.map((row) => ({ foodId: row.id, _count: { foodId: 1 } }))
      return args.take === undefined ? rows : rows.slice(0, args.take)
    }) as never)
    findEntries.mockResolvedValue(
      tied.map((row) => ({ foodId: row.id, dailyLog: { date: row.date } })) as never
    )
    findFoods.mockResolvedValue(tied.map((row) => food(row.id, row.name)) as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    expect(body.map((row) => row.id)).toEqual(['t30', 't29', 't28', 't27', 't26', 't25'])
  })
})

describe('GET /api/foods/suggested — starter fallback', () => {
  it('reads the starter rows with the three documented arguments when nothing is ranked', async () => {
    signedIn()
    groupEntries.mockResolvedValue([] as never)

    await GET(getRequest())

    expect(findFoods).toHaveBeenCalledWith({
      where: { userId: null, isCustom: false },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 6,
    })
  })

  it('orders the fallback rows by code unit so the order does not depend on the collation', async () => {
    signedIn()
    groupEntries.mockResolvedValue([] as never)
    // The database hands back its collation order, which puts 'apple' before 'Banana' under en-US.
    findFoods
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([food('s1', 'apple'), food('s2', 'Banana')] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    // 'B' is 0x42 and 'a' is 0x61, so a code-unit compare puts Banana first. The ranked path uses
    // the same compare, so both paths must agree on these two names.
    expect(body.map((row) => row.id)).toEqual(['s2', 's1'])
  })

  it('orders the fallback rows by id when two starter rows share a name', async () => {
    signedIn()
    groupEntries.mockResolvedValue([] as never)
    findFoods
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([food('s2', 'Apple'), food('s1', 'Apple')] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    expect(body.map((row) => row.id)).toEqual(['s1', 's2'])
  })

  it('falls back to the starter rows when every ranked food fails the read filter', async () => {
    signedIn()
    groupEntries.mockResolvedValue([{ foodId: 'f9', _count: { foodId: 4 } }] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f9', dailyLog: { date: new Date('2026-01-05T00:00:00.000Z') } },
    ] as never)
    findFoods
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([food('s1', 'Banana')] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string }[]

    expect(body.map((row) => row.id)).toEqual(['s1'])
    expect(findFoods).toHaveBeenLastCalledWith({
      where: { userId: null, isCustom: false },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 6,
    })
  })

  it('falls back to the starter rows when the partnership is declined and the only ranked food is the ex-partner row', async () => {
    signedIn()
    // A declined row must resolve to no partner, so the read filter drops the ex-partner's food.
    findFirstPartnership.mockResolvedValue(declinedPartnership() as never)
    groupEntries.mockResolvedValue([{ foodId: 'f9', _count: { foodId: 4 } }] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f9', dailyLog: { date: new Date('2026-01-05T00:00:00.000Z') } },
    ] as never)
    findFoods
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([food('s1', 'Banana')] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string; owner: string }[]

    // The read filter carried no partner id, so a regression in usableBy fails here.
    expect(findFoods).toHaveBeenNthCalledWith(1, {
      where: { id: { in: ['f9'] }, ...usableBy(CALLER, null) },
    })
    expect(body.map((row) => [row.id, row.owner])).toEqual([['s1', 'starter']])
    expect(findFoods).toHaveBeenLastCalledWith({
      where: { userId: null, isCustom: false },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 6,
    })
  })
})

describe('GET /api/foods/suggested — response shape', () => {
  it('returns an array whose rows carry the caller-relative owner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(acceptedPartnership() as never)
    const date = new Date('2026-01-05T00:00:00.000Z')
    groupEntries.mockResolvedValue([
      { foodId: 'f1', _count: { foodId: 3 } },
      { foodId: 'f2', _count: { foodId: 2 } },
      { foodId: 'f3', _count: { foodId: 1 } },
    ] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f1', dailyLog: { date } },
      { foodId: 'f2', dailyLog: { date } },
      { foodId: 'f3', dailyLog: { date } },
    ] as never)
    findFoods.mockResolvedValue([
      food('f1', 'Oats'),
      food('f2', 'Rice', { userId: CALLER, isCustom: true }),
      food('f3', 'Eggs', { userId: PARTNER, isCustom: true }),
    ] as never)

    const res = await GET(getRequest())
    const body = (await res.json()) as { id: string; owner: string }[]

    expect(Array.isArray(body)).toBe(true)
    expect(body.map((row) => [row.id, row.owner])).toEqual([
      ['f1', 'starter'],
      ['f2', 'mine'],
      ['f3', 'partner'],
    ])
  })
})

describe('GET /api/foods/suggested — read only', () => {
  it('runs no create, update, delete or transaction on any path', async () => {
    authMock.mockResolvedValue(null as never)
    await GET(getRequest())

    signedIn()
    groupEntries.mockResolvedValue([{ foodId: 'f1', _count: { foodId: 2 } }] as never)
    findEntries.mockResolvedValue([
      { foodId: 'f1', dailyLog: { date: new Date('2026-01-05T00:00:00.000Z') } },
    ] as never)
    findFoods.mockResolvedValue([food('f1', 'Oats')] as never)
    await GET(getRequest())

    groupEntries.mockResolvedValue([] as never)
    findFoods.mockResolvedValue([food('s1', 'Banana')] as never)
    await GET(getRequest())

    expect(createEntry).not.toHaveBeenCalled()
    expect(updateEntry).not.toHaveBeenCalled()
    expect(deleteEntry).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
  })
})

describe('T34 spec — groupBy pool bound', () => {
  const spec = readFileSync(path.resolve(process.cwd(), '.agents/specs/T35.md'), 'utf8')

  it('records the no-take pool bound that the route implements', () => {
    // The route keeps the whole distinct-food pool so a newest food can enter it. A `limit * 4`
    // cut in the spec would contradict the code and reintroduce the truncation defect.
    expect(spec).not.toContain('take: limit * 4')
    expect(spec).toContain('distinct-food count')
  })
})

describe('openapi.json /api/foods/suggested', () => {
  const spec = JSON.parse(
    readFileSync(new URL('../../../../openapi.json', import.meta.url), 'utf8')
  ) as {
    paths: Record<string, unknown>
    components: { schemas: Record<string, unknown> }
  }

  const path = () =>
    spec.paths['/api/foods/suggested'] as {
      get: {
        operationId: string
        parameters: { name: string; in: string; schema: Record<string, unknown> }[]
        responses: Record<string, { content?: { 'application/json': { schema: unknown } } }>
      }
    }

  it('documents the path with its operationId, a 200 Food array and a 401 Error', () => {
    expect(spec.paths).toHaveProperty('/api/foods/suggested')
    const get = path().get

    expect(get.operationId).toBe('listSuggestedFoods')
    expect(get.responses['200'].content?.['application/json'].schema).toEqual({
      type: 'array',
      items: { $ref: '#/components/schemas/Food' },
    })
    expect(get.responses['401'].content?.['application/json'].schema).toEqual({
      $ref: '#/components/schemas/Error',
    })
  })

  it('declares the limit parameter as an integer from 1 to 12 defaulting to 6', () => {
    const limit = path().get.parameters.find((param) => param.name === 'limit')

    expect(limit?.in).toBe('query')
    expect(limit?.schema).toEqual({ type: 'integer', minimum: 1, maximum: 12, default: 6 })
  })
})