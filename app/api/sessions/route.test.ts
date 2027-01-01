import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    workoutSession: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    workoutTemplate: { findFirst: vi.fn() },
    setLog: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET, POST } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)
const findManySessions = vi.mocked(prisma.workoutSession.findMany)
const createSession = vi.mocked(prisma.workoutSession.create)
const updateManySessions = vi.mocked(prisma.workoutSession.updateMany)
const findFirstTemplate = vi.mocked(prisma.workoutTemplate.findFirst)
const findFirstSetLog = vi.mocked(prisma.setLog.findFirst)
const createSetLog = vi.mocked(prisma.setLog.create)
const updateManySetLogs = vi.mocked(prisma.setLog.updateMany)
const $transaction = prisma.$transaction as unknown as Mock

const CALLER = 'u1'
const PARTNER = 'u2'

// The join runs inside the interactive callback form. `tx` is a distinct object from `prisma` so a
// write that escapes the callback is visible: the tx spies are only reachable through it, and each
// delegates to the prisma mock the payload assertions read.
const txCreateSession = vi.fn()
const txUpdateManySessions = vi.fn()
const txCreateSetLog = vi.fn()
const txUpdateManySetLogs = vi.fn()

const txMock = {
  workoutSession: { create: txCreateSession, updateMany: txUpdateManySessions },
  setLog: { create: txCreateSetLog, updateMany: txUpdateManySetLogs },
}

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

function postRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function getRequest(query = ''): NextRequest {
  return new NextRequest(`http://localhost/api/sessions${query}`)
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

const PARTNER_SETS = [
  { id: 'psl1', exerciseId: 'e1', order: 0, setNumber: 1, weight: 100, reps: 5, completed: true },
  { id: 'psl2', exerciseId: 'e1', order: 0, setNumber: 2, weight: 100, reps: 5, completed: false },
]

const PARTNER_SESSION = {
  id: 'ps1',
  name: 'Push Day',
  coopSessionId: null,
  setLogs: PARTNER_SETS,
}

const TWIN = { id: 'twin1', userId: CALLER, name: 'Push Day', coopSessionId: 'ps1', setLogs: [] }

/** The three findFirst calls of a successful join, in handler order. */
function mockJoinLookups() {
  findFirstSession
    .mockResolvedValueOnce(null as never)
    .mockResolvedValueOnce(PARTNER_SESSION as never)
    .mockResolvedValueOnce(TWIN as never)
  createSession.mockResolvedValue({ id: 'twin1' } as never)
}

beforeEach(() => {
  // resetAllMocks, not clearAllMocks: the latter leaves a queued mockResolvedValueOnce in place,
  // so a test that fails before consuming its queue leaks a value into the next one.
  vi.resetAllMocks()
  txCreateSession.mockImplementation(createSession)
  txUpdateManySessions.mockImplementation(updateManySessions)
  txCreateSetLog.mockImplementation(createSetLog)
  txUpdateManySetLogs.mockImplementation(updateManySetLogs)
  $transaction.mockImplementation(async (arg: unknown, _opts?: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: unknown) => Promise<unknown>)(txMock)
      : Promise.all(arg as Promise<unknown>[])
  )
  findFirstPartnership.mockResolvedValue(null)
  findFirstSession.mockResolvedValue(null)
  findFirstTemplate.mockResolvedValue(null)
  findFirstSetLog.mockResolvedValue(null)
  createSession.mockResolvedValue({ id: 's2', coopSessionId: null, setLogs: [] } as never)
  updateManySessions.mockResolvedValue({ count: 1 } as never)
  createSetLog.mockResolvedValue({ id: 'c1' } as never)
  updateManySetLogs.mockResolvedValue({ count: 1 } as never)
})

describe('POST /api/sessions — auth', () => {
  it('returns 401 without a session and never reads the database', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(postRequest({}))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstSession).not.toHaveBeenCalled()
  })
})

