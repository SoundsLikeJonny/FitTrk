import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn(), findFirst: vi.fn() },
    exercise: { count: vi.fn() },
  },
}))

import { prisma } from '@/lib/db'
import {
  canWriteOnRow,
  canWritePartnerLibrary,
  partnerReadOnly,
  sharedReadOnly,
  writeAccessFor,
  writeGuard,
} from '@/lib/ownership'

const findUnique = vi.mocked(prisma.partnership.findUnique)

const CALLER = 'u1'
const PARTNER = 'u2'
const THIRD = 'u3'

const allowPartner = { partnerId: PARTNER, canWritePartner: true }
const denyPartner = { partnerId: PARTNER, canWritePartner: false }

/** Builds a full Partnership row so the generated type is exercised on every case. */
function makeRow(overrides: Partial<Partnership> = {}): Partnership {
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

beforeEach(() => {
  vi.clearAllMocks()
})

describe('writeGuard with a resolved access — AC1', () => {
  it('returns a NextResponse and not a Promise', () => {
    const response = writeGuard({ userId: PARTNER }, CALLER, 'food', denyPartner)

    expect(response).toBeInstanceOf(NextResponse)
    expect(response).not.toBeInstanceOf(Promise)
  })
})

describe('writeGuard with a resolved access — AC2', () => {
  it('404s a missing row whatever the access says', async () => {
    const response = writeGuard(null, CALLER, 'food', allowPartner)

    expect(response?.status).toBe(404)
    await expect(response?.json()).resolves.toEqual({ error: 'Not found' })
  })
})

describe('writeGuard with a resolved access — AC3', () => {
  it('403s a starter row even when the access allows a partner', async () => {
    const response = writeGuard({ userId: null }, CALLER, 'food', allowPartner)

    expect(response?.status).toBe(403)
    await expect(response?.json()).resolves.toEqual(await sharedReadOnly('food').json())
  })
})

describe('writeGuard with a resolved access — AC4', () => {
  it('allows the caller own row', () => {
    expect(writeGuard({ userId: CALLER }, CALLER, 'food', allowPartner)).toBeNull()
  })
})

describe('writeGuard with a resolved access — AC5', () => {
  it('allows the accepted partner row when the flag is true', () => {
    expect(writeGuard({ userId: PARTNER }, CALLER, 'food', allowPartner)).toBeNull()
  })
})

describe('writeGuard with a resolved access — AC6', () => {
  it('403s the accepted partner row when the flag is false', async () => {
    const response = writeGuard({ userId: PARTNER }, CALLER, 'food', denyPartner)

    expect(response?.status).toBe(403)
    await expect(response?.json()).resolves.toEqual({
      error: "Your partner hasn't allowed you to edit their food library.",
    })
  })
})

describe('writeGuard with a resolved access — AC7', () => {
  it('404s a third user row even when the access allows the partner', async () => {
    const response = writeGuard({ userId: THIRD }, CALLER, 'food', allowPartner)

    expect(response?.status).toBe(404)
    await expect(response?.json()).resolves.toEqual({ error: 'Not found' })
  })
})

describe('canWriteOnRow — AC9', () => {
  it('reads the A-to-B flag for a caller who is userAId', () => {
    expect(canWriteOnRow(makeRow({ canWriteAtoB: true, canWriteBtoA: false }), CALLER)).toBe(true)
  })

  it('reads the B-to-A flag for a caller who is userBId', () => {
    expect(canWriteOnRow(makeRow({ canWriteAtoB: true, canWriteBtoA: false }), PARTNER)).toBe(false)
  })

  it('flips both answers on the mirrored row', () => {
    const mirrored = makeRow({ canWriteAtoB: false, canWriteBtoA: true })

    expect(canWriteOnRow(mirrored, CALLER)).toBe(false)
    expect(canWriteOnRow(mirrored, PARTNER)).toBe(true)
  })
})

describe('canWritePartnerLibrary — AC10', () => {
  it('allows an accepted row whose caller-to-owner flag is true', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: true, canWriteBtoA: false }))
    await expect(canWritePartnerLibrary(CALLER, PARTNER)).resolves.toBe(true)
  })

  it('denies an accepted row whose caller-to-owner flag is false', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: false, canWriteBtoA: true }))
    await expect(canWritePartnerLibrary(CALLER, PARTNER)).resolves.toBe(false)
  })

  it('reads the reversed direction from the caller side', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: false, canWriteBtoA: true }))
    await expect(canWritePartnerLibrary(PARTNER, CALLER)).resolves.toBe(true)
  })

  it('denies a pending row', async () => {
    findUnique.mockResolvedValue(makeRow({ status: 'pending' }))
    await expect(canWritePartnerLibrary(CALLER, PARTNER)).resolves.toBe(false)
  })

  it('denies a declined row', async () => {
    findUnique.mockResolvedValue(makeRow({ status: 'declined' }))
    await expect(canWritePartnerLibrary(CALLER, PARTNER)).resolves.toBe(false)
  })

  it('denies when there is no row', async () => {
    findUnique.mockResolvedValue(null)
    await expect(canWritePartnerLibrary(CALLER, PARTNER)).resolves.toBe(false)
  })

  it('denies the caller their own library without querying', async () => {
    await expect(canWritePartnerLibrary(CALLER, CALLER)).resolves.toBe(false)
    expect(findUnique).not.toHaveBeenCalled()
  })
})

