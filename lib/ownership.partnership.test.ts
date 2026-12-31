import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Partnership } from '@prisma/client'

vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    exercise: { count: vi.fn() },
  },
}))

import { prisma } from '@/lib/db'
import {
  PARTNERSHIP_STATUSES,
  acceptedPartnerId,
  canWritePartnerLibrary,
  canonicalPair,
  deletePartnership,
  getPartnership,
  upsertPartnership,
} from '@/lib/ownership'

const findUnique = vi.mocked(prisma.partnership.findUnique)
const findFirst = vi.mocked(prisma.partnership.findFirst)
const upsert = vi.mocked(prisma.partnership.upsert)
const removeMany = vi.mocked(prisma.partnership.deleteMany)

/** Builds a full Partnership row so the generated type is exercised on every case. */
function makeRow(overrides: Partial<Partnership> = {}): Partnership {
  return {
    id: 'p1',
    userAId: 'a',
    userBId: 'b',
    status: 'accepted',
    canWriteAtoB: true,
    canWriteBtoA: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    invitedById: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('PARTNERSHIP_STATUSES', () => {
  it('lists the three lifecycle states in order', () => {
    expect(PARTNERSHIP_STATUSES).toEqual(['pending', 'accepted', 'declined'])
  })
})

describe('canonicalPair', () => {
  it('keeps an already ascending pair as given', () => {
    expect(canonicalPair('a', 'b')).toEqual({ userAId: 'a', userBId: 'b' })
  })

  it('reverses a descending pair', () => {
    expect(canonicalPair('b', 'a')).toEqual({ userAId: 'a', userBId: 'b' })
  })

  it('rejects a pair of the same user', () => {
    expect(() => canonicalPair('x', 'x')).toThrow('A partnership needs two different users')
  })
})

describe('getPartnership', () => {
  it('looks the pair up in canonical order and returns the row', async () => {
    const row = makeRow()
    findUnique.mockResolvedValue(row)

    await expect(getPartnership('b', 'a')).resolves.toBe(row)
    expect(findUnique).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: 'a', userBId: 'b' } },
    })
  })

  it('returns the same row for either argument order', async () => {
    const row = makeRow()
    findUnique.mockResolvedValue(row)

    await expect(getPartnership('a', 'b')).resolves.toBe(row)
    await expect(getPartnership('b', 'a')).resolves.toBe(row)
  })

  it('returns null when the pair has no row', async () => {
    findUnique.mockResolvedValue(null)
    await expect(getPartnership('a', 'b')).resolves.toBeNull()
  })

  it('returns null for the caller own id without querying', async () => {
    await expect(getPartnership('a', 'a')).resolves.toBeNull()
    expect(findUnique).not.toHaveBeenCalled()
  })
})

describe('acceptedPartnerId', () => {
  it('returns the other side when the caller is userAId', async () => {
    findFirst.mockResolvedValue(makeRow({ userAId: 'a', userBId: 'b' }))
    await expect(acceptedPartnerId('a')).resolves.toBe('b')
  })

  it('returns the other side when the caller is userBId', async () => {
    findFirst.mockResolvedValue(makeRow({ userAId: 'b', userBId: 'a' }))
    await expect(acceptedPartnerId('a')).resolves.toBe('b')
  })

  it('returns null for a pending row', async () => {
    findFirst.mockResolvedValue(makeRow({ status: 'pending' }))
    await expect(acceptedPartnerId('a')).resolves.toBeNull()
  })

  it('returns null for a declined row', async () => {
    findFirst.mockResolvedValue(makeRow({ status: 'declined' }))
    await expect(acceptedPartnerId('a')).resolves.toBeNull()
  })

  it('returns null when the caller has no row at all', async () => {
    findFirst.mockResolvedValue(null)
    await expect(acceptedPartnerId('a')).resolves.toBeNull()
  })

  it('returns the partner of the most recently updated accepted row', async () => {
    // Two accepted rows exist; the query asks the database for the newest one.
    const newer = makeRow({ id: 'p2', userAId: 'a', userBId: 'b', updatedAt: new Date('2026-02-01') })
    findFirst.mockResolvedValue(newer)

    await expect(acceptedPartnerId('a')).resolves.toBe('b')
    expect(findFirst).toHaveBeenCalledWith({
      where: { status: 'accepted', OR: [{ userAId: 'a' }, { userBId: 'a' }] },
      orderBy: { updatedAt: 'desc' },
    })
  })

  it('returns whichever side the returned row names as the partner', async () => {
    findFirst.mockResolvedValue(
      makeRow({ id: 'p1', userAId: 'a', userBId: 'c', updatedAt: new Date('2026-01-01') })
    )
    await expect(acceptedPartnerId('a')).resolves.toBe('c')
  })
})