describe('POST /api/sessions — an active session blocks a second start', () => {
  it('409s with the caller session when no sessionId is named', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', name: 'Legs', coopSessionId: null } as never)

    const res = await POST(postRequest({}))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'You already have an active workout',
      sessionId: 's1',
      name: 'Legs',
    })
    expect(createSession).not.toHaveBeenCalled()
  })

  it('409s when the named session is not the active session twin', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', name: 'Legs', coopSessionId: null } as never)

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(409)
    expect(createSession).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('409s when the active session is the twin of a different session', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', name: 'Legs', coopSessionId: 'other' } as never)

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'You already have an active workout',
      sessionId: 's1',
      name: 'Legs',
    })
    expect(createSession).not.toHaveBeenCalled()
  })

  it('409s with the newest active session when two are open', async () => {
    signedIn()
    const open = [
      { id: 's1', name: 'Older', coopSessionId: null, startedAt: new Date('2026-01-01T08:00:00.000Z') },
      { id: 's2', name: 'Newer', coopSessionId: null, startedAt: new Date('2026-01-01T09:00:00.000Z') },
    ]
    // Honour the orderBy the handler sends, so "newest" is a consequence of the query and not of
    // the fixture order.
    findFirstSession.mockImplementation((async (args: {
      orderBy?: { startedAt?: 'asc' | 'desc' }
    }) => {
      const direction = args?.orderBy?.startedAt === 'desc' ? -1 : 1
      return [...open].sort(
        (a, b) => direction * (a.startedAt.getTime() - b.startedAt.getTime())
      )[0]
    }) as never)

    const res = await POST(postRequest({}))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'You already have an active workout',
      sessionId: 's2',
      name: 'Newer',
    })
    expect(findFirstSession).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: CALLER, finishedAt: null },
        orderBy: { startedAt: 'desc' },
      })
    )
  })

  it('409s with exactly error, sessionId and name', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', name: 'Legs', coopSessionId: null } as never)

    const res = await POST(postRequest({ sessionId: 'ps1' }))
    const body = await res.json()

    expect(res.status).toBe(409)
    // The web and mobile join handlers read `sessionId` off this body, so the key set is pinned.
    expect(Object.keys(body).sort()).toEqual(['error', 'name', 'sessionId'])
    expect(body).toEqual({
      error: 'You already have an active workout',
      sessionId: 's1',
      name: 'Legs',
    })
  })

  it('200s a repeat join of the active session own twin without writing', async () => {
    signedIn()
    findFirstSession
      .mockResolvedValueOnce({ id: 's1', name: 'Legs', coopSessionId: 'ps1' } as never)
      .mockResolvedValueOnce({ id: 's1', name: 'Legs', coopSessionId: 'ps1', setLogs: [] } as never)

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({ id: 's1', coopSessionId: 'ps1' })
    expect(findFirstSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: 's1', userId: CALLER } })
    )
    expect(createSession).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })
})

