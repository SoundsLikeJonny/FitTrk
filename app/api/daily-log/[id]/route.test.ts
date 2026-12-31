import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    foodEntry: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { DELETE, PUT } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstEntry = vi.mocked(prisma.foodEntry.findFirst)
const updateEntry = vi.mocked(prisma.foodEntry.update)
const updateManyEntries = vi.mocked(prisma.foodEntry.updateMany)
const deleteManyEntries = vi.mocked(prisma.foodEntry.deleteMany)
const transaction = vi.mocked(prisma.$transaction)

const CALLER = 'u1'
const PARTNER = 'u2'
const ENTRY = 'fe1'
const GROUP = 'g1'
const DAY = new Date('2026-01-01T00:00:00.000Z')

const params = { params: Promise.resolve({ id: ENTRY }) }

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

function putRequest(body: unknown): NextRequest {
  return new NextRequest(`http://localhost/api/daily-log/${ENTRY}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function deleteRequest(): NextRequest {
  return new NextRequest(`http://localhost/api/daily-log/${ENTRY}`, { method: 'DELETE' })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  findFirstEntry.mockResolvedValue({ id: ENTRY, coopGroupId: null } as never)
  updateEntry.mockResolvedValue({ id: ENTRY, coopGroupId: null } as never)
  updateManyEntries.mockResolvedValue({ count: 1 } as never)
  deleteManyEntries.mockResolvedValue({ count: 1 } as never)
  transaction.mockImplementation(((ops: unknown[]) => Promise.all(ops)) as never)
})

