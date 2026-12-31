import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    food: { findFirst: vi.fn() },
    dailyLog: { findUnique: vi.fn(), upsert: vi.fn() },
    foodEntry: { count: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { usableBy } from '@/lib/ownership'
import { calcEntryNutrition } from '@/lib/nutrition'
import { GET, POST } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstFood = vi.mocked(prisma.food.findFirst)
const findUniqueLog = vi.mocked(prisma.dailyLog.findUnique)
const upsertLog = vi.mocked(prisma.dailyLog.upsert)
const countEntries = vi.mocked(prisma.foodEntry.count)
const createEntry = vi.mocked(prisma.foodEntry.create)
const findFirstEntry = vi.mocked(prisma.foodEntry.findFirst)
const transaction = vi.mocked(prisma.$transaction)

const CALLER = 'u1'
const PARTNER = 'u2'
const DATE = '2026-01-01'
const DAY = new Date('2026-01-01T00:00:00.000Z')

const FOOD = {
  id: 'f2',
  name: 'Oats',
  amountG: 100,
  cal: 380,
  fatG: 7,
  carbG: 60,
  proteinG: 13,
  typicalG: 40,
  isCustom: false,
  userId: null,
  presets: null,
}

type EntryCreateArgs = { data: Record<string, unknown>; include?: unknown }

/** The `data` of every `foodEntry.create` call, in call order. */
function createPayloads(): Record<string, unknown>[] {
  return (createEntry.mock.calls as unknown as [EntryCreateArgs][]).map(([args]) => args.data)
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

function jsonRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/daily-log', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function getRequest(date = DATE): NextRequest {
  return new NextRequest(`http://localhost/api/daily-log?date=${date}`, { method: 'GET' })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  findUniqueLog.mockResolvedValue({ id: 'l1' } as never)
  upsertLog.mockResolvedValue({ id: 'l1' } as never)
  countEntries.mockResolvedValue(0)
  createEntry.mockResolvedValue({ id: 'fe1', coopGroupId: null } as never)
  transaction.mockImplementation(((ops: unknown[]) => Promise.all(ops)) as never)
})

describe('POST /api/daily-log — auth and validation', () => {
  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(jsonRequest({ foodId: 'f1' }))

    expect(res.status).toBe(401)
    expect(findFirstFood).not.toHaveBeenCalled()
  })

  it('returns 400 for a missing foodId without querying', async () => {
    signedIn()

    const res = await POST(jsonRequest({ date: '2026-01-01' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'foodId required' })
    expect(findFirstFood).not.toHaveBeenCalled()
  })
})

describe('POST /api/daily-log — partner food', () => {
  it('accepts the accepted partner food and looks it up through the three-branch usableBy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)

    const res = await POST(jsonRequest({ foodId: 'f2' }))

    expect(res.status).toBe(200)
    expect(findFirstFood).toHaveBeenCalledWith({
      where: { id: 'f2', ...usableBy(CALLER, PARTNER) },
      select: { id: true },
    })
    expect(createEntry).toHaveBeenCalled()
  })

  it('404s a food owned by a non-partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    findFirstFood.mockResolvedValue(null)

    const res = await POST(jsonRequest({ foodId: 'f9' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Food not found' })
    expect(createEntry).not.toHaveBeenCalled()
  })
})

describe('POST /api/daily-log — single-user path', () => {
  it('writes one entry with a null coopGroupId and no transaction when coop is absent', async () => {
    signedIn()
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2' }))

    expect(res.status).toBe(200)
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createEntry).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ coopGroupId: null }) })
    )
    expect(transaction).not.toHaveBeenCalled()
    expect(upsertLog).toHaveBeenCalledTimes(1)
    expect(upsertLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: CALLER, date: DAY } },
      create: { userId: CALLER, date: DAY },
      update: {},
    })
  })

  it('re-reads the caller day when its upsert loses the P2002 race', async () => {
    signedIn()
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)
    upsertLog.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }) as never)
    findUniqueLog.mockResolvedValue({ id: 'l9' } as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2' }))

    expect(res.status).toBe(200)
    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: CALLER, date: DAY } },
    })
    expect(createPayloads()[0].dailyLogId).toBe('l9')
  })
})

