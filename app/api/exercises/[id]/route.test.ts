import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn() },
    exercise: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    setLog: { count: vi.fn() },
    templateExercise: { count: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { DELETE, PUT } from './route'

const authMock = vi.mocked(auth)
const findUnique = vi.mocked(prisma.exercise.findUnique)
const update = vi.mocked(prisma.exercise.update)
const remove = vi.mocked(prisma.exercise.delete)
const countSetLogs = vi.mocked(prisma.setLog.count)
const countTemplateExercises = vi.mocked(prisma.templateExercise.count)
const findPartnership = vi.mocked(prisma.partnership.findUnique)

const CALLER = 'u1'
const PARTNER = 'u2'
const THIRD = 'u3'

const REFERENCED_MESSAGE =
  'This exercise is still used by a set log or a template exercise. Remove those first.'
const PARTNER_MESSAGE = "Your partner hasn't allowed you to edit their exercise library."

/** Builds a full Partnership row so the generated type is exercised on every case. */
function partnership(overrides: Partial<Partnership> = {}): Partnership {
  return {
    id: 'p1',
    userAId: CALLER,
    userBId: PARTNER,
    status: 'accepted',
    canWriteAtoB: true,
    canWriteBtoA: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    invitedById: null,
    ...overrides,
  }
}

/**
 * A stand-in for Postgres: `findUnique` keys on the `userAId_userBId` compound unique, so a row
 * for one pair must not answer a query about another.
 */
function partnershipFor(row: Partnership | null) {
  findPartnership.mockImplementation((async (args: {
    where: { userAId_userBId: { userAId: string; userBId: string } }
  }) => {
    if (!row) return null
    const { userAId, userBId } = args.where.userAId_userBId
    return row.userAId === userAId && row.userBId === userBId ? row : null
  }) as never)
}

function params(id: string) {
  return { params: Promise.resolve({ id }) }
}

function putRequest(body: Record<string, unknown> = { name: 'Renamed' }): NextRequest {
  return new NextRequest('http://localhost/api/exercises/e1', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function deleteRequest(): NextRequest {
  return new NextRequest('http://localhost/api/exercises/e1', { method: 'DELETE' })
}

function ownedBy(userId: string | null) {
  findUnique.mockResolvedValue({ userId } as never)
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  signedIn()
  partnershipFor(null)
  countSetLogs.mockResolvedValue(0)
  countTemplateExercises.mockResolvedValue(0)
  update.mockResolvedValue({ id: 'e1', name: 'Renamed' } as never)
  remove.mockResolvedValue({ id: 'e1' } as never)
})

describe('PUT /api/exercises/[id] — auth', () => {
  it('returns 401 and queries nothing without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await PUT(putRequest(), params('e1'))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(findPartnership).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })
})

describe('PUT /api/exercises/[id] — partner row', () => {
  it('returns 404 when there is no partnership row and writes nothing', async () => {
    ownedBy(PARTNER)

    const res = await PUT(putRequest(), params('e1'))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(update).not.toHaveBeenCalled()
  })

  it('updates the partner row when the caller-side flag is true', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ canWriteAtoB: true, canWriteBtoA: false }))

    const res = await PUT(putRequest({ name: 'Renamed' }), params('e1'))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ id: 'e1', name: 'Renamed' })
    expect(update).toHaveBeenCalledWith({
      where: { id: 'e1' },
      data: expect.objectContaining({ name: 'Renamed' }),
    })
  })

  it('403s the partner row when the caller-side flag is false', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ canWriteAtoB: false, canWriteBtoA: true }))

    const res = await PUT(putRequest(), params('e1'))

    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toEqual({ error: PARTNER_MESSAGE })
    expect(update).not.toHaveBeenCalled()
  })

  it('404s a third user row even when the partnership grants the partner', async () => {
    ownedBy(THIRD)
    partnershipFor(partnership({ canWriteAtoB: true, canWriteBtoA: true }))

    const res = await PUT(putRequest(), params('e1'))

    expect(res.status).toBe(404)
    expect(update).not.toHaveBeenCalled()
  })
})

describe('PUT /api/exercises/[id] — pending and declined partnership', () => {
  it('404s a pending partnership and writes nothing', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ status: 'pending', canWriteAtoB: true, canWriteBtoA: true }))

    const res = await PUT(putRequest(), params('e1'))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(update).not.toHaveBeenCalled()
  })

  it('404s a declined partnership and writes nothing', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ status: 'declined', canWriteAtoB: true, canWriteBtoA: true }))

    const res = await PUT(putRequest(), params('e1'))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(update).not.toHaveBeenCalled()
  })
})

describe('PUT /api/exercises/[id] — starter row', () => {
  it('updates a shared starter row and returns it', async () => {
    ownedBy(null)

    const res = await PUT(putRequest({ name: 'Renamed' }), params('e1'))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ id: 'e1', name: 'Renamed' })
    expect(update).toHaveBeenCalledWith({
      where: { id: 'e1' },
      data: expect.objectContaining({ name: 'Renamed' }),
    })
  })
})

describe('PUT /api/exercises/[id] — caller own row', () => {
  it('updates the row and returns it', async () => {
    ownedBy(CALLER)

    const res = await PUT(putRequest({ name: 'Renamed', restSeconds: 120 }), params('e1'))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ id: 'e1', name: 'Renamed' })
    expect(update).toHaveBeenCalledWith({
      where: { id: 'e1' },
      data: expect.objectContaining({ name: 'Renamed', restSeconds: 120 }),
    })
  })
})