describe('writeAccessFor — AC11', () => {
  it('denies a null owner without querying', async () => {
    await expect(writeAccessFor(CALLER, null)).resolves.toEqual({
      partnerId: null,
      canWritePartner: false,
    })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('denies the caller own id without querying', async () => {
    await expect(writeAccessFor(CALLER, CALLER)).resolves.toEqual({
      partnerId: null,
      canWritePartner: false,
    })
    expect(findUnique).not.toHaveBeenCalled()
  })
})

describe('writeAccessFor — AC12', () => {
  it('names the partner and reads the caller-side flag when it is true', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: true, canWriteBtoA: false }))

    await expect(writeAccessFor(CALLER, PARTNER)).resolves.toEqual({
      partnerId: PARTNER,
      canWritePartner: true,
    })
  })

  it('names the partner and reads the caller-side flag when it is false', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: false, canWriteBtoA: true }))

    await expect(writeAccessFor(CALLER, PARTNER)).resolves.toEqual({
      partnerId: PARTNER,
      canWritePartner: false,
    })
  })

  it('reads the reversed direction from the caller side', async () => {
    findUnique.mockResolvedValue(makeRow({ canWriteAtoB: false, canWriteBtoA: true }))

    await expect(writeAccessFor(PARTNER, CALLER)).resolves.toEqual({
      partnerId: CALLER,
      canWritePartner: true,
    })
  })
})

describe('writeAccessFor — AC13', () => {
  const deny = { partnerId: null, canWritePartner: false }

  it('denies a pending row', async () => {
    findUnique.mockResolvedValue(makeRow({ status: 'pending' }))
    await expect(writeAccessFor(CALLER, PARTNER)).resolves.toEqual(deny)
  })

  it('denies a declined row', async () => {
    findUnique.mockResolvedValue(makeRow({ status: 'declined' }))
    await expect(writeAccessFor(CALLER, PARTNER)).resolves.toEqual(deny)
  })

  it('denies a missing row', async () => {
    findUnique.mockResolvedValue(null)
    await expect(writeAccessFor(CALLER, PARTNER)).resolves.toEqual(deny)
  })

  it('denies a rejected lookup without throwing', async () => {
    findUnique.mockRejectedValue(new Error('partnership lookup failed'))
    await expect(writeAccessFor(CALLER, PARTNER)).resolves.toEqual(deny)
  })
})

describe('partnerReadOnly — AC8', () => {
  it('is a 403 explaining the partner food library is read-only', async () => {
    const response = partnerReadOnly('food')

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({
      error: "Your partner hasn't allowed you to edit their food library.",
    })
  })

  it('is a 403 explaining the partner exercise library is read-only', async () => {
    const response = partnerReadOnly('exercise')

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({
      error: "Your partner hasn't allowed you to edit their exercise library.",
    })
  })
})
