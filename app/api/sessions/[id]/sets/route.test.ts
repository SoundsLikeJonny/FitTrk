import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    workoutSession: { findFirst: vi.fn() },
    exercise: { count: vi.fn() },
    setLog: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { usableBy } from '@/lib/ownership'
import { DELETE, POST, PUT } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)
const countExercise = vi.mocked(prisma.exercise.count)
const findFirstSetLog = vi.mocked(prisma.setLog.findFirst)
const findManySetLog = vi.mocked(prisma.setLog.findMany)
const createSetLog = vi.mocked(prisma.setLog.create)
const updateSetLog = vi.mocked(prisma.setLog.update)
const updateManySetLog = vi.mocked(prisma.setLog.updateMany)
const deleteManySetLog = vi.mocked(prisma.setLog.deleteMany)
const $transaction = prisma.$transaction as unknown as Mock

const CALLER = 'u1'
const PARTNER = 'u2'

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

function jsonRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/sessions/s1/sets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function putRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/sessions/s1/sets', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function deleteRequest(query = ''): NextRequest {
  return new NextRequest(`http://localhost/api/sessions/s1/sets${query}`, { method: 'DELETE' })
}

const params = { params: Promise.resolve({ id: 's1' }) }

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

/** The caller's session is twinned with the partner's `s2`. */
function coopSession() {
  findFirstSession.mockImplementation(
    ((args: any) =>
      args?.where?.userId === PARTNER ? { id: 's2' } : { id: 's1', coopSessionId: 's2' }) as never
  )
}

/** The caller's session carries a `coopSessionId` but the twin session does not resolve. */
function missingTwinSession() {
  findFirstSession.mockImplementation(
    ((args: any) =>
      args?.where?.userId === PARTNER ? null : { id: 's1', coopSessionId: 's2' }) as never
  )
}

let transactionEntered = false

beforeEach(() => {
  // resetAllMocks, not clearAllMocks: the latter leaves a queued mockResolvedValueOnce in place.
  vi.resetAllMocks()
  transactionEntered = false
  $transaction.mockImplementation(async (arg: unknown, _opts?: unknown) => {
    transactionEntered = true
    return typeof arg === 'function'
      ? (arg as (tx: unknown) => Promise<unknown>)(prisma)
      : Promise.all(arg as Promise<unknown>[])
  })
  findFirstPartnership.mockResolvedValue(null)
  // One mock, two callers: the owned-session pre-check and the twin-session lookup.
  findFirstSession.mockImplementation(
    ((args: any) =>
      args?.where?.userId === PARTNER ? { id: 's2' } : { id: 's1', coopSessionId: null }) as never
  )
  findFirstSetLog.mockResolvedValue(null)
  findManySetLog.mockResolvedValue([] as never)
  createSetLog.mockImplementation(
    ((args: any) => ({
      id: args?.data?.sessionId === 's2' ? 'sl2' : 'sl1',
      exerciseId: args?.data?.exerciseId,
      coopSetId: args?.data?.coopSetId ?? null,
      exercise: { id: args?.data?.exerciseId },
    })) as never
  )
  updateSetLog.mockResolvedValue({ id: 'sl1', coopSetId: null } as never)
  updateManySetLog.mockResolvedValue({ count: 1 } as never)
  deleteManySetLog.mockResolvedValue({ count: 1 } as never)
})

describe('POST /api/sessions/[id]/sets — auth and session ownership', () => {
  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(401)
    expect(countExercise).not.toHaveBeenCalled()
  })

  it('404s a session the caller does not own without checking the exercise', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(countExercise).not.toHaveBeenCalled()
  })
})

describe('POST /api/sessions/[id]/sets — partner exercise', () => {
  it('accepts the accepted partner exercise through the three-branch usableBy', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e2' }), params)

    expect(res.status).toBe(200)
    expect(countExercise).toHaveBeenCalledWith({
      where: { id: { in: ['e2'] }, ...usableBy(CALLER, PARTNER) },
    })
    expect(createSetLog).toHaveBeenCalled()
  })

  it('404s an exercise owned by a non-partner', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)
    countExercise.mockResolvedValue(0)

    const res = await POST(jsonRequest({ exerciseId: 'e9' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Exercise not found' })
    expect(createSetLog).not.toHaveBeenCalled()
  })
})

