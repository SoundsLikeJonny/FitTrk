import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn(), findFirst: vi.fn(), upsert: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { PUT } from './route'

const authMock = vi.mocked(auth)
const findUnique = vi.mocked(prisma.partnership.findUnique)
const upsert = vi.mocked(prisma.partnership.upsert)

const CALLER = 'u1'
const PARTNER = 'u2'

function makeRow(overrides: Partial<Partnership> = {}): Partnership {
  return {
    id: 'p1',
    userAId: CALLER,
    userBId: PARTNER,
    status: 'accepted',
    canWriteAtoB: true,
    canWriteBtoA: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    invitedById: CALLER,
    ...overrides,
  }
}

function jsonRequest(body?: unknown): NextRequest {
  return new NextRequest('http://localhost/api/partner/permissions', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('PUT /api/partner/permissions', () => {
  it('returns 401 when there is no session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await PUT(jsonRequest({ partnerId: PARTNER, partnerCanWriteMyLibrary: true }))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('returns 400 when the body is missing', async () => {
    signedIn()

    const res = await PUT(jsonRequest())

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'partnerId required' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 400 when the flag is missing', async () => {
    signedIn()

    const res = await PUT(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'partnerCanWriteMyLibrary required' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 400 when the flag is not a boolean', async () => {
    signedIn()

    const res = await PUT(jsonRequest({ partnerId: PARTNER, partnerCanWriteMyLibrary: 'yes' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'partnerCanWriteMyLibrary required' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 404 when the caller has no row with that partner', async () => {
    signedIn()
    findUnique.mockResolvedValue(null)

    const res = await PUT(jsonRequest({ partnerId: PARTNER, partnerCanWriteMyLibrary: true }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 when the row is pending', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'pending' }))

    const res = await PUT(jsonRequest({ partnerId: PARTNER, partnerCanWriteMyLibrary: true }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'No accepted partnership' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 when the row was declined', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'declined' }))

    const res = await PUT(jsonRequest({ partnerId: PARTNER, partnerCanWriteMyLibrary: true }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'No accepted partnership' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 403 when the body carries the partner-side flag', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow())

    const res = await PUT(
      jsonRequest({ partnerId: PARTNER, partnerCanWriteMyLibrary: false, canWritePartnerLibrary: true })
    )

    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toEqual({
      error: 'You can only change whether your partner may edit your library',
    })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('writes canWriteAtoB when the caller is userBId', async () => {
    signedIn(PARTNER)
    findUnique.mockResolvedValue(makeRow())
    upsert.mockResolvedValue(makeRow({ canWriteAtoB: false }))

    const res = await PUT(jsonRequest({ partnerId: CALLER, partnerCanWriteMyLibrary: false }))

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
      create: { userAId: CALLER, userBId: PARTNER, canWriteAtoB: false },
      update: { canWriteAtoB: false },
    })
    const body = await res.json()
    expect(body.partnership.partnerCanWriteMyLibrary).toBe(false)
    expect(body.partnership.canWritePartnerLibrary).toBe(true)
  })

  it('writes canWriteBtoA when the caller is userAId', async () => {
    signedIn(CALLER)
    findUnique.mockResolvedValue(makeRow())
    upsert.mockResolvedValue(makeRow({ canWriteBtoA: false }))

    const res = await PUT(jsonRequest({ partnerId: PARTNER, partnerCanWriteMyLibrary: false }))

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
      create: { userAId: CALLER, userBId: PARTNER, canWriteBtoA: false },
      update: { canWriteBtoA: false },
    })
    const body = await res.json()
    expect(body.partnership.partnerCanWriteMyLibrary).toBe(false)
    expect(body.partnership.canWritePartnerLibrary).toBe(true)
  })

  it('exposes only read and upsert methods on the partnership mock', () => {
    expect(Object.keys(prisma.partnership).sort()).toEqual(['findFirst', 'findUnique', 'upsert'])
  })
})
