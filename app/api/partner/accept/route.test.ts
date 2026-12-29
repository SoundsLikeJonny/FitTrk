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
import { POST } from './route'

const authMock = vi.mocked(auth)
const findUnique = vi.mocked(prisma.partnership.findUnique)
const upsert = vi.mocked(prisma.partnership.upsert)
const findUniqueUser = vi.mocked(prisma.user.findUnique)

const CALLER = 'u1'
const PARTNER = 'u2'

function makeRow(overrides: Partial<Partnership> = {}): Partnership {
  return {
    id: 'p1',
    userAId: CALLER,
    userBId: PARTNER,
    status: 'pending',
    canWriteAtoB: true,
    canWriteBtoA: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    invitedById: PARTNER,
    ...overrides,
  }
}

function jsonRequest(body?: unknown): NextRequest {
  return new NextRequest('http://localhost/api/partner/accept', {
    method: 'POST',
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

describe('POST /api/partner/accept', () => {
  it('returns 401 when there is no session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('returns 400 when the body is missing', async () => {
    signedIn()

    const res = await POST(jsonRequest())

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'partnerId required' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 400 for a non-string partnerId', async () => {
    signedIn()

    const res = await POST(jsonRequest({ partnerId: 42 }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'partnerId required' })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('returns 400 for a blank partnerId', async () => {
    signedIn()

    const res = await POST(jsonRequest({ partnerId: '  ' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'partnerId required' })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('returns 404 when the caller has no row with that partner', async () => {
    signedIn()
    findUnique.mockResolvedValue(null)

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 404 when partnerId is the caller own id', async () => {
    signedIn()

    const res = await POST(jsonRequest({ partnerId: CALLER }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 when the row is already accepted', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'No pending invite' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 when the row was declined', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'declined' }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'No pending invite' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 403 when the caller sent the invite', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ invitedById: CALLER }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toEqual({ error: "You can't accept your own invite" })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('accepts an incoming invite', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ invitedById: PARTNER }))
    upsert.mockResolvedValue(makeRow({ status: 'accepted', invitedById: PARTNER }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
      create: { userAId: CALLER, userBId: PARTNER, status: 'accepted' },
      update: { status: 'accepted' },
    })
    const body = await res.json()
    expect(body.partnership.status).toBe('accepted')
    expect(body.partnership.direction).toBe('incoming')
  })

  it('accepts a legacy row with no recorded inviter', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ invitedById: null }))
    upsert.mockResolvedValue(makeRow({ status: 'accepted', invitedById: null }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
      create: { userAId: CALLER, userBId: PARTNER, status: 'accepted' },
      update: { status: 'accepted' },
    })
    const body = await res.json()
    expect(body.partnership.status).toBe('accepted')
    expect(body.partnership.direction).toBe('incoming')
  })

  it('exposes only read and upsert methods on the partnership mock', () => {
    expect(Object.keys(prisma.partnership).sort()).toEqual(['findFirst', 'findUnique', 'upsert'])
  })
})