describe('POST /api/sessions/[id]/sets — twin propagation', () => {
  it('N1 creates one unlinked set when the session has no twin', async () => {
    signedIn()
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(findFirstSession).toHaveBeenCalledWith({
      where: { id: 's1', userId: CALLER },
      select: { id: true, coopSessionId: true },
    })
    expect(createSetLog).toHaveBeenCalledTimes(1)
    expect(createSetLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sessionId: 's1', coopSetId: null, order: 0 }),
      })
    )
    expect($transaction).not.toHaveBeenCalled()
  })

  it('N1b keeps the exercise order on the unlinked path', async () => {
    signedIn()
    countExercise.mockResolvedValue(1)
    // The exercise already sits at order 2 in this session.
    findFirstSetLog.mockResolvedValue({ order: 2 } as never)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ order: 2 }) })
    )
  })

  it('N1c appends after the last order on the unlinked path', async () => {
    signedIn()
    countExercise.mockResolvedValue(1)
    // No set for this exercise yet; the session's highest order is 4.
    findFirstSetLog.mockResolvedValueOnce(null).mockResolvedValueOnce({ order: 4 } as never)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ order: 5 }) })
    )
  })

  it('N2 creates one unlinked set when there is no accepted partner', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(null)
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledTimes(1)
    expect(createSetLog).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ coopSetId: null }) })
    )
    expect($transaction).not.toHaveBeenCalled()
  })

  it('N3 writes both sides inside one interactive transaction with a 15s timeout', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect($transaction).toHaveBeenCalledTimes(1)
    expect(typeof $transaction.mock.calls[0][0]).toBe('function')
    expect($transaction.mock.calls[0][1]).toEqual({ timeout: 15000 })
  })

  it('N4 resolves the twin session by coopSessionId and partner, with no finishedAt filter', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    await POST(jsonRequest({ exerciseId: 'e1' }), params)

    const twinLookup = findFirstSession.mock.calls
      .map((call) => call[0] as any)
      .find((args) => args?.where?.userId === PARTNER)
    expect(twinLookup?.where).toEqual({ id: 's2', userId: PARTNER })
    expect(twinLookup?.where).not.toHaveProperty('finishedAt')
  })

  it('N5 creates one unlinked set when the twin session does not resolve', async () => {
    signedIn()
    missingTwinSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledTimes(1)
    expect(createSetLog).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ coopSetId: null }) })
    )
    expect($transaction).not.toHaveBeenCalled()
  })

  it('N6 creates the caller row with the request values and no coopSetId key', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    await POST(jsonRequest({ exerciseId: 'e1', setNumber: 1, weight: 100, reps: 5 }), params)

    const callerCreate = createSetLog.mock.calls
      .map((call) => call[0] as any)
      .find((args) => args?.data?.sessionId === 's1')
    expect(callerCreate?.data).toEqual(
      expect.objectContaining({
        sessionId: 's1',
        exerciseId: 'e1',
        order: 0,
        setNumber: 1,
        weight: 100,
        reps: 5,
        completed: false,
      })
    )
    expect('coopSetId' in (callerCreate?.data ?? {})).toBe(false)
  })

  it('N7 creates the twin row pointing back at the caller row', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    await POST(jsonRequest({ exerciseId: 'e1', setNumber: 1, weight: 100, reps: 5 }), params)

    const twinCreate = createSetLog.mock.calls
      .map((call) => call[0] as any)
      .find((args) => args?.data?.sessionId === 's2')
    expect(twinCreate?.data).toEqual(
      expect.objectContaining({
        sessionId: 's2',
        exerciseId: 'e1',
        setNumber: 1,
        weight: 100,
        reps: 5,
        completed: false,
        coopSetId: 'sl1',
      })
    )
  })

  it('N8 links the caller row to the twin row inside the transaction', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(updateManySetLog).toHaveBeenCalledTimes(1)
    expect(updateManySetLog).toHaveBeenCalledWith({
      where: { id: 'sl1', sessionId: 's1' },
      data: { coopSetId: 'sl2' },
    })
  })

  it('N9 returns the caller row carrying the twin set id', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toEqual(expect.objectContaining({ id: 'sl1', coopSetId: 'sl2' }))
    expect(body).toHaveProperty('exercise')
  })

  it('N10 computes the caller order inside the transaction', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)
    let orderLookupEntered: boolean | null = null
    findFirstSetLog.mockImplementation(
      ((args: any) => {
        if (args?.where?.sessionId === 's1') orderLookupEntered = transactionEntered
        return null
      }) as never
    )

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(orderLookupEntered).toBe(true)
    const callerOrderLookups = findFirstSetLog.mock.calls
      .map((call) => call[0] as any)
      .filter((args) => args?.where?.sessionId === 's1')
    expect(callerOrderLookups).toHaveLength(2)
    expect(callerOrderLookups[0]).toEqual(
      expect.objectContaining({ where: { sessionId: 's1', exerciseId: 'e1' } })
    )
    expect(callerOrderLookups[1]).toEqual(expect.objectContaining({ where: { sessionId: 's1' } }))
  })

  it('N11 takes the twin order from the twin session, not the caller', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)
    findFirstSetLog.mockImplementation(
      ((args: any) => (args?.where?.sessionId === 's2' ? { order: 3 } : null)) as never
    )

    await POST(jsonRequest({ exerciseId: 'e1' }), params)

    const callerCreate = createSetLog.mock.calls
      .map((call) => call[0] as any)
      .find((args) => args?.data?.sessionId === 's1')
    const twinCreate = createSetLog.mock.calls
      .map((call) => call[0] as any)
      .find((args) => args?.data?.sessionId === 's2')
    expect(callerCreate?.data?.order).toBe(0)
    expect(twinCreate?.data?.order).toBe(3)
  })

  it('N12 ignores a body partnerId and resolves the partner from the partnership', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    await POST(jsonRequest({ exerciseId: 'e1', partnerId: 'u9' }), params)

    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    const twinLookup = findFirstSession.mock.calls
      .map((call) => call[0] as any)
      .find((args) => args?.where?.userId !== CALLER)
    expect(twinLookup?.where).toEqual({ id: 's2', userId: PARTNER })
  })

  it('N13 two concurrent POSTs produce two caller rows and two linked twin rows', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    await Promise.all([
      POST(jsonRequest({ exerciseId: 'e1' }), params),
      POST(jsonRequest({ exerciseId: 'e1' }), params),
    ])

    const creates = createSetLog.mock.calls.map((call) => call[0] as any)
    expect(creates).toHaveLength(4)
    expect(creates.filter((args) => args?.data?.sessionId === 's1')).toHaveLength(2)
    const twins = creates.filter((args) => args?.data?.sessionId === 's2')
    expect(twins).toHaveLength(2)
    for (const twin of twins) expect(twin.data.coopSetId).toBeTruthy()
  })
})