describe('POST /api/sessions — the plain create path', () => {
  it('creates one unlinked session when no sessionId is named', async () => {
    signedIn()

    const res = await POST(postRequest({ name: 'Quick Workout' }))

    expect(res.status).toBe(200)
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: CALLER, coopSessionId: null }),
      })
    )
    expect(txCreateSession).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it.each([[''], [5], [null], [true]])(
    'treats sessionId %s as absent and creates an unlinked session',
    async (sessionId) => {
      signedIn()

      const res = await POST(postRequest({ sessionId }))

      expect(res.status).toBe(200)
      expect(createSession).toHaveBeenCalledTimes(1)
      expect(createSession).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ coopSessionId: null }),
        })
      )
      expect($transaction).not.toHaveBeenCalled()
    }
  )

  it.each([[undefined], [false], ['true'], [1], [null]])(
    'treats coop %s as absent and creates one unlinked session',
    async (coop) => {
      signedIn()

      const res = await POST(postRequest({ name: 'Quick Workout', coop }))

      expect(res.status).toBe(200)
      expect(createSession).toHaveBeenCalledTimes(1)
      expect(createSession).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ coopSessionId: null }),
        })
      )
      expect($transaction).not.toHaveBeenCalled()
    }
  )

  it('404s a template the caller does not own without creating a session', async () => {
    signedIn()
    findFirstTemplate.mockResolvedValue(null)

    const res = await POST(postRequest({ templateId: 't9' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Template not found' })
    expect(createSession).not.toHaveBeenCalled()
  })

  it('creates from an owned template with no twin link', async () => {
    signedIn()
    findFirstTemplate.mockResolvedValue({
      id: 't1',
      name: 'Push Day',
      exercises: [{ exerciseId: 'e1', sets: 1, reps: 5, weight: 100 }],
    } as never)

    const res = await POST(postRequest({ templateId: 't1' }))

    expect(res.status).toBe(200)
    expect(createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ templateId: 't1', coopSessionId: null }),
      })
    )
    expect($transaction).not.toHaveBeenCalled()
  })
})

describe('POST /api/sessions — the partner join', () => {
  it('404s a sessionId with no accepted partner and creates nothing', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Session not found' })
    expect(createSession).not.toHaveBeenCalled()
    for (const call of findFirstSession.mock.calls) {
      const where = (call[0] as { where?: { userId?: string } } | undefined)?.where
      if (where?.userId) expect(where.userId).toBe(CALLER)
    }
  })

  it('404s a sessionId that is not an active non-twin partner session', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSession.mockResolvedValueOnce(null as never).mockResolvedValueOnce(null as never)

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Session not found' })
    expect(createSession).not.toHaveBeenCalled()
  })

  it('looks the partner session up as active and not already a twin', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()

    await POST(postRequest({ sessionId: 'ps1' }))

    expect(findFirstSession).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'ps1', userId: PARTNER, finishedAt: null, coopSessionId: null },
      })
    )
  })

  it('200s the caller twin session', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({ id: 'twin1', coopSessionId: 'ps1' })
    // The re-read after the transaction is scoped to the caller too, not just to the new id.
    expect(findFirstSession).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ where: { id: 'twin1', userId: CALLER } })
    )
  })

  it('creates the twin from the partner session name with no template', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()

    await POST(postRequest({ sessionId: 'ps1' }))

    expect(createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: CALLER,
          coopSessionId: 'ps1',
          templateId: null,
          name: 'Push Day',
        }),
      })
    )
    expect(txCreateSession).toHaveBeenCalledTimes(1)
  })

  it('links the partner session back to the twin', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()

    await POST(postRequest({ sessionId: 'ps1' }))

    expect(updateManySessions).toHaveBeenCalledTimes(1)
    expect(updateManySessions).toHaveBeenCalledWith({
      where: { id: 'ps1', userId: PARTNER },
      data: { coopSessionId: 'twin1' },
    })
    expect(txUpdateManySessions).toHaveBeenCalledTimes(1)
  })

  it('ignores a partnerId in the body and resolves the partner from the partnership', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()

    await POST(postRequest({ sessionId: 'ps1', partnerId: 'u9' }))

    expect(findFirstPartnership).toHaveBeenCalled()
    // The body partnerId must never reach the lookup: only the accepted partner's session is
    // readable, and this where clause is the only thing standing between the caller and a third
    // user's session.
    expect(findFirstSession).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'ps1', userId: PARTNER, finishedAt: null, coopSessionId: null },
      })
    )
    expect(createSession).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: CALLER }) })
    )
  })

  it('copies each partner set with completed false', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()
    createSetLog
      .mockResolvedValueOnce({ id: 'c1' } as never)
      .mockResolvedValueOnce({ id: 'c2' } as never)

    await POST(postRequest({ sessionId: 'ps1' }))

    expect(createSetLog).toHaveBeenCalledTimes(2)
    expect(txCreateSetLog).toHaveBeenCalledTimes(2)
    expect(createSetLog).toHaveBeenNthCalledWith(1, {
      data: {
        sessionId: 'twin1',
        exerciseId: 'e1',
        order: 0,
        setNumber: 1,
        weight: 100,
        reps: 5,
        completed: false,
        coopSetId: 'psl1',
        createdByUserId: PARTNER,
      },
    })
    expect(createSetLog).toHaveBeenNthCalledWith(2, {
      data: {
        sessionId: 'twin1',
        exerciseId: 'e1',
        order: 0,
        setNumber: 2,
        weight: 100,
        reps: 5,
        completed: false,
        coopSetId: 'psl2',
        createdByUserId: PARTNER,
      },
    })
  })

  it('links each partner set back to its copy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()
    createSetLog
      .mockResolvedValueOnce({ id: 'c1' } as never)
      .mockResolvedValueOnce({ id: 'c2' } as never)

    await POST(postRequest({ sessionId: 'ps1' }))

    expect(updateManySetLogs).toHaveBeenCalledTimes(2)
    expect(txUpdateManySetLogs).toHaveBeenCalledTimes(2)
    expect(updateManySetLogs).toHaveBeenNthCalledWith(1, {
      where: { id: 'psl1', sessionId: 'ps1', session: { userId: PARTNER } },
      data: { coopSetId: 'c1' },
    })
    expect(updateManySetLogs).toHaveBeenNthCalledWith(2, {
      where: { id: 'psl2', sessionId: 'ps1', session: { userId: PARTNER } },
      data: { coopSetId: 'c2' },
    })
  })

  it('writes the whole join in one interactive transaction with a raised timeout', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()

    await POST(postRequest({ sessionId: 'ps1' }))

    expect($transaction).toHaveBeenCalledTimes(1)
    expect($transaction.mock.calls[0][0]).toBeInstanceOf(Function)
    expect($transaction.mock.calls[0][1]).toEqual({ timeout: 15000 })
  })
})

