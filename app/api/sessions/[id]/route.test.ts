import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    workoutSession: {
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    setLog: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { DELETE, GET, PUT } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)
const updateSession = vi.mocked(prisma.workoutSession.update)
const updateManySessions = vi.mocked(prisma.workoutSession.updateMany)
const deleteManySessions = vi.mocked(prisma.workoutSession.deleteMany)
const updateManySetLogs = vi.mocked(prisma.setLog.updateMany)
const $transaction = prisma.$transaction as unknown as Mock

const CALLER = 'u1'
const PARTNER = 'u2'
const FINISHED_AT = '2026-12-29T10:00:00.000Z'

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
  findFirstPartnership.mockResolvedValue(null)
  // One mock, two callers: the owned-session pre-check and the twin-session lookup.
  findFirstSession.mockImplementation((async (args: any) =>
    args?.where?.userId === PARTNER ? { id: 's2' } : { id: 's1', coopSessionId: null }
  ) as never)
  updateSession.mockResolvedValue({ id: 's1' } as never)
  updateManySessions.mockResolvedValue({ count: 1 } as never)
  deleteManySessions.mockResolvedValue({ count: 1 } as never)
  updateManySetLogs.mockResolvedValue({ count: 1 } as never)
})

// The caller's session is twinned to the partner's; the twin-session lookup resolves it.
function coopSession() {
  findFirstPartnership.mockResolvedValue({ userAId: CALLER, userBId: PARTNER, status: 'accepted' } as never)
  findFirstSession.mockImplementation((async (args: any) =>
    args?.where?.userId === PARTNER ? { id: 's2' } : { id: 's1', coopSessionId: 's2' }
  ) as never)
}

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

  it('does not finish the twin on a notes-only PUT', async () => {
    signedIn()
    coopSession()

    const res = await PUT(jsonRequest('PUT', { notes: 'felt strong' }), params)

    expect(res.status).toBe(200)
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(updateManySessions).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('finishes a session with no twin in one update', async () => {
    signedIn()

    const res = await PUT(
      jsonRequest('PUT', { finishedAt: FINISHED_AT, durationSec: 1800 }),
      params
    )

    expect(res.status).toBe(200)
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(updateSession).toHaveBeenCalledTimes(1)
    expect(updateManySessions).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('finishes alone when the caller has no accepted partner', async () => {
    signedIn()
    findFirstSession.mockImplementation((async (args: any) =>
      args?.where?.userId === PARTNER ? { id: 's2' } : { id: 's1', coopSessionId: 's2' }
    ) as never)

    const res = await PUT(jsonRequest('PUT', { finishedAt: FINISHED_AT }), params)

    expect(res.status).toBe(200)
    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    expect(updateSession).toHaveBeenCalledTimes(1)
    expect(updateManySessions).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('finishes alone when the twin session is gone', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue({ userAId: CALLER, userBId: PARTNER, status: 'accepted' } as never)
    findFirstSession.mockImplementation((async (args: any) =>
      args?.where?.userId === PARTNER ? null : { id: 's1', coopSessionId: 's2' }
    ) as never)

    const res = await PUT(jsonRequest('PUT', { finishedAt: FINISHED_AT }), params)

    expect(res.status).toBe(200)
    expect(updateSession).toHaveBeenCalledTimes(1)
    expect(updateManySessions).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('finishes the twin in the same transaction as the caller', async () => {
    signedIn()
    coopSession()

    const res = await PUT(
      jsonRequest('PUT', { finishedAt: FINISHED_AT, durationSec: 1800 }),
      params
    )

    expect(res.status).toBe(200)
    expect($transaction).toHaveBeenCalledTimes(1)
    expect($transaction.mock.calls[0][0]).toHaveLength(2)
    expect($transaction.mock.calls[0][1]).toEqual({ timeout: 15000 })
    expect(updateSession).toHaveBeenCalledTimes(1)
    expect(updateManySessions).toHaveBeenCalledTimes(1)
  })

  it('closes the twin only while it is still open', async () => {
    signedIn()
    coopSession()

    await PUT(jsonRequest('PUT', { finishedAt: FINISHED_AT, durationSec: 1800 }), params)

    expect(updateManySessions).toHaveBeenCalledWith({
      where: { id: 's2', userId: PARTNER, finishedAt: null },
      data: { finishedAt: new Date(FINISHED_AT), durationSec: 1800 },
    })
  })

  it('mirrors finishedAt and durationSec and nothing else onto the twin', async () => {
    signedIn()
    coopSession()

    await PUT(
      jsonRequest('PUT', { finishedAt: FINISHED_AT, durationSec: 1800, notes: 'done' }),
      params
    )

    const twinData = (updateManySessions.mock.calls[0][0] as any).data
    expect(Object.keys(twinData).sort()).toEqual(['durationSec', 'finishedAt'])
    expect(twinData.finishedAt).toBeInstanceOf(Date)
    expect(twinData.finishedAt).toEqual(new Date(FINISHED_AT))
    expect(twinData.durationSec).toBe(1800)
  })

  it('still returns the caller row when the twin was already finished', async () => {
    signedIn()
    coopSession()
    updateManySessions.mockResolvedValue({ count: 0 } as never)
    updateSession.mockResolvedValue({ id: 's1', finishedAt: new Date(FINISHED_AT) } as never)

    const res = await PUT(jsonRequest('PUT', { finishedAt: FINISHED_AT }), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({ id: 's1' })
    expect(updateManySessions).toHaveBeenCalledTimes(1)
  })

  it('resolves the partner from the partnership, never from the body', async () => {
    signedIn()
    coopSession()

    await PUT(jsonRequest('PUT', { finishedAt: FINISHED_AT, partnerId: 'u9' }), params)

    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    expect(findFirstSession).toHaveBeenCalledWith({
      where: { id: 's2', userId: PARTNER },
      select: { id: true },
    })
  })

  it('reads the caller coopSessionId and the twin without a finishedAt filter', async () => {
    signedIn()
    coopSession()

    await PUT(jsonRequest('PUT', { finishedAt: FINISHED_AT }), params)

    expect(findFirstSession).toHaveBeenNthCalledWith(1, {
      where: { id: 's1', userId: CALLER },
      select: { id: true, coopSessionId: true },
    })
    const twinWhere = (findFirstSession.mock.calls[1][0] as any).where
    expect(twinWhere).toEqual({ id: 's2', userId: PARTNER })
    expect(twinWhere).not.toHaveProperty('finishedAt')
  })

  it('keeps finishedAt, durationSec and notes on the caller row', async () => {
    signedIn()
    coopSession()

    await PUT(
      jsonRequest('PUT', { finishedAt: FINISHED_AT, durationSec: 1800, notes: 'done' }),
      params
    )

    const callerData = (updateSession.mock.calls[0][0] as any).data
    expect(callerData).toMatchObject({
      finishedAt: new Date(FINISHED_AT),
      durationSec: 1800,
      notes: 'done',
    })
    expect(callerData).not.toHaveProperty('coopSessionId')
  })

  it('runs the order transaction before the finish transaction', async () => {
    signedIn()
    coopSession()

    const res = await PUT(
      jsonRequest('PUT', { exerciseOrder: ['e2', 'e1'], finishedAt: FINISHED_AT }),
      params
    )

    expect(res.status).toBe(200)
    expect($transaction).toHaveBeenCalledTimes(2)
    expect($transaction.mock.calls[0][1]).toBeUndefined()
    expect($transaction.mock.calls[1][1]).toEqual({ timeout: 15000 })
    expect(updateManySetLogs).toHaveBeenNthCalledWith(1, {
      where: { sessionId: 's1', exerciseId: 'e2', session: { userId: CALLER } },
      data: { order: 0 },
    })
    expect(updateManySessions).toHaveBeenCalledTimes(1)
  })

  it('scopes every session query to the caller or the resolved partner', async () => {
    signedIn()
    coopSession()

    await PUT(jsonRequest('PUT', { finishedAt: FINISHED_AT, durationSec: 1800 }), params)

    const userIds = [
      ...findFirstSession.mock.calls.map((c) => (c[0] as any)?.where?.userId),
      ...updateSession.mock.calls.map((c) => (c[0] as any)?.where?.userId),
      ...updateManySessions.mock.calls.map((c) => (c[0] as any)?.where?.userId),
    ].filter((value) => value !== undefined)

    expect(userIds.length).toBeGreaterThan(0)
    for (const userId of userIds) expect([CALLER, PARTNER]).toContain(userId)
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