describe('POST /api/sessions/[id]/sets — set attribution', () => {
  it('T43-1 stamps the caller on the unlinked set', async () => {
    signedIn()
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledTimes(1)
    expect(createSetLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sessionId: 's1', createdByUserId: CALLER }),
      })
    )
  })

  it('T43-2 stamps the caller on both rows of a twinned pair', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    const res = await POST(jsonRequest({ exerciseId: 'e1' }), params)

    expect(res.status).toBe(200)
    expect(createSetLog).toHaveBeenCalledTimes(2)
    // The caller performed the set, so the mirrored row carries the caller's id. That is what lets
    // the partner's screen label the mirror as the caller's set.
    for (const call of createSetLog.mock.calls) {
      expect((call[0] as any).data.createdByUserId).toBe(CALLER)
    }
  })

  it('T43-3 ignores a body createdByUserId and writes the session user', async () => {
    signedIn()
    countExercise.mockResolvedValue(1)

    await POST(jsonRequest({ exerciseId: 'e1', createdByUserId: PARTNER }), params)

    expect(createSetLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ createdByUserId: CALLER }),
      })
    )
  })
})

describe('PUT /api/sessions/[id]/sets — twin propagation', () => {
  it('N14 returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await PUT(putRequest({ setId: 'sl1', weight: 110 }), params)

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('N15 returns 400 without a setId', async () => {
    signedIn()

    const res = await PUT(putRequest({ weight: 110 }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'setId required' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('N16 404s a set outside the caller scope without updating it', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue(null)

    const res = await PUT(putRequest({ setId: 'sl9', weight: 110 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(updateSetLog).not.toHaveBeenCalled()
  })

  it('N17 reads the owned set with its twin link and the session twin link', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'sl1', weight: 110 }), params)

    expect(findFirstSetLog).toHaveBeenCalledWith({
      where: { id: 'sl1', sessionId: 's1', session: { userId: CALLER } },
      select: { id: true, coopSetId: true, session: { select: { coopSessionId: true } } },
    })
  })

  it('N18 updates only the caller set when it has no twin', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue({ id: 'sl1', coopSetId: null, session: {} } as never)

    const res = await PUT(
      putRequest({ setId: 'sl1', weight: 110, reps: 4, completed: true }),
      params
    )

    expect(res.status).toBe(200)
    expect(updateSetLog).toHaveBeenCalledTimes(1)
    expect(updateSetLog).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'sl1' },
        data: { weight: 110, reps: 4, completed: true, rpe: undefined },
      })
    )
    expect($transaction).not.toHaveBeenCalled()
  })

  it('N19 mirrors the update onto the twin inside one array transaction', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue({
      id: 'sl1',
      coopSetId: 'sl2',
      session: { coopSessionId: 's2' },
    } as never)
    findFirstPartnership.mockResolvedValue(partnership())

    const res = await PUT(
      putRequest({ setId: 'sl1', weight: 110, reps: 4, completed: true }),
      params
    )

    expect(res.status).toBe(200)
    expect($transaction).toHaveBeenCalledTimes(1)
    expect($transaction.mock.calls[0][0]).toHaveLength(2)
    expect(updateManySetLog).toHaveBeenCalledWith({
      where: { id: 'sl2', sessionId: 's2' },
      data: { weight: 110, reps: 4, completed: true, rpe: undefined },
    })
  })

  it('N19b skips the twin write when the body carries no changes', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue({
      id: 'sl1',
      coopSetId: 'sl2',
      session: { coopSessionId: 's2' },
    } as never)
    findFirstPartnership.mockResolvedValue(partnership())

    const res = await PUT(putRequest({ setId: 'sl1' }), params)

    expect(res.status).toBe(200)
    // An all-undefined data object would reach the twin as updateMany({ data: {} }).
    expect($transaction).not.toHaveBeenCalled()
    expect(updateManySetLog).not.toHaveBeenCalled()
  })

  it('N20 mirrors exactly weight, reps, completed and rpe', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue({
      id: 'sl1',
      coopSetId: 'sl2',
      session: { coopSessionId: 's2' },
    } as never)
    findFirstPartnership.mockResolvedValue(partnership())

    await PUT(putRequest({ setId: 'sl1', weight: 110, reps: 4, completed: true, rpe: 8 }), params)

    const twinData = (updateManySetLog.mock.calls[0][0] as any).data
    expect(Object.keys(twinData).sort()).toEqual(['completed', 'reps', 'rpe', 'weight'])
  })

  it('N21 updates only the caller set when there is no accepted partner', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue({
      id: 'sl1',
      coopSetId: 'sl2',
      session: { coopSessionId: 's2' },
    } as never)
    findFirstPartnership.mockResolvedValue(null)

    const res = await PUT(putRequest({ setId: 'sl1', weight: 110 }), params)

    expect(res.status).toBe(200)
    expect(updateSetLog).toHaveBeenCalledTimes(1)
    expect($transaction).not.toHaveBeenCalled()
  })

  it('N22 updates only the caller set when the twin session does not resolve', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue({
      id: 'sl1',
      coopSetId: 'sl2',
      session: { coopSessionId: 's2' },
    } as never)
    findFirstPartnership.mockResolvedValue(partnership())
    missingTwinSession()

    const res = await PUT(putRequest({ setId: 'sl1', weight: 110 }), params)

    expect(res.status).toBe(200)
    expect(updateSetLog).toHaveBeenCalledTimes(1)
    expect($transaction).not.toHaveBeenCalled()
  })
})