describe('POST /api/sessions — the coop start', () => {
  const STARTED = {
    id: 's1',
    userId: CALLER,
    name: 'Push Day',
    coopSessionId: 'twin1',
    setLogs: [],
  }

  /** The three findFirst calls of a coop start, in handler order. */
  function mockCoopLookups(started: unknown = STARTED) {
    findFirstSession
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(started as never)
    createSession
      .mockResolvedValueOnce({ id: 's1' } as never)
      .mockResolvedValueOnce({ id: 'twin1' } as never)
  }

  it('409s with no accepted partner and writes nothing', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)

    const res = await POST(postRequest({ coop: true }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'No accepted partner' })
    expect(createSession).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('409s when the accepted partner already has an open session', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSession.mockResolvedValueOnce(null as never).mockResolvedValueOnce({ id: 'ps1' } as never)

    const res = await POST(postRequest({ coop: true }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'Your partner already has an active workout',
    })
    expect(createSession).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('reads the partner open session scoped to the accepted partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSession.mockResolvedValueOnce(null as never).mockResolvedValueOnce({ id: 'ps1' } as never)

    await POST(postRequest({ coop: true }))

    expect(findFirstSession).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { userId: PARTNER, finishedAt: null } })
    )
  })

  it('409s the caller own open session before any partnership read', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', name: 'Legs', coopSessionId: null } as never)

    const res = await POST(postRequest({ coop: true }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'You already have an active workout',
      sessionId: 's1',
      name: 'Legs',
    })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(createSession).not.toHaveBeenCalled()
  })

  it('404s a template the caller does not own and starts no transaction', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSession.mockResolvedValueOnce(null as never).mockResolvedValueOnce(null as never)
    findFirstTemplate.mockResolvedValue(null)

    const res = await POST(postRequest({ coop: true, templateId: 't9' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Template not found' })
    expect(createSession).not.toHaveBeenCalled()
    expect($transaction).not.toHaveBeenCalled()
  })

  it('writes both sessions in one interactive transaction with a raised timeout', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstTemplate.mockResolvedValue({
      id: 't1',
      name: 'Push Day',
      exercises: [],
    } as never)
    mockCoopLookups()

    await POST(postRequest({ coop: true, templateId: 't1' }))

    expect($transaction).toHaveBeenCalledTimes(1)
    expect($transaction.mock.calls[0][0]).toBeInstanceOf(Function)
    expect($transaction.mock.calls[0][1]).toEqual({ timeout: 15000 })
  })

  it('creates the twin for the accepted partner with no template', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstTemplate.mockResolvedValue({
      id: 't1',
      name: 'Push Day',
      exercises: [],
    } as never)
    mockCoopLookups()

    await POST(postRequest({ coop: true, templateId: 't1' }))

    expect(createSession).toHaveBeenCalledTimes(2)
    expect(createSession).toHaveBeenNthCalledWith(2, {
      data: { userId: PARTNER, templateId: null, name: 'Push Day', coopSessionId: 's1' },
    })
  })

  it('links the caller session back to the twin', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstTemplate.mockResolvedValue({
      id: 't1',
      name: 'Push Day',
      exercises: [],
    } as never)
    mockCoopLookups()

    await POST(postRequest({ coop: true, templateId: 't1' }))

    expect(updateManySessions).toHaveBeenCalledTimes(1)
    expect(updateManySessions).toHaveBeenCalledWith({
      where: { id: 's1', userId: CALLER },
      data: { coopSessionId: 'twin1' },
    })
  })

  it('creates two linked sessions with no sets when no template is named', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockCoopLookups({ ...STARTED, name: 'Quick Workout' })

    const res = await POST(postRequest({ coop: true, name: 'Quick Workout' }))

    expect(res.status).toBe(200)
    expect(createSession).toHaveBeenCalledTimes(2)
    expect(createSession).toHaveBeenNthCalledWith(1, {
      data: { userId: CALLER, templateId: null, name: 'Quick Workout', coopSessionId: null },
    })
    expect(createSession).toHaveBeenNthCalledWith(2, {
      data: { userId: PARTNER, templateId: null, name: 'Quick Workout', coopSessionId: 's1' },
    })
    expect(createSetLog).not.toHaveBeenCalled()
    expect(findFirstTemplate).not.toHaveBeenCalled()
  })

  it('ignores a partnerId in the body and twins the accepted partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockCoopLookups()

    await POST(postRequest({ coop: true, partnerId: 'u9' }))

    expect(createSession).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({ userId: PARTNER }),
    })
  })

  it('200s the caller session re-read scoped to the caller', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockCoopLookups()

    const res = await POST(postRequest({ coop: true }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual(STARTED)
    expect(findFirstSession).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ where: { id: 's1', userId: CALLER } })
    )
  })

  it('lets a named sessionId win over coop and joins instead', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinLookups()

    const res = await POST(postRequest({ sessionId: 'ps1', coop: true }))

    expect(res.status).toBe(200)
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ coopSessionId: 'ps1', userId: CALLER }),
      })
    )
  })

  describe('with a template of one exercise and two sets', () => {
    const TEMPLATE = {
      id: 't1',
      name: 'Push Day',
      exercises: [{ exerciseId: 'e1', sets: 2, reps: 5, weight: 100 }],
    }

    /** The four set creates of a two-set coop start, in handler order. */
    function mockCoopWithSets() {
      signedIn()
      findFirstPartnership.mockResolvedValue(partnership())
      findFirstTemplate.mockResolvedValue(TEMPLATE as never)
      mockCoopLookups()
      createSetLog
        .mockResolvedValueOnce({ id: 'c1' } as never)
        .mockResolvedValueOnce({ id: 'ts1' } as never)
        .mockResolvedValueOnce({ id: 'c2' } as never)
        .mockResolvedValueOnce({ id: 'ts2' } as never)
    }

    const setPayloads = () => createSetLog.mock.calls.map(([arg]) => (arg as any).data)

    it('writes each planned set into both sessions', async () => {
      mockCoopWithSets()

      await POST(postRequest({ coop: true, templateId: 't1' }))

      expect(createSetLog).toHaveBeenCalledTimes(4)
      expect(setPayloads().map((data) => data.sessionId)).toEqual([
        's1',
        'twin1',
        's1',
        'twin1',
      ])
    })

    it('points each twin set at its caller set', async () => {
      mockCoopWithSets()

      await POST(postRequest({ coop: true, templateId: 't1' }))

      const twinSets = setPayloads().filter((data) => data.sessionId === 'twin1')
      expect(twinSets.map((data) => data.coopSetId)).toEqual(['c1', 'c2'])
    })

    it('links each caller set back to its twin set', async () => {
      mockCoopWithSets()

      await POST(postRequest({ coop: true, templateId: 't1' }))

      expect(updateManySetLogs).toHaveBeenCalledTimes(2)
      expect(updateManySetLogs).toHaveBeenNthCalledWith(1, {
        where: { id: 'c1', sessionId: 's1', session: { userId: CALLER } },
        data: { coopSetId: 'ts1' },
      })
      expect(updateManySetLogs).toHaveBeenNthCalledWith(2, {
        where: { id: 'c2', sessionId: 's1', session: { userId: CALLER } },
        data: { coopSetId: 'ts2' },
      })
    })

    it('stamps both rows of a pair with the caller and the same planned values', async () => {
      mockCoopWithSets()

      await POST(postRequest({ coop: true, templateId: 't1' }))

      expect(setPayloads()[0]).toEqual({
        sessionId: 's1',
        exerciseId: 'e1',
        order: 0,
        setNumber: 1,
        weight: 100,
        reps: 5,
        completed: false,
        createdByUserId: CALLER,
      })
      expect(setPayloads()[1]).toEqual({
        sessionId: 'twin1',
        exerciseId: 'e1',
        order: 0,
        setNumber: 1,
        weight: 100,
        reps: 5,
        completed: false,
        coopSetId: 'c1',
        createdByUserId: CALLER,
      })
    })

    it('takes the planned weight and reps from the caller previous best', async () => {
      mockCoopWithSets()
      findFirstSetLog.mockResolvedValue({ weight: 120, reps: 4 } as never)

      await POST(postRequest({ coop: true, templateId: 't1' }))

      expect(setPayloads()).toHaveLength(4)
      for (const data of setPayloads()) {
        expect(data.weight).toBe(120)
        expect(data.reps).toBe(4)
      }
    })

    it('scopes the previous-best lookup to the caller finished sessions', async () => {
      mockCoopWithSets()

      await POST(postRequest({ coop: true, templateId: 't1' }))

      expect(findFirstSetLog).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            exerciseId: 'e1',
            completed: true,
            session: { userId: CALLER, finishedAt: { not: null } },
          },
        })
      )
    })
  })
})

