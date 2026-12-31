import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn(), deleteMany: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { POST } from './route'

const authMock = vi.mocked(auth)
const findUnique = vi.mocked(prisma.partnership.findUnique)
const removeMany = vi.mocked(prisma.partnership.deleteMany)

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
  return new NextRequest('http://localhost/api/partner/remove', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function signedIn(id: string | null = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/partner/remove', () => {
  it('returns 401 when there is no session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('returns 401 when the session carries no user id', async () => {
    signedIn(null)

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('returns 400 when the body is missing', async () => {
    signedIn()

    const res = await POST(jsonRequest())

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'partnerId required' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('returns 400 for a non-string or blank partnerId', async () => {
    signedIn()

    const nonString = await POST(jsonRequest({ partnerId: 42 }))
    expect(nonString.status).toBe(400)
    await expect(nonString.json()).resolves.toEqual({ error: 'partnerId required' })

    const blank = await POST(jsonRequest({ partnerId: '  ' }))
    expect(blank.status).toBe(400)
    await expect(blank.json()).resolves.toEqual({ error: 'partnerId required' })

    expect(findUnique).not.toHaveBeenCalled()
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('returns 404 when the caller has no row with that partner', async () => {
    signedIn()
    findUnique.mockResolvedValue(null)

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('returns 404 when partnerId is the caller', async () => {
    signedIn()

    const res = await POST(jsonRequest({ partnerId: CALLER }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('returns 403 when the caller is the recipient of a pending invite', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'pending', invitedById: PARTNER }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toEqual({ error: 'Use Decline to answer this invite' })
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('returns 409 when the row is declined', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'declined', invitedById: CALLER }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'Nothing to remove' })
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('removes an accepted partnership', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    removeMany.mockResolvedValue({ count: 1 })

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Object.keys(body)).toEqual(['partnership'])
    expect(body.partnership).toBeNull()
    expect(removeMany).toHaveBeenCalledTimes(1)
  })

  it('cancels an outgoing pending invite', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'pending', invitedById: CALLER }))
    removeMany.mockResolvedValue({ count: 1 })

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Object.keys(body)).toEqual(['partnership'])
    expect(body.partnership).toBeNull()
    expect(removeMany).toHaveBeenCalledTimes(1)
  })

  it('deletes on the canonical pair key, never on a body id alone', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    removeMany.mockResolvedValue({ count: 1 })

    await POST(jsonRequest({ partnerId: PARTNER }))

    expect(removeMany).toHaveBeenCalledWith({
      where: { userAId: CALLER, userBId: PARTNER, status: 'accepted' },
    })
    const where = removeMany.mock.calls[0]?.[0]?.where ?? {}
    expect(Object.keys(where).sort()).toEqual(['status', 'userAId', 'userBId'])
    expect(where).not.toHaveProperty('id')
  })

  it('orders the pair canonically when the caller id sorts second', async () => {
    signedIn(PARTNER)
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    removeMany.mockResolvedValue({ count: 1 })

    await POST(jsonRequest({ partnerId: CALLER }))

    expect(removeMany).toHaveBeenCalledWith({
      where: { userAId: CALLER, userBId: PARTNER, status: 'accepted' },
    })
  })

  it('filters the delete on the status it read, so a concurrent accept survives', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'pending', invitedById: CALLER }))
    removeMany.mockResolvedValue({ count: 1 })

    await POST(jsonRequest({ partnerId: PARTNER }))

    expect(removeMany).toHaveBeenCalledWith({
      where: { userAId: CALLER, userBId: PARTNER, status: 'pending' },
    })
  })

  it('reads the pair scoped to the session user before it deletes', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    removeMany.mockResolvedValue({ count: 1 })

    await POST(jsonRequest({ partnerId: PARTNER }))

    expect(findUnique).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
    })
    expect(findUnique.mock.invocationCallOrder[0]).toBeLessThan(removeMany.mock.invocationCallOrder[0])
  })

  it('writes nothing but the delete', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    removeMany.mockResolvedValue({ count: 1 })

    await POST(jsonRequest({ partnerId: PARTNER }))

    expect(Object.keys(prisma.partnership).sort()).toEqual(['deleteMany', 'findUnique'])
    expect(removeMany).toHaveBeenCalledTimes(1)
  })

  it('answers 404 when a concurrent request already deleted the row', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    // Two requests pass the read, then the second delete finds no row and Prisma raises P2025.
    removeMany.mockRejectedValue(Object.assign(new Error('Record to delete does not exist.'), { code: 'P2025' }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })

  it('answers 409 when the row changed between the read and the delete', async () => {
    signedIn()
    // The row reads as accepted, then another device accepts a fresh invite, so the
    // status-filtered delete matches nothing and no accepted row is lost.
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    removeMany.mockResolvedValue({ count: 0 })

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'Nothing to remove' })
  })

  it('answers 500 without leaking the error when the delete fails for another reason', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'accepted' }))
    removeMany.mockRejectedValue(new Error('connection reset'))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(500)
    const body = await res.json()
    expect(Object.keys(body)).toEqual(['error'])
    expect(body.error).not.toContain('connection reset')
  })

  it('answers 403 to both sides of a pending row with no recorded inviter', async () => {
    // A legacy row has invitedById null (prisma/schema.prisma:259). Neither side is the sender, so
    // the guard answers 403 and the row is cleared through Decline instead.
    signedIn()
    findUnique.mockResolvedValue(makeRow({ status: 'pending', invitedById: null }))

    const res = await POST(jsonRequest({ partnerId: PARTNER }))

    expect(res.status).toBe(403)
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('pins the openapi.json entry for the path', async () => {
    const doc = JSON.parse(readFileSync(new URL('../../../../openapi.json', import.meta.url), 'utf8'))
    const operation = doc.paths['/api/partner/remove'].post

    expect(operation.operationId).toBe('removePartner')
    expect(Object.keys(operation.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '403',
      '404',
      '409',
    ])
    const ok = operation.responses['200'].content['application/json'].schema
    expect(Object.keys(ok.properties)).toEqual(['partnership'])
    expect(ok.properties.partnership.nullable).toBe(true)
    expect(ok.required).toEqual(['partnership'])
  })
})