describe('POST /api/daily-log — coop truthiness', () => {
  beforeEach(() => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)
  })

  it.each([
    ['the string "true"', 'true'],
    ['the number 1', 1],
    ['null', null],
  ])('treats %s as not co-op', async (_label, coop) => {
    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop }))

    expect(res.status).toBe(200)
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createPayloads()[0].coopGroupId).toBeNull()
    expect(transaction).not.toHaveBeenCalled()
    expect(upsertLog).toHaveBeenCalledTimes(1)
  })
})

describe('POST /api/daily-log — co-op twin', () => {
  beforeEach(() => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)
  })

  it('writes both rows inside one two-element transaction array', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true }))

    expect(transaction).toHaveBeenCalledTimes(1)
    expect(transaction.mock.calls[0][0]).toHaveLength(2)
    expect(createEntry).toHaveBeenCalledTimes(2)
  })

  it('gives both rows the same food, multiplier, amount and non-null coopGroupId', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', multiplier: 2, amountG: 150, coop: true }))

    const [caller, twin] = createPayloads()
    expect(caller.foodId).toBe('f2')
    expect(twin.foodId).toBe(caller.foodId)
    expect(twin.multiplier).toBe(caller.multiplier)
    expect(twin.amountG).toBe(caller.amountG)
    expect(caller.coopGroupId).toBeTruthy()
    expect(twin.coopGroupId).toBe(caller.coopGroupId)
  })

  it('computes identical nutrition for both rows from identical inputs', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', multiplier: 2, amountG: 150, coop: true }))

    const [caller, twin] = createPayloads()
    const nutrition = (data: Record<string, unknown>) =>
      calcEntryNutrition({
        multiplier: data.multiplier as number,
        amountG: data.amountG as number | null,
        food: FOOD,
      })

    expect(nutrition(twin)).toEqual(nutrition(caller))
  })

  it('writes the caller row into the caller day and the twin into the partner day', async () => {
    upsertLog.mockReset()
    upsertLog
      .mockResolvedValueOnce({ id: 'l1' } as never)
      .mockResolvedValueOnce({ id: 'l2' } as never)

    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true }))

    const [caller, twin] = createPayloads()
    expect(caller.dailyLogId).toBe('l1')
    expect(twin.dailyLogId).toBe('l2')
    const callerUpsert = upsertLog.mock.calls[0][0] as unknown as {
      where: { userId_date: { userId: string; date: Date } }
    }
    const partnerUpsert = upsertLog.mock.calls[1][0] as unknown as {
      where: { userId_date: { userId: string; date: Date } }
    }
    expect(callerUpsert.where.userId_date.userId).toBe(CALLER)
    expect(partnerUpsert.where.userId_date.userId).toBe(PARTNER)
    expect(callerUpsert.where.userId_date.date).toEqual(partnerUpsert.where.userId_date.date)
  })

  it('mints a UUID when the body omits coopGroupId', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true }))

    const [caller, twin] = createPayloads()
    expect(caller.coopGroupId).toMatch(/^[0-9a-f-]{36}$/)
    expect(twin.coopGroupId).toBe(caller.coopGroupId)
  })

  it('honours a supplied coopGroupId', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopGroupId: 'g1' }))

    const [caller, twin] = createPayloads()
    expect(caller.coopGroupId).toBe('g1')
    expect(twin.coopGroupId).toBe('g1')
  })

  it('mints a UUID instead of honouring an empty coopGroupId', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopGroupId: '' }))

    const [caller] = createPayloads()
    expect(caller.coopGroupId).not.toBe('')
    expect(caller.coopGroupId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('mints a UUID instead of honouring a non-string coopGroupId', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopGroupId: 5 }))

    const [caller, twin] = createPayloads()
    expect(caller.coopGroupId).toMatch(/^[0-9a-f-]{36}$/)
    expect(twin.coopGroupId).toBe(caller.coopGroupId)
  })

  it('numbers each row by its own day length', async () => {
    countEntries.mockReset()
    countEntries.mockResolvedValueOnce(3).mockResolvedValueOnce(7)

    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true }))

    const [caller, twin] = createPayloads()
    expect(caller.order).toBe(3)
    expect(twin.order).toBe(7)
  })

  it('re-reads the partner day when its upsert loses the P2002 race', async () => {
    upsertLog.mockReset()
    upsertLog
      .mockResolvedValueOnce({ id: 'l1' } as never)
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }) as never)
    findUniqueLog.mockResolvedValue({ id: 'l2' } as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true }))

    expect(res.status).toBe(200)
    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: PARTNER, date: DAY } },
    })
    const [caller, twin] = createPayloads()
    expect(caller.dailyLogId).toBe('l1')
    expect(twin.dailyLogId).toBe('l2')
    expect(transaction).toHaveBeenCalledTimes(1)
  })
})