describe('POST /api/sessions — set attribution', () => {
  /** The three findFirst calls of a join whose partner session carries `setLogs`. */
  function mockJoinWithSets(setLogs: unknown[]) {
    findFirstSession
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ ...PARTNER_SESSION, setLogs } as never)
      .mockResolvedValueOnce(TWIN as never)
    createSession.mockResolvedValue({ id: 'twin1' } as never)
  }

  it('T43-4 copies the partner set author onto the copy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinWithSets([{ ...PARTNER_SETS[0], createdByUserId: PARTNER }])
    createSetLog.mockResolvedValueOnce({ id: 'c1' } as never)

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledTimes(1)
    expect(createSetLog).toHaveBeenCalledWith({
      data: expect.objectContaining({ sessionId: 'twin1', createdByUserId: PARTNER }),
    })
  })

  it('T43-5 falls back to the partner id when the copied set carries no author', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    mockJoinWithSets([{ ...PARTNER_SETS[0], createdByUserId: null }])
    createSetLog.mockResolvedValueOnce({ id: 'c1' } as never)

    const res = await POST(postRequest({ sessionId: 'ps1' }))

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledWith({
      data: expect.objectContaining({ sessionId: 'twin1', createdByUserId: PARTNER }),
    })
  })

  it('T43-6 stamps the caller on every expanded template set', async () => {
    signedIn()
    findFirstTemplate.mockResolvedValue({
      id: 't1',
      name: 'Push Day',
      exercises: [{ exerciseId: 'e1', sets: 2, reps: 5, weight: 100 }],
    } as never)

    const res = await POST(postRequest({ templateId: 't1' }))

    expect(res.status).toBe(200)
    const pushed = (createSession.mock.calls[0][0] as any).data.setLogs.create
    expect(pushed).toHaveLength(2)
    for (const set of pushed) expect(set.createdByUserId).toBe(CALLER)
  })
})

