import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    workoutSession: { findFirst: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    setLog: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { DELETE, GET, PUT } from './route'

const authMock = vi.mocked(auth)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)
const updateSession = vi.mocked(prisma.workoutSession.update)
const deleteManySessions = vi.mocked(prisma.workoutSession.deleteMany)
const updateManySetLogs = vi.mocked(prisma.setLog.updateMany)
const $transaction = prisma.$transaction as unknown as Mock

const CALLER = 'u1'

const params = { params: Promise.resolve({ id: 's1' }) }

function jsonRequest(method: string, body?: unknown): NextRequest {
  return new NextRequest('http://localhost/api/sessions/s1', {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  // resetAllMocks, not clearAllMocks: the latter leaves a queued mockResolvedValueOnce in place.
  vi.resetAllMocks()
  $transaction.mockImplementation(async (arg: unknown, _opts?: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: unknown) => Promise<unknown>)(prisma)
      : Promise.all(arg as Promise<unknown>[])
  )
  findFirstSession.mockResolvedValue({ id: 's1' } as never)
  updateSession.mockResolvedValue({ id: 's1' } as never)
  deleteManySessions.mockResolvedValue({ count: 1 } as never)
  updateManySetLogs.mockResolvedValue({ count: 1 } as never)
})

describe('GET /api/sessions/[id]', () => {
  it('returns 401 without a session and never reads the database', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET(jsonRequest('GET'), params)

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstSession).not.toHaveBeenCalled()
  })

  it('404s a session outside the caller scope', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await GET(jsonRequest('GET'), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })

  it('reads the session scoped to the caller and carries both twin links', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({
      id: 's1',
      coopSessionId: 'ps1',
      setLogs: [{ id: 'sl1', coopSetId: 'psl1' }],
    } as never)

    const res = await GET(jsonRequest('GET'), params)

    expect(res.status).toBe(200)
    expect(findFirstSession).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 's1', userId: CALLER } })
    )
    await expect(res.json()).resolves.toMatchObject({
      coopSessionId: 'ps1',
      setLogs: [{ coopSetId: 'psl1' }],
    })
  })
})

describe('PUT /api/sessions/[id]', () => {
  it('returns 401 without a session and never reads the database', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await PUT(jsonRequest('PUT', {}), params)

    expect(res.status).toBe(401)
    expect(findFirstSession).not.toHaveBeenCalled()
  })

  it('404s a session outside the caller scope without updating it', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await PUT(jsonRequest('PUT', {}), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(updateSession).not.toHaveBeenCalled()
  })

  it('persists the exercise order as one array transaction', async () => {
    signedIn()

    const res = await PUT(jsonRequest('PUT', { exerciseOrder: ['e2', 'e1'] }), params)

    expect(res.status).toBe(200)
    expect($transaction).toHaveBeenCalledTimes(1)
    expect($transaction.mock.calls[0][0]).toHaveLength(2)
    expect(updateManySetLogs).toHaveBeenNthCalledWith(1, {
      where: { sessionId: 's1', exerciseId: 'e2', session: { userId: CALLER } },
      data: { order: 0 },
    })
    expect(updateManySetLogs).toHaveBeenNthCalledWith(2, {
      where: { sessionId: 's1', exerciseId: 'e1', session: { userId: CALLER } },
      data: { order: 1 },
    })
  })

  it('updates a set only when it belongs to this session', async () => {
    signedIn()

    const res = await PUT(
      jsonRequest('PUT', { sets: [{ id: 'sl1', weight: 110, reps: 4, completed: true }] }),
      params
    )

    expect(res.status).toBe(200)
    expect(updateManySetLogs).toHaveBeenCalledWith({
      where: { id: 'sl1', sessionId: 's1' },
      data: { weight: 110, reps: 4, completed: true, rpe: undefined },
    })
  })

  it('updates the session without touching the twin link', async () => {
    signedIn()

    const res = await PUT(jsonRequest('PUT', { notes: 'felt strong' }), params)

    expect(res.status).toBe(200)
    expect(updateSession).toHaveBeenCalledTimes(1)
    expect(updateSession).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's1' } }))
    expect(updateSession.mock.calls[0][0].data).not.toHaveProperty('coopSessionId')
  })
})

describe('DELETE /api/sessions/[id]', () => {
  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await DELETE(jsonRequest('DELETE'), params)

    expect(res.status).toBe(401)
    expect(deleteManySessions).not.toHaveBeenCalled()
  })

  it('deletes the session scoped to the caller', async () => {
    signedIn()

    const res = await DELETE(jsonRequest('DELETE'), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(deleteManySessions).toHaveBeenCalledWith({ where: { id: 's1', userId: CALLER } })
  })

  it('404s when nothing matched the caller scope', async () => {
    signedIn()
    deleteManySessions.mockResolvedValue({ count: 0 } as never)

    const res = await DELETE(jsonRequest('DELETE'), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })
})