describe('POST /api/daily-log — idempotency', () => {
  beforeEach(() => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)
    upsertLog.mockReset()
    upsertLog
      .mockResolvedValueOnce({ id: 'l1' } as never)
      .mockResolvedValueOnce({ id: 'l2' } as never)
  })

  it('returns the existing entry from the pre-check without writing', async () => {
    const existing = { id: 'fe1', coopGroupId: 'g1', food: FOOD }
    findFirstEntry.mockResolvedValue(existing as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopGroupId: 'g1' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual(existing)
    expect(findFirstEntry).toHaveBeenCalledWith({
      where: { dailyLogId: 'l1', coopGroupId: 'g1' },
      include: { food: true },
    })
    expect(transaction).not.toHaveBeenCalled()
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('still returns the existing entry if a unique index rejects the group', async () => {
    const existing = { id: 'fe1', coopGroupId: 'g1', food: FOOD }
    findFirstEntry.mockResolvedValueOnce(null).mockResolvedValueOnce(existing as never)
    transaction.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }) as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopGroupId: 'g1' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual(existing)
    expect(createEntry).toHaveBeenCalledTimes(2)
  })

  it('404s when the duplicate group has no row left to re-read', async () => {
    transaction.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }) as never)
    findFirstEntry.mockResolvedValue(null)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopGroupId: 'g1' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })
})

describe('POST /api/daily-log — no accepted partner', () => {
  it('falls back to one entry with a null coopGroupId', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true }))

    expect(res.status).toBe(200)
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createEntry).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ coopGroupId: null }) })
    )
    expect(transaction).not.toHaveBeenCalled()
  })
})