describe('GET /api/sessions', () => {
  it('returns the caller active session carrying coopSessionId', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', coopSessionId: 'ps1', setLogs: [] } as never)

    const res = await GET(getRequest('?active=true'))

    expect(res.status).toBe(200)
    expect(findFirstSession).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: CALLER, finishedAt: null } })
    )
    await expect(res.json()).resolves.toMatchObject({ id: 's1', coopSessionId: 'ps1' })
  })

  it('lists the caller finished sessions carrying coopSessionId', async () => {
    signedIn()
    findManySessions.mockResolvedValue([
      { id: 's1', coopSessionId: null },
      { id: 's2', coopSessionId: 'ps1' },
    ] as never)

    const res = await GET(getRequest())

    expect(res.status).toBe(200)
    expect(findManySessions).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: CALLER, finishedAt: { not: null } } })
    )
    await expect(res.json()).resolves.toMatchObject([
      { id: 's1', coopSessionId: null },
      { id: 's2', coopSessionId: 'ps1' },
    ])
  })
})

describe('openapi.json /api/sessions', () => {
  const spec = JSON.parse(
    readFileSync(new URL('../../../openapi.json', import.meta.url), 'utf8')
  ) as {
    paths: Record<string, unknown>
    components: {
      schemas: Record<
        string,
        { properties: Record<string, unknown>; required?: string[] }
      >
    }
  }

  it('parses and still documents both session paths', () => {
    expect(Object.keys(spec.paths)).toContain('/api/sessions')
    expect(Object.keys(spec.paths)).toContain('/api/sessions/{id}')
  })

  it('documents WorkoutSession.coopSessionId as a nullable string', () => {
    const schema = spec.components.schemas.WorkoutSession
    expect(schema.properties.coopSessionId).toEqual({ type: 'string', nullable: true })
    expect(schema.required).toEqual(['id', 'userId', 'name', 'startedAt', 'setLogs'])
  })

  it('documents SetLog.coopSetId as a nullable string', () => {
    const schema = spec.components.schemas.SetLog
    expect(schema.properties.coopSetId).toEqual({ type: 'string', nullable: true })
    expect(schema.required).toEqual([
      'id',
      'sessionId',
      'exerciseId',
      'setNumber',
      'weight',
      'reps',
      'completed',
      'exercise',
    ])
  })

  it('documents sessionId on the POST body with no required array', () => {
    const post = spec.paths['/api/sessions'] as {
      post: {
        requestBody: {
          content: { 'application/json': { schema: { properties: Record<string, unknown>; required?: string[] } } }
        }
      }
    }
    const body = post.post.requestBody.content['application/json'].schema
    expect(body.properties.sessionId).toEqual({ type: 'string' })
    expect(body.required).toBeUndefined()
  })
})