describe('upsertPartnership', () => {
  it('upserts on the canonical compound key and returns the row', async () => {
    const row = makeRow()
    upsert.mockResolvedValue(row)

    await expect(upsertPartnership('b', 'a', { status: 'accepted' })).resolves.toBe(row)
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: 'a', userBId: 'b' } },
      create: { userAId: 'a', userBId: 'b', status: 'accepted' },
      update: { status: 'accepted' },
    })
  })

  it('writes the same row whichever order the ids arrive in', async () => {
    upsert.mockResolvedValue(makeRow())
    const flags = { canWriteAtoB: false, canWriteBtoA: true }

    await upsertPartnership('a', 'b', flags)
    await upsertPartnership('b', 'a', flags)

    expect(upsert.mock.calls[1][0]).toEqual(upsert.mock.calls[0][0])
    expect(upsert.mock.calls[1][0]).toEqual({
      where: { userAId_userBId: { userAId: 'a', userBId: 'b' } },
      create: { userAId: 'a', userBId: 'b', ...flags },
      update: flags,
    })
  })

  it('forwards invitedById to both create and update', async () => {
    upsert.mockResolvedValue(makeRow({ status: 'pending', invitedById: 'a' }))

    await upsertPartnership('b', 'a', { status: 'pending', invitedById: 'a' })
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: 'a', userBId: 'b' } },
      create: { userAId: 'a', userBId: 'b', status: 'pending', invitedById: 'a' },
      update: { status: 'pending', invitedById: 'a' },
    })
  })

  it('accepts a null invitedById so a legacy row can be cleared', async () => {
    upsert.mockResolvedValue(makeRow({ invitedById: null }))

    await upsertPartnership('a', 'b', { invitedById: null })
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: 'a', userBId: 'b' } },
      create: { userAId: 'a', userBId: 'b', invitedById: null },
      update: { invitedById: null },
    })
  })

  it('rejects a pair of the same user without writing', async () => {
    await expect(upsertPartnership('x', 'x', { status: 'pending' })).rejects.toThrow(
      'A partnership needs two different users'
    )
    expect(upsert).not.toHaveBeenCalled()
  })
})

describe('deletePartnership', () => {
  it('deletes on the canonical pair key and the status it read', async () => {
    removeMany.mockResolvedValue({ count: 1 })

    await deletePartnership('b', 'a', 'accepted')

    expect(removeMany).toHaveBeenCalledWith({
      where: { userAId: 'a', userBId: 'b', status: 'accepted' },
    })
  })

  it('resolves to the number of rows removed', async () => {
    removeMany.mockResolvedValue({ count: 1 })

    await expect(deletePartnership('a', 'b', 'accepted')).resolves.toBe(1)
  })

  it('resolves to 0 when the row changed status after the read', async () => {
    removeMany.mockResolvedValue({ count: 0 })

    await expect(deletePartnership('a', 'b', 'pending')).resolves.toBe(0)
  })

  it('rejects a pair of the same user without deleting', async () => {
    await expect(deletePartnership('a', 'a', 'accepted')).rejects.toThrow(
      'A partnership needs two different users'
    )
    expect(removeMany).not.toHaveBeenCalled()
  })
})

describe('canWritePartnerLibrary', () => {
  it('allows the A-to-B direction when the flag is set', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: true, canWriteBtoA: false }))
    await expect(canWritePartnerLibrary('a', 'b')).resolves.toBe(true)
  })

  it('reads the flag from the caller side, not always A-to-B', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: false, canWriteBtoA: true }))
    await expect(canWritePartnerLibrary('b', 'a')).resolves.toBe(true)
  })

  it('denies when the caller-to-owner flag is false', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: false, canWriteBtoA: true }))
    await expect(canWritePartnerLibrary('a', 'b')).resolves.toBe(false)
  })

  it('denies a pending row', async () => {
    findUnique.mockResolvedValue(makeRow({ status: 'pending' }))
    await expect(canWritePartnerLibrary('a', 'b')).resolves.toBe(false)
  })

  it('denies a declined row', async () => {
    findUnique.mockResolvedValue(makeRow({ status: 'declined' }))
    await expect(canWritePartnerLibrary('a', 'b')).resolves.toBe(false)
  })

  it('denies when there is no row', async () => {
    findUnique.mockResolvedValue(null)
    await expect(canWritePartnerLibrary('a', 'b')).resolves.toBe(false)
  })

  it('denies the caller their own library without querying', async () => {
    await expect(canWritePartnerLibrary('a', 'a')).resolves.toBe(false)
    expect(findUnique).not.toHaveBeenCalled()
  })
})