describe('POST /api/daily-log — partner-only', () => {
  beforeEach(() => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)
    // Distinct day ids per owner, so a caller-day write cannot pass as a partner-day write.
    upsertLog.mockReset()
    upsertLog.mockImplementation((async (args: {
      where: { userId_date: { userId: string } }
    }) => ({
      id: args.where.userId_date.userId === PARTNER ? 'l2' : 'l1',
    })) as never)
  })

  it('writes one entry into the partner day and none into the caller day', async () => {
    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' })
    )

    expect(res.status).toBe(200)
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createPayloads()[0].dailyLogId).toBe('l2')
    expect(upsertLog).toHaveBeenCalledTimes(1)
    expect(upsertLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: PARTNER, date: DAY } },
      create: { userId: PARTNER, date: DAY },
      update: {},
    })
  })

  it('returns 409 with No accepted partner and writes nothing when coopFor is partner and no partner exists', async () => {
    findFirstPartnership.mockResolvedValue(null)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' })
    )

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'No accepted partner' })
    expect(createEntry).not.toHaveBeenCalled()
    expect(upsertLog).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
  })

  it('does not fall back to a single-user entry when coopFor is partner and no partner exists', async () => {
    findFirstPartnership.mockResolvedValue(null)

    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))

    expect(createPayloads()).toHaveLength(0)
  })

  it('runs the 409 after the food lookup and before any dailyLog upsert', async () => {
    findFirstPartnership.mockResolvedValue(null)

    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))

    expect(findFirstFood).toHaveBeenCalledTimes(1)
    expect(findFirstFood.mock.invocationCallOrder[0]).toBeLessThan(
      upsertLog.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER
    )
    expect(upsertLog).not.toHaveBeenCalled()
  })

  it('honours a supplied coopGroupId and mints a UUID when it is absent', async () => {
    await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createPayloads()[0].coopGroupId).toBe('g1')
    expect(createPayloads()[0].dailyLogId).toBe('l2')

    createEntry.mockClear()
    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createPayloads()[0].coopGroupId).toMatch(/^[0-9a-f-]{36}$/)
    expect(createPayloads()[0].dailyLogId).toBe('l2')
  })

  it('returns the existing partner entry from the pre-check without writing', async () => {
    const existing = { id: 'fe9', coopGroupId: 'g1', food: FOOD }
    findFirstEntry.mockResolvedValue(existing as never)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual(existing)
    expect(findFirstEntry).toHaveBeenCalledWith({
      where: { dailyLogId: 'l2', coopGroupId: 'g1' },
      include: { food: true },
    })
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('redacts a food owner the caller cannot read on the pre-check row', async () => {
    // The caller supplies coopGroupId, so the pre-check can name a group that already sits on the
    // partner day under a third user's food. The response must not carry that owner id.
    const existing = { id: 'fe9', coopGroupId: 'g1', food: { ...FOOD, userId: 'u3' } }
    findFirstEntry.mockResolvedValue(existing as never)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.food.userId).toBeNull()
    expect(body.food.name).toBe('Oats')
    expect(body.coopGroupId).toBe('g1')
  })

  it('redacts a food owner the caller cannot read on the P2002 re-read row', async () => {
    const existing = { id: 'fe9', coopGroupId: 'g1', food: { ...FOOD, userId: 'u3' } }
    findFirstEntry.mockResolvedValueOnce(null).mockResolvedValueOnce(existing as never)
    createEntry.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }) as never)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.food.userId).toBeNull()
    expect(body.food.name).toBe('Oats')
  })

  it('keeps the accepted partner food owner intact on the pre-check row', async () => {
    const existing = { id: 'fe9', coopGroupId: 'g1', food: { ...FOOD, userId: PARTNER } }
    findFirstEntry.mockResolvedValue(existing as never)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )

    const body = await res.json()
    expect(body.food.userId).toBe(PARTNER)
  })

  it('re-reads the partner pair after a P2002 and returns that row', async () => {
    const existing = { id: 'fe9', coopGroupId: 'g1', food: FOOD }
    findFirstEntry.mockResolvedValueOnce(null).mockResolvedValueOnce(existing as never)
    createEntry.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }) as never)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual(existing)
    expect(findFirstEntry).toHaveBeenLastCalledWith({
      where: { dailyLogId: 'l2', coopGroupId: 'g1' },
      include: { food: true },
    })
  })

  it('404s when the partner pair has no row left to re-read', async () => {
    findFirstEntry.mockResolvedValue(null)
    createEntry.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }) as never)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })

  it('numbers the partner row by the partner day length', async () => {
    countEntries.mockReset()
    countEntries.mockImplementation((async (args: {
      where: { dailyLogId: string }
    }) => (args.where.dailyLogId === 'l2' ? 4 : 1)) as never)

    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))

    expect(countEntries).toHaveBeenCalledWith({ where: { dailyLogId: 'l2' } })
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createPayloads()[0].order).toBe(4)
  })

  it('calls no transaction on the partner-only path', async () => {
    await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))

    expect(transaction).not.toHaveBeenCalled()
  })

  it('re-reads the partner day when its upsert loses the P2002 race', async () => {
    upsertLog.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }) as never)
    findUniqueLog.mockResolvedValue({ id: 'l2' } as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))

    expect(res.status).toBe(200)
    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: PARTNER, date: DAY } },
    })
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createPayloads()[0].dailyLogId).toBe('l2')
  })

  it('rethrows a partner day failure that is not a P2002', async () => {
    upsertLog.mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'P1001' }) as never)

    await expect(
      POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))
    ).rejects.toThrow('boom')
    expect(findUniqueLog).not.toHaveBeenCalled()
  })

  it('rethrows the P2002 when the partner day cannot be re-read', async () => {
    upsertLog.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }) as never)
    findUniqueLog.mockResolvedValue(null)

    await expect(
      POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' }))
    ).rejects.toThrow('dup')
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('writes the partner row even when both write flags are false', async () => {
    findFirstPartnership.mockResolvedValue(
      partnership({ canWriteAtoB: false, canWriteBtoA: false })
    )

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner' })
    )

    expect(res.status).toBe(200)
    expect(createEntry).toHaveBeenCalledTimes(1)
  })

  it('returns 200 with the partner entry, its food and its coopGroupId', async () => {
    createEntry.mockImplementation((async () => ({
      id: 'fe9',
      coopGroupId: 'g1',
      food: FOOD,
    })) as never)

    const res = await POST(
      jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor: 'partner', coopGroupId: 'g1' })
    )

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({
      id: 'fe9',
      coopGroupId: 'g1',
      food: { id: 'f2' },
    })
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createEntry).toHaveBeenCalledWith(
      expect.objectContaining({ include: { food: true } })
    )
    expect(createPayloads()[0].dailyLogId).toBe('l2')
  })
})