describe('PUT /api/sessions/[id]/sets — partner set toggle', () => {
  it('T51-1 returns 400 with setId required when the body carries neither id', async () => {
    signedIn()

    const res = await PUT(putRequest({ weight: 110 }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'setId required' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('T51-2 returns 400 when the body carries both setId and partnerSetId', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'sl1', partnerSetId: 'pl1' }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({
      error: 'Provide setId or partnerSetId, not both',
    })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('T51-3 returns 401 without a session for both id forms', async () => {
    authMock.mockResolvedValue(null as never)

    const withSetId = await PUT(putRequest({ setId: 'sl1' }), params)
    expect(withSetId.status).toBe(401)
    await expect(withSetId.json()).resolves.toEqual({ error: 'Unauthorized' })

    const withPartnerSetId = await PUT(putRequest({ partnerSetId: 'pl1' }), params)
    expect(withPartnerSetId.status).toBe(401)
    await expect(withPartnerSetId.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('T51-4 404s a partnerSetId when the caller does not own the session', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await PUT(putRequest({ partnerSetId: 'pl1' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('T51-5 404s a partnerSetId when there is no accepted partner', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(null)

    const res = await PUT(putRequest({ partnerSetId: 'pl1' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('T51-6 404s a partnerSetId when the twin session does not resolve', async () => {
    signedIn()
    missingTwinSession()
    findFirstPartnership.mockResolvedValue(partnership())

    const res = await PUT(putRequest({ partnerSetId: 'pl1' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('T51-7 reads the partner set scoped to the twin session', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())

    await PUT(putRequest({ partnerSetId: 'pl1' }), params)

    expect(findFirstSetLog).toHaveBeenCalledWith({
      where: { id: 'pl1', sessionId: 's2' },
      select: { id: true, coopSetId: true },
    })
  })

  it('T51-8 404s a partner set outside the twin session without updating it', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSetLog.mockResolvedValue(null)

    const res = await PUT(putRequest({ partnerSetId: 'pl1' }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSetLog).toHaveBeenCalledWith({
      where: { id: 'pl1', sessionId: 's2' },
      select: { id: true, coopSetId: true },
    })
    expect(updateSetLog).not.toHaveBeenCalled()
  })

  it('T51-9 updates the partner set with the four mutable fields only', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSetLog.mockResolvedValue({ id: 'pl1', coopSetId: null } as never)

    const res = await PUT(putRequest({ partnerSetId: 'pl1', completed: true }), params)

    expect(res.status).toBe(200)
    expect(updateSetLog).toHaveBeenCalledWith({
      where: { id: 'pl1', sessionId: 's2' },
      data: { weight: undefined, reps: undefined, completed: true, rpe: undefined },
      include: { exercise: true },
    })
  })

  it('T51-10 mirrors the write onto the caller row inside one array transaction', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSetLog.mockResolvedValue({ id: 'pl1', coopSetId: 'sl1' } as never)

    const res = await PUT(putRequest({ partnerSetId: 'pl1', completed: true }), params)

    expect(res.status).toBe(200)
    expect($transaction).toHaveBeenCalledTimes(1)
    expect($transaction.mock.calls[0][0]).toHaveLength(2)
    expect(updateManySetLog).toHaveBeenCalledWith({
      where: { id: 'sl1', sessionId: 's1' },
      data: { weight: undefined, reps: undefined, completed: true, rpe: undefined },
    })
  })

  it('T51-11 takes the single-row path when the partner set has no twin link', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSetLog.mockResolvedValue({ id: 'pl1', coopSetId: null } as never)

    const res = await PUT(putRequest({ partnerSetId: 'pl1', completed: true }), params)

    expect(res.status).toBe(200)
    expect($transaction).not.toHaveBeenCalled()
    expect(updateManySetLog).not.toHaveBeenCalled()
  })

  it('T51-12 takes the single-row path when the body carries no field change', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSetLog.mockResolvedValue({ id: 'pl1', coopSetId: 'sl1' } as never)

    const res = await PUT(putRequest({ partnerSetId: 'pl1' }), params)

    expect(res.status).toBe(200)
    expect($transaction).not.toHaveBeenCalled()
    expect(updateManySetLog).not.toHaveBeenCalled()
  })

  it('T51-13 returns the updated partner set with its exercise', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSetLog.mockResolvedValue({ id: 'pl1', coopSetId: null } as never)
    updateSetLog.mockResolvedValue({
      id: 'pl1',
      completed: true,
      exercise: { id: 'e1' },
    } as never)

    const res = await PUT(putRequest({ partnerSetId: 'pl1', completed: true }), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      id: 'pl1',
      completed: true,
      exercise: { id: 'e1' },
    })
  })

  it('T51-14 mirrors exactly weight, reps, completed and rpe', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findFirstSetLog.mockResolvedValue({ id: 'pl1', coopSetId: 'sl1' } as never)
    updateSetLog.mockResolvedValue({ id: 'pl1', exercise: { id: 'e1' } } as never)

    const res = await PUT(
      putRequest({ partnerSetId: 'pl1', weight: 110, reps: 4, completed: true, rpe: 8 }),
      params
    )

    expect(res.status).toBe(200)
    const updateData = (updateSetLog.mock.calls[0][0] as any).data
    const mirrorData = (updateManySetLog.mock.calls[0][0] as any).data
    expect(Object.keys(updateData).sort()).toEqual(['completed', 'reps', 'rpe', 'weight'])
    expect(Object.keys(mirrorData).sort()).toEqual(['completed', 'reps', 'rpe', 'weight'])
  })
})

describe('DELETE /api/sessions/[id]/sets — twin propagation', () => {
  it('N23 returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await DELETE(deleteRequest('?exerciseId=e1'), params)

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findManySetLog).not.toHaveBeenCalled()
  })

  it('N24 returns 400 without an exerciseId', async () => {
    signedIn()

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'exerciseId required' })
    expect(findManySetLog).not.toHaveBeenCalled()
  })

  it('N25 404s a session outside the caller scope without deleting', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await DELETE(deleteRequest('?exerciseId=e1'), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(deleteManySetLog).not.toHaveBeenCalled()
  })

  it('N26 reads the caller rows with their twin links', async () => {
    signedIn()

    await DELETE(deleteRequest('?exerciseId=e1'), params)

    expect(findManySetLog).toHaveBeenCalledWith({
      where: { sessionId: 's1', exerciseId: 'e1' },
      select: { id: true, coopSetId: true },
    })
  })

  it('N27 deletes only the caller rows when the session has no twin', async () => {
    signedIn()

    const res = await DELETE(deleteRequest('?exerciseId=e1'), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect(deleteManySetLog).toHaveBeenCalledTimes(1)
    expect(deleteManySetLog).toHaveBeenCalledWith({
      where: { sessionId: 's1', exerciseId: 'e1' },
    })
    expect($transaction).not.toHaveBeenCalled()
  })

  it('N28 deletes only the caller rows when no row has a twin', async () => {
    signedIn()
    coopSession()
    findManySetLog.mockResolvedValue([
      { id: 'sl1', coopSetId: null },
      { id: 'sl4', coopSetId: null },
    ] as never)

    const res = await DELETE(deleteRequest('?exerciseId=e1'), params)

    expect(res.status).toBe(200)
    expect(deleteManySetLog).toHaveBeenCalledTimes(1)
    expect($transaction).not.toHaveBeenCalled()
  })

  it('N29 deletes the twin rows named by coopSetId inside one array transaction', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    findManySetLog.mockResolvedValue([
      { id: 'sl1', coopSetId: 'sl2' },
      { id: 'sl4', coopSetId: 'sl3' },
    ] as never)

    const res = await DELETE(deleteRequest('?exerciseId=e1'), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
    expect($transaction).toHaveBeenCalledTimes(1)
    expect($transaction.mock.calls[0][0]).toHaveLength(2)
    expect(deleteManySetLog).toHaveBeenNthCalledWith(1, {
      where: { sessionId: 's1', exerciseId: 'e1' },
    })
    expect(deleteManySetLog).toHaveBeenNthCalledWith(2, {
      where: { id: { in: ['sl2', 'sl3'] }, sessionId: 's2' },
    })
  })

  it('N30 deletes only the caller rows when there is no accepted partner', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(null)
    findManySetLog.mockResolvedValue([{ id: 'sl1', coopSetId: 'sl2' }] as never)

    const res = await DELETE(deleteRequest('?exerciseId=e1'), params)

    expect(res.status).toBe(200)
    expect(deleteManySetLog).toHaveBeenCalledTimes(1)
    expect($transaction).not.toHaveBeenCalled()
  })
})

describe('set writes — scoping and partner resolution', () => {
  it('N31 never names a session or user outside the caller and the resolved partner', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)
    findManySetLog.mockResolvedValue([{ id: 'sl1', coopSetId: 'sl2' }] as never)

    await POST(jsonRequest({ exerciseId: 'e1' }), params)
    await PUT(putRequest({ setId: 'sl1', weight: 110 }), params)
    await DELETE(deleteRequest('?exerciseId=e1'), params)

    const sessionIds = [
      ...findFirstSetLog.mock.calls.map((call) => (call[0] as any)?.where?.sessionId),
      ...findManySetLog.mock.calls.map((call) => (call[0] as any)?.where?.sessionId),
      ...createSetLog.mock.calls.map((call) => (call[0] as any)?.data?.sessionId),
      ...updateSetLog.mock.calls.map((call) => (call[0] as any)?.where?.sessionId),
      ...updateManySetLog.mock.calls.map((call) => (call[0] as any)?.where?.sessionId),
      ...deleteManySetLog.mock.calls.map((call) => (call[0] as any)?.where?.sessionId),
    ].filter((value) => value !== undefined)
    expect(sessionIds.length).toBeGreaterThan(0)
    for (const sessionId of sessionIds) expect(['s1', 's2']).toContain(sessionId)

    const userIds = findFirstSession.mock.calls.map((call) => (call[0] as any)?.where?.userId)
    expect(userIds.length).toBeGreaterThan(0)
    for (const userId of userIds) expect([CALLER, PARTNER]).toContain(userId)
  })

  it('N32 resolves the partner at most once per request', async () => {
    signedIn()
    coopSession()
    findFirstPartnership.mockResolvedValue(partnership())
    countExercise.mockResolvedValue(1)

    await POST(jsonRequest({ exerciseId: 'e1' }), params)
    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    findFirstPartnership.mockClear()

    findFirstSetLog.mockResolvedValue({ id: 'sl1', coopSetId: null, session: {} } as never)
    await PUT(putRequest({ setId: 'sl1', weight: 110 }), params)
    expect(findFirstPartnership).not.toHaveBeenCalled()
    findFirstPartnership.mockClear()

    findFirstSetLog.mockResolvedValue({
      id: 'sl1',
      coopSetId: 'sl2',
      session: { coopSessionId: 's2' },
    } as never)
    await PUT(putRequest({ setId: 'sl1', weight: 110 }), params)
    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
    findFirstPartnership.mockClear()

    findManySetLog.mockResolvedValue([{ id: 'sl1', coopSetId: null }] as never)
    await DELETE(deleteRequest('?exerciseId=e1'), params)
    expect(findFirstPartnership).not.toHaveBeenCalled()
    findFirstPartnership.mockClear()

    findManySetLog.mockResolvedValue([{ id: 'sl1', coopSetId: 'sl2' }] as never)
    await DELETE(deleteRequest('?exerciseId=e1'), params)
    expect(findFirstPartnership).toHaveBeenCalledTimes(1)
  })
})