describe('PUT /api/daily-log/[id] — auth and ownership', () => {
  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await PUT(putRequest({ multiplier: 2 }), params)

    expect(res.status).toBe(401)
    expect(findFirstEntry).not.toHaveBeenCalled()
  })

  it('404s an entry outside the caller daily log', async () => {
    signedIn()
    findFirstEntry.mockResolvedValue(null)

    const res = await PUT(putRequest({ multiplier: 2 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(updateEntry).not.toHaveBeenCalled()
  })
})

describe('PUT /api/daily-log/[id] — single-user path', () => {
  it('updates one entry with no transaction when coopGroupId is null', async () => {
    signedIn()

    const res = await PUT(putRequest({ multiplier: 2, amountG: 150 }), params)

    expect(res.status).toBe(200)
    expect(updateEntry).toHaveBeenCalledTimes(1)
    expect(updateEntry).toHaveBeenCalledWith({
      where: { id: ENTRY },
      data: { multiplier: 2, amountG: 150 },
      include: { food: true },
    })
    expect(transaction).not.toHaveBeenCalled()
    expect(findFirstPartnership).not.toHaveBeenCalled()
  })
})

describe('PUT /api/daily-log/[id] — co-op twin', () => {
  beforeEach(() => {
    signedIn()
    findFirstEntry.mockResolvedValue({ id: ENTRY, coopGroupId: GROUP, dailyLog: { date: DAY } } as never)
  })

  it('mirrors the edit onto the partner row inside one transaction', async () => {
    findFirstPartnership.mockResolvedValue(partnership())

    const res = await PUT(putRequest({ multiplier: 2, amountG: 150 }), params)

    expect(res.status).toBe(200)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(transaction.mock.calls[0][0]).toHaveLength(2)
    expect(updateEntry).toHaveBeenCalledWith({
      where: { id: ENTRY },
      data: { multiplier: 2, amountG: 150 },
      include: { food: true },
    })
    expect(updateManyEntries).toHaveBeenCalledWith({
      where: { coopGroupId: GROUP, dailyLog: { userId: PARTNER, date: DAY } },
      data: { multiplier: 2, amountG: 150 },
    })
    await expect(res.json()).resolves.toMatchObject({ id: ENTRY })
  })

  it('updates only the caller row when the partnership is gone', async () => {
    findFirstPartnership.mockResolvedValue(null)

    const res = await PUT(putRequest({ multiplier: 2, amountG: 150 }), params)

    expect(res.status).toBe(200)
    expect(updateEntry).toHaveBeenCalledTimes(1)
    expect(updateManyEntries).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
  })

  it('bounds the twin update to the caller entry day', async () => {
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstEntry.mockResolvedValue({ id: ENTRY, coopGroupId: GROUP, dailyLog: { date: DAY } } as never)

    await PUT(putRequest({ multiplier: 2, amountG: 150 }), params)

    expect(findFirstEntry).toHaveBeenCalledWith({
      where: { id: ENTRY, dailyLog: { userId: CALLER } },
      select: { id: true, coopGroupId: true, dailyLog: { select: { date: true } } },
    })
    expect(updateManyEntries).toHaveBeenCalledWith({
      where: { coopGroupId: GROUP, dailyLog: { userId: PARTNER, date: DAY } },
      data: { multiplier: 2, amountG: 150 },
    })
  })

  it('takes the twin date from the caller row, not the request body', async () => {
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstEntry.mockResolvedValue({ id: ENTRY, coopGroupId: GROUP, dailyLog: { date: DAY } } as never)

    await PUT(putRequest({ multiplier: 2, date: '2026-02-02' }), params)

    const [args] = updateManyEntries.mock.calls[0] as unknown as [
      { where: { dailyLog: { date: Date } } },
    ]
    expect(args.where.dailyLog.date).toEqual(DAY)
  })
})

describe('DELETE /api/daily-log/[id] — auth and ownership', () => {
  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(401)
    expect(findFirstEntry).not.toHaveBeenCalled()
  })

  it('404s an entry outside the caller daily log', async () => {
    signedIn()
    findFirstEntry.mockResolvedValue(null)

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(deleteManyEntries).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/daily-log/[id] — single-user path', () => {
  it('deletes one entry with no transaction when coopGroupId is null', async () => {
    signedIn()

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(deleteManyEntries).toHaveBeenCalledTimes(1)
    expect(deleteManyEntries).toHaveBeenCalledWith({
      where: { id: ENTRY, dailyLog: { userId: CALLER } },
    })
    expect(transaction).not.toHaveBeenCalled()
    expect(findFirstPartnership).not.toHaveBeenCalled()
  })

  it('404s when the delete matched no row', async () => {
    signedIn()
    deleteManyEntries.mockResolvedValue({ count: 0 } as never)

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })
})

describe('DELETE /api/daily-log/[id] — co-op twin', () => {
  beforeEach(() => {
    signedIn()
    findFirstEntry.mockResolvedValue({ id: ENTRY, coopGroupId: GROUP, dailyLog: { date: DAY } } as never)
  })

  it('deletes both rows inside one transaction', async () => {
    findFirstPartnership.mockResolvedValue(partnership())

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(transaction.mock.calls[0][0]).toHaveLength(2)
    expect(deleteManyEntries).toHaveBeenCalledTimes(2)
    expect(deleteManyEntries).toHaveBeenNthCalledWith(1, {
      where: { id: ENTRY, dailyLog: { userId: CALLER } },
    })
    expect(deleteManyEntries).toHaveBeenNthCalledWith(2, {
      where: { coopGroupId: GROUP, dailyLog: { userId: PARTNER, date: DAY } },
    })
  })

  it('deletes only the caller row when the partnership is gone', async () => {
    findFirstPartnership.mockResolvedValue(null)

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(deleteManyEntries).toHaveBeenCalledTimes(1)
    expect(deleteManyEntries).toHaveBeenCalledWith({
      where: { id: ENTRY, dailyLog: { userId: CALLER } },
    })
    expect(transaction).not.toHaveBeenCalled()
  })

  it('bounds the twin delete to the caller entry day', async () => {
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstEntry.mockResolvedValue({ id: ENTRY, coopGroupId: GROUP, dailyLog: { date: DAY } } as never)

    await DELETE(deleteRequest(), params)

    expect(findFirstEntry).toHaveBeenCalledWith({
      where: { id: ENTRY, dailyLog: { userId: CALLER } },
      select: { id: true, coopGroupId: true, dailyLog: { select: { date: true } } },
    })
    expect(deleteManyEntries).toHaveBeenNthCalledWith(2, {
      where: { coopGroupId: GROUP, dailyLog: { userId: PARTNER, date: DAY } },
    })
  })
})