describe('POST /api/daily-log — coopFor fallbacks', () => {
  beforeEach(() => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)
  })

  it.each([
    ['the string "me"', 'me'],
    ['the string "BOTH"', 'BOTH'],
    ['the string "Partner"', 'Partner'],
    ['the boolean true', true],
    ['null', null],
    ['the number 1', 1],
    ['the empty string', ''],
  ])('treats coopFor %s as both', async (_label, coopFor) => {
    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopFor }))

    expect(res.status).toBe(200)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(createEntry).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['absent', undefined],
    ['false', false],
  ])('treats coopFor partner with coop %s as a plain single-user entry', async (_label, coop) => {
    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop, coopFor: 'partner' }))

    expect(res.status).toBe(200)
    expect(createEntry).toHaveBeenCalledTimes(1)
    expect(createPayloads()[0].coopGroupId).toBeNull()
    expect(createPayloads()[0].dailyLogId).toBe('l1')
    expect(transaction).not.toHaveBeenCalled()
  })
})

describe('POST /api/daily-log — response', () => {
  it('returns 200 with the caller entry, its food and its coopGroupId', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstFood.mockResolvedValue({ id: 'f2' } as never)
    createEntry.mockImplementation((async () => ({
      id: 'fe1',
      coopGroupId: 'g1',
      food: FOOD,
    })) as never)

    const res = await POST(jsonRequest({ date: DATE, foodId: 'f2', coop: true, coopGroupId: 'g1' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({
      id: 'fe1',
      coopGroupId: 'g1',
      food: { id: 'f2' },
    })
  })
})

describe('GET /api/daily-log', () => {
  it('reads an existing day with a caller-scoped findUnique and returns coopGroupId on entries', async () => {
    signedIn()
    findUniqueLog.mockResolvedValue({
      id: 'l1',
      entries: [{ id: 'fe1', coopGroupId: 'g1' }],
    } as never)

    const res = await GET(getRequest())

    expect(res.status).toBe(200)
    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: CALLER, date: DAY } },
      include: { entries: { include: { food: true }, orderBy: { order: 'asc' } } },
    })
    expect(upsertLog).not.toHaveBeenCalled()
    await expect(res.json()).resolves.toMatchObject({
      entries: [{ coopGroupId: 'g1' }],
    })
  })

  it('creates a missing day with an upsert on (userId, date) and update: {}', async () => {
    signedIn()
    const created = { id: 'l1', userId: CALLER, date: DAY, entries: [] }
    findUniqueLog.mockResolvedValue(null)
    upsertLog.mockResolvedValue(created as never)

    const res = await GET(getRequest())

    expect(res.status).toBe(200)
    expect(upsertLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: CALLER, date: DAY } },
      create: { userId: CALLER, date: DAY },
      update: {},
      include: { entries: { include: { food: true }, orderBy: { order: 'asc' } } },
    })
    await expect(res.json()).resolves.toEqual(JSON.parse(JSON.stringify(created)))
  })
})

