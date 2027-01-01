import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    foodEntry: {
      deleteMany: vi.fn(),
      delete: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    dailyLog: { upsert: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { DELETE } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const deleteManyEntry = vi.mocked(prisma.foodEntry.deleteMany)
const deleteEntry = vi.mocked(prisma.foodEntry.delete)
const createEntry = vi.mocked(prisma.foodEntry.create)
const updateEntry = vi.mocked(prisma.foodEntry.update)
const updateManyEntry = vi.mocked(prisma.foodEntry.updateMany)
const upsertEntry = vi.mocked(prisma.foodEntry.upsert)
const findFirstEntry = vi.mocked(prisma.foodEntry.findFirst)
const findUniqueEntry = vi.mocked(prisma.foodEntry.findUnique)
const findManyEntry = vi.mocked(prisma.foodEntry.findMany)
const upsertLog = vi.mocked(prisma.dailyLog.upsert)
const createLog = vi.mocked(prisma.dailyLog.create)
const updateLog = vi.mocked(prisma.dailyLog.update)
const deleteLog = vi.mocked(prisma.dailyLog.delete)
const transaction = vi.mocked(prisma.$transaction)

const CALLER = 'u1'
const PARTNER = 'u2'
const ENTRY = 'fe1'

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

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

function callDelete(id: string = ENTRY) {
  return DELETE(new NextRequest(`http://localhost/api/daily-log/partner/${id}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  deleteManyEntry.mockResolvedValue({ count: 0 })
})

describe('DELETE /api/daily-log/partner/[id] — auth', () => {
  it('returns 401 without a session and queries nothing', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await callDelete()

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(deleteManyEntry).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/daily-log/partner/[id] — no accepted partnership', () => {
  it('returns 404 without an accepted partnership', async () => {
    signedIn()

    const res = await callDelete()

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(deleteManyEntry).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/daily-log/partner/[id] — the delete', () => {
  beforeEach(() => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
  })

  it('returns 404 when the delete removes no row', async () => {
    deleteManyEntry.mockResolvedValue({ count: 0 })

    const res = await callDelete()

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })

  it('returns 200 with success true when the delete removes one row', async () => {
    deleteManyEntry.mockResolvedValue({ count: 1 })

    const res = await callDelete()

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
  })

  it('deletes on the entry id and the partner day only', async () => {
    deleteManyEntry.mockResolvedValue({ count: 1 })

    await callDelete()

    expect(deleteManyEntry).toHaveBeenCalledTimes(1)
    expect(deleteManyEntry).toHaveBeenCalledWith({
      where: { id: ENTRY, dailyLog: { userId: PARTNER } },
    })
  })

  it("returns 404 for the caller's own entry id", async () => {
    // The filter names the partner, so a caller-owned id matches no row and the delete answers 0.
    deleteManyEntry.mockResolvedValue({ count: 0 })

    const res = await callDelete('own1')

    expect(res.status).toBe(404)
    expect(deleteManyEntry).toHaveBeenCalledWith({
      where: { id: 'own1', dailyLog: { userId: PARTNER } },
    })
  })

  it('leaves a co-op twin untouched', async () => {
    deleteManyEntry.mockResolvedValue({ count: 1 })

    await callDelete()

    const arg = deleteManyEntry.mock.calls[0][0] as { where: Record<string, unknown> }
    expect(Object.keys(arg.where).sort()).toEqual(['dailyLog', 'id'])
    expect(arg.where).not.toHaveProperty('coopGroupId')
    expect(deleteManyEntry).toHaveBeenCalledTimes(1)
    expect(transaction).not.toHaveBeenCalled()
    expect(deleteEntry).not.toHaveBeenCalled()
    expect(updateEntry).not.toHaveBeenCalled()
    expect(updateManyEntry).not.toHaveBeenCalled()
  })

  it('writes no other row', async () => {
    deleteManyEntry.mockResolvedValue({ count: 1 })

    await callDelete()

    for (const write of [
      createEntry,
      updateEntry,
      upsertEntry,
      deleteEntry,
      upsertLog,
      createLog,
      updateLog,
      deleteLog,
    ]) {
      expect(write).not.toHaveBeenCalled()
    }
  })

  it('runs no foodEntry read', async () => {
    deleteManyEntry.mockResolvedValue({ count: 1 })

    await callDelete()

    expect(findFirstEntry).not.toHaveBeenCalled()
    expect(findUniqueEntry).not.toHaveBeenCalled()
    expect(findManyEntry).not.toHaveBeenCalled()
  })

  it('reads the partner id from acceptedPartnerId', async () => {
    deleteManyEntry.mockResolvedValue({ count: 1 })

    await callDelete()

    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    expect(findFirstPartnership).toHaveBeenCalledWith({
      where: { status: 'accepted', OR: [{ userAId: CALLER }, { userBId: CALLER }] },
      orderBy: { updatedAt: 'desc' },
    })
  })
})

describe('DELETE /api/daily-log/partner/[id] — source', () => {
  it('puts dynamic on line 1', () => {
    const source = readFileSync(new URL('./route.ts', import.meta.url), 'utf8')

    expect(source.split('\n')[0]).toBe("export const dynamic = 'force-dynamic'")
  })
})

describe('DELETE /api/daily-log/partner/[id] — the contract', () => {
  it('carries the openapi entry', () => {
    const doc = JSON.parse(readFileSync('openapi.json', 'utf8'))
    const operation = doc.paths['/api/daily-log/partner/{id}']?.delete

    expect(operation).toBeTruthy()
    expect(operation.operationId).toBe('deletePartnerDailyLogEntry')
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '401', '404'])
    expect(operation.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ])
    expect(operation.security).toEqual([{ bearerAuth: [] }])
  })
})