describe('PUT /api/exercises/[id] — missing row', () => {
  it('returns 404 when the row does not exist', async () => {
    findUnique.mockResolvedValue(null as never)

    const res = await PUT(putRequest(), params('e1'))

    expect(res.status).toBe(404)
    expect(update).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/exercises/[id] — partner row', () => {
  it('returns 404 when there is no partnership row and deletes nothing', async () => {
    ownedBy(PARTNER)

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(remove).not.toHaveBeenCalled()
  })

  it('deletes the partner row when the caller-side flag is true', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ canWriteAtoB: true, canWriteBtoA: false }))

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(remove).toHaveBeenCalledWith({ where: { id: 'e1' } })
  })

  it('403s the partner row when the caller-side flag is false', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ canWriteAtoB: false, canWriteBtoA: true }))

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toEqual({ error: PARTNER_MESSAGE })
    expect(remove).not.toHaveBeenCalled()
  })

  it('404s a third user row even when the partnership grants the partner', async () => {
    ownedBy(THIRD)
    partnershipFor(partnership({ canWriteAtoB: true, canWriteBtoA: true }))

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(remove).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/exercises/[id] — pending and declined partnership', () => {
  it('404s a pending partnership and deletes nothing', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ status: 'pending', canWriteAtoB: true, canWriteBtoA: true }))

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(remove).not.toHaveBeenCalled()
  })

  it('404s a declined partnership and deletes nothing', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership({ status: 'declined', canWriteAtoB: true, canWriteBtoA: true }))

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(remove).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/exercises/[id] — starter row', () => {
  it('deletes a shared starter row', async () => {
    ownedBy(null)

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(remove).toHaveBeenCalledWith({ where: { id: 'e1' } })
  })
})

describe('DELETE /api/exercises/[id] — referenced row', () => {
  it('409s a row a set log still references and deletes nothing', async () => {
    ownedBy(CALLER)
    countSetLogs.mockResolvedValue(1)

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: REFERENCED_MESSAGE })
    expect(countSetLogs).toHaveBeenCalledWith({ where: { exerciseId: 'e1' } })
    expect(countTemplateExercises).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('409s a row a template exercise still references and deletes nothing', async () => {
    ownedBy(CALLER)
    countSetLogs.mockResolvedValue(0)
    countTemplateExercises.mockResolvedValue(1)

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: REFERENCED_MESSAGE })
    expect(countTemplateExercises).toHaveBeenCalledWith({ where: { exerciseId: 'e1' } })
    expect(remove).not.toHaveBeenCalled()
  })

  it('deletes the row when nothing references it', async () => {
    ownedBy(CALLER)

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(200)
    expect(remove).toHaveBeenCalledWith({ where: { id: 'e1' } })
  })

  it('409s when a reference lands between the count and the delete', async () => {
    ownedBy(CALLER)
    countSetLogs.mockResolvedValue(0)
    countTemplateExercises.mockResolvedValue(0)
    remove.mockRejectedValue(
      Object.assign(new Error('Foreign key constraint failed on the field: `exerciseId`'), {
        code: 'P2003',
      })
    )

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: REFERENCED_MESSAGE })
    expect(remove).toHaveBeenCalledWith({ where: { id: 'e1' } })
  })

  it('rethrows a delete failure that is not a foreign key violation', async () => {
    ownedBy(CALLER)
    countSetLogs.mockResolvedValue(0)
    countTemplateExercises.mockResolvedValue(0)
    remove.mockRejectedValue(Object.assign(new Error('connection reset'), { code: 'P1001' }))

    await expect(DELETE(deleteRequest(), params('e1'))).rejects.toThrow('connection reset')
  })
})

describe('DELETE /api/exercises/[id] — caller own row', () => {
  it('deletes the row', async () => {
    ownedBy(CALLER)

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(remove).toHaveBeenCalledWith({ where: { id: 'e1' } })
  })
})

describe('DELETE /api/exercises/[id] — auth', () => {
  it('returns 401 and deletes nothing without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await DELETE(deleteRequest(), params('e1'))

    expect(res.status).toBe(401)
    expect(findPartnership).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })
})

describe('/api/exercises/[id] — partnership query budget', () => {
  it('never looks a partnership up for the caller own row', async () => {
    ownedBy(CALLER)

    await PUT(putRequest(), params('e1'))
    await DELETE(deleteRequest(), params('e1'))

    expect(findPartnership).not.toHaveBeenCalled()
  })

  it('never looks a partnership up for a starter row', async () => {
    ownedBy(null)

    await PUT(putRequest(), params('e1'))
    await DELETE(deleteRequest(), params('e1'))

    expect(findPartnership).not.toHaveBeenCalled()
  })

  it('never looks a partnership up for a missing row', async () => {
    findUnique.mockResolvedValue(null as never)

    await PUT(putRequest(), params('e1'))
    await DELETE(deleteRequest(), params('e1'))

    expect(findPartnership).not.toHaveBeenCalled()
  })

  it('looks the partnership up exactly once per write on a partner row', async () => {
    ownedBy(PARTNER)
    partnershipFor(partnership())

    await PUT(putRequest(), params('e1'))
    expect(findPartnership).toHaveBeenCalledTimes(1)

    await DELETE(deleteRequest(), params('e1'))
    expect(findPartnership).toHaveBeenCalledTimes(2)
  })
})