describe('GET /api/daily-log — orphaned twin redaction', () => {
  it('redacts the owner of a food the caller may no longer read', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    findUniqueLog.mockResolvedValue({
      id: 'l1',
      entries: [{ id: 'fe1', coopGroupId: 'g1', food: { id: 'f1', name: 'Ex private', userId: PARTNER } }],
    } as never)

    const res = await GET(getRequest())

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.entries[0].food.userId).toBeNull()
    expect(body.entries[0].food.name).toBe('Ex private')
    expect(body.entries[0].coopGroupId).toBe('g1')
  })

  it('keeps the accepted partner food owner intact', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findUniqueLog.mockResolvedValue({
      id: 'l1',
      entries: [{ id: 'fe1', coopGroupId: 'g1', food: { id: 'f2', name: 'Partner oats', userId: PARTNER } }],
    } as never)

    const res = await GET(getRequest())

    const body = await res.json()
    expect(body.entries[0].food.userId).toBe(PARTNER)
  })

  it('keeps the caller own food and a shared starter food intact', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    findUniqueLog.mockResolvedValue({
      id: 'l1',
      entries: [
        { id: 'fe1', food: { id: 'f1', name: 'Mine', userId: CALLER } },
        { id: 'fe2', food: { id: 'f2', name: 'Starter', userId: null } },
      ],
    } as never)

    const res = await GET(getRequest())

    const body = await res.json()
    expect(body.entries.map((e: { food: { userId: string | null } }) => e.food.userId)).toEqual([
      CALLER,
      null,
    ])
  })

  it('redacts on the upsert branch too', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    findUniqueLog.mockResolvedValue(null)
    upsertLog.mockResolvedValue({
      id: 'l1',
      userId: CALLER,
      date: DAY,
      entries: [{ id: 'fe1', food: { id: 'f1', name: 'Ex private', userId: PARTNER } }],
    } as never)

    const res = await GET(getRequest())

    const body = await res.json()
    expect(body.entries[0].food.userId).toBeNull()
    expect(body.entries[0].food.name).toBe('Ex private')
  })

  it('scopes the partnership lookup to the caller and leaves the day queries unchanged', async () => {
    signedIn()
    findUniqueLog.mockResolvedValue({ id: 'l1', entries: [] } as never)

    await GET(getRequest())

    expect(findFirstPartnership).toHaveBeenCalledWith({
      where: { status: 'accepted', OR: [{ userAId: CALLER }, { userBId: CALLER }] },
      orderBy: { updatedAt: 'desc' },
    })
    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: CALLER, date: DAY } },
      include: { entries: { include: { food: true }, orderBy: { order: 'asc' } } },
    })
  })

  it('returns 401 without a session and queries nothing', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET(getRequest())

    expect(res.status).toBe(401)
    expect(findUniqueLog).not.toHaveBeenCalled()
    expect(findFirstPartnership).not.toHaveBeenCalled()
  })
})

describe('openapi.json /api/daily-log', () => {
  const spec = JSON.parse(
    readFileSync(new URL('../../../openapi.json', import.meta.url), 'utf8')
  ) as {
    paths: Record<string, unknown>
    components: {
      schemas: {
        FoodEntry: { properties: Record<string, unknown>; required: string[] }
      }
    }
  }

  const postBody = () =>
    (
      spec.paths['/api/daily-log'] as {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { properties: Record<string, unknown>; required: string[] } } }
          }
        }
      }
    ).post.requestBody.content['application/json'].schema

  it('parses and still documents both daily-log paths', () => {
    expect(spec.paths).toHaveProperty('/api/daily-log')
    expect(spec.paths).toHaveProperty('/api/daily-log/{id}')
  })

  it('documents coop and coopGroupId on the POST request body', () => {
    const body = postBody()

    expect(body.properties.coop).toEqual({ type: 'boolean', default: false })
    expect(body.properties.coopGroupId).toEqual({ type: 'string' })
    expect(body.required).toEqual(['foodId'])
  })

  it('documents coopFor as an enum with a both default', () => {
    const body = postBody()

    expect(body.properties.coopFor).toEqual({
      type: 'string',
      enum: ['both', 'partner'],
      default: 'both',
    })
    expect(body.required).toEqual(['foodId'])
  })

  it('documents coopGroupId as a nullable FoodEntry field', () => {
    const entry = spec.components.schemas.FoodEntry

    expect(entry.properties.coopGroupId).toEqual({ type: 'string', nullable: true })
    expect(entry.required).toEqual(['id', 'dailyLogId', 'foodId', 'multiplier', 'order', 'food'])
  })
})
