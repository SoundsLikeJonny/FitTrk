import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    workoutSession: { findFirst: vi.fn() },
    setLog: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { PUT } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)
const findFirstSetLog = vi.mocked(prisma.setLog.findFirst)
const createSetLog = vi.mocked(prisma.setLog.create)
const updateSetLog = vi.mocked(prisma.setLog.update)
const updateManySetLog = vi.mocked(prisma.setLog.updateMany)
const deleteSetLog = vi.mocked(prisma.setLog.delete)
const deleteManySetLog = vi.mocked(prisma.setLog.deleteMany)
const $transaction = prisma.$transaction as unknown as Mock

const CALLER = 'u1'
const PARTNER = 'u2'

const routeSource = readFileSync(
  path.resolve(process.cwd(), 'app/api/sessions/[id]/partner/sets/route.ts'),
  'utf8',
)
const openapi = JSON.parse(readFileSync(path.resolve(process.cwd(), 'openapi.json'), 'utf8'))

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

function putRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/sessions/s1/partner/sets', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const params = { params: Promise.resolve({ id: 's1' }) }

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

/** Every Prisma entry point the route could reach, so "no query" is one assertion. */
function prismaCalls() {
  return [
    findFirstPartnership,
    findFirstSession,
    findFirstSetLog,
    createSetLog,
    updateSetLog,
    updateManySetLog,
    deleteSetLog,
    deleteManySetLog,
    $transaction,
  ].reduce((total, mock) => total + mock.mock.calls.length, 0)
}

beforeEach(() => {
  // resetAllMocks, not clearAllMocks: the latter leaves a queued mockResolvedValueOnce in place.
  vi.resetAllMocks()
  $transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: unknown) => Promise<unknown>)(prisma)
      : Promise.all(arg as Promise<unknown>[])
  )
  findFirstPartnership.mockResolvedValue(partnership())
  findFirstSession.mockImplementation(
    ((args: any) =>
      args?.where?.userId === PARTNER ? { id: 's2' } : { id: 's1', coopSessionId: 's2' }) as never
  )
  findFirstSetLog.mockResolvedValue({ id: 'ps1', coopSetId: 'cs1' } as never)
  updateSetLog.mockResolvedValue({
    id: 'ps1',
    sessionId: 's2',
    exerciseId: 'e1',
    setNumber: 1,
    weight: 120,
    reps: 5,
    completed: false,
    coopSetId: 'cs1',
    exercise: { id: 'e1', name: 'Bench Press' },
  } as never)
  updateManySetLog.mockResolvedValue({ count: 1 } as never)
})

describe('PUT /api/sessions/[id]/partner/sets — auth and body guards', () => {
  it('returns 401 without a session and queries nothing', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 without a setId', async () => {
    signedIn()

    const res = await PUT(putRequest({ weight: 120 }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'setId required' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 when the body carries completed', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1', completed: true }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({
      error: 'completed is not editable on a partner set',
    })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 when the body carries neither weight nor reps', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1' }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'weight or reps required' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 when weight is null', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1', weight: null }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'weight must be a finite number' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 when weight is a string', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1', weight: 'abc' }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'weight must be a finite number' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 when reps is null', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1', reps: null }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'reps must be an integer' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 when reps is not an integer', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1', reps: 5.5 }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'reps must be an integer' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 when reps is a string', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1', reps: 'abc' }), params)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'reps must be an integer' })
    expect(prismaCalls()).toBe(0)
  })
})

describe('PUT /api/sessions/[id]/partner/sets — resolution guards', () => {
  it('returns 404 for a session the caller does not own', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
  })

  it('returns 404 when no partnership is accepted', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('returns 404 when the twin session does not resolve', async () => {
    signedIn()
    findFirstSession.mockImplementation(
      ((args: any) =>
        args?.where?.userId === PARTNER ? null : { id: 's1', coopSessionId: 's2' }) as never
    )

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('returns 404 when the caller session has no twin link', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', coopSessionId: null } as never)

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSession).toHaveBeenCalledTimes(1)
    expect(findFirstSetLog).not.toHaveBeenCalled()
  })

  it('returns 404 for a set outside the twin session', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue(null)

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(updateSetLog).not.toHaveBeenCalled()
    expect(updateManySetLog).not.toHaveBeenCalled()
  })

  it('returns 404 when the partner set carries no coopSetId', async () => {
    signedIn()
    findFirstSetLog.mockResolvedValue({ id: 'ps1', coopSetId: null } as never)

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(updateSetLog).not.toHaveBeenCalled()
    expect(updateManySetLog).not.toHaveBeenCalled()
  })
})

describe('PUT /api/sessions/[id]/partner/sets — scoped reads', () => {
  it('reads the owned session scoped to the caller', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(findFirstSession).toHaveBeenCalledWith({
      where: { id: 's1', userId: CALLER },
      select: { id: true, coopSessionId: true },
    })
  })

  it('reads the twin session scoped to the resolved partner', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(findFirstSession).toHaveBeenCalledWith({
      where: { id: 's2', userId: PARTNER },
      select: { id: true },
    })
  })

  it('reads the target set scoped to the twin session and the partner', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(findFirstSetLog).toHaveBeenCalledWith({
      where: { id: 'ps1', sessionId: 's2', session: { userId: PARTNER } },
      select: { id: true, coopSetId: true },
    })
  })
})

describe('PUT /api/sessions/[id]/partner/sets — the write', () => {
  it('returns 200 with the updated partner set on the happy path', async () => {
    signedIn()

    const res = await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.id).toBe('ps1')
    expect(body).toHaveProperty('exercise')
  })

  it('updates the partner set inside the transaction', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(updateSetLog).toHaveBeenCalledWith({
      where: { id: 'ps1', sessionId: 's2' },
      data: { weight: 120, reps: undefined },
      include: { exercise: true },
    })
  })

  it('mirrors the write onto the caller twin set', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(updateManySetLog).toHaveBeenCalledWith({
      where: { id: 'cs1', sessionId: 's1', session: { userId: CALLER } },
      data: { weight: 120, reps: undefined },
    })
  })

  it('runs both writes in one transaction with a 15s timeout', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect($transaction).toHaveBeenCalledTimes(1)
    const [writes, options] = $transaction.mock.calls[0]
    expect(Array.isArray(writes)).toBe(true)
    expect(writes).toHaveLength(2)
    expect(options).toEqual({ timeout: 15000 })
  })

  it('writes only reps when the body carries no weight', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', reps: 7 }), params)

    expect(updateSetLog).toHaveBeenCalledWith({
      where: { id: 'ps1', sessionId: 's2' },
      data: { weight: undefined, reps: 7 },
      include: { exercise: true },
    })
    expect(updateManySetLog).toHaveBeenCalledWith({
      where: { id: 'cs1', sessionId: 's1', session: { userId: CALLER } },
      data: { weight: undefined, reps: 7 },
    })
  })

  it('ignores a body rpe and a body partnerId', async () => {
    signedIn()

    await PUT(
      putRequest({ setId: 'ps1', weight: 120, rpe: 9, partnerId: 'u9' }),
      params,
    )

    const data = (updateSetLog.mock.calls[0][0] as { data: Record<string, unknown> }).data
    expect(Object.keys(data).sort()).toEqual(['reps', 'weight'])
    expect(findFirstSession).toHaveBeenCalledWith({
      where: { id: 's2', userId: PARTNER },
      select: { id: true },
    })
  })

  it('writes no other row', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    expect(createSetLog).not.toHaveBeenCalled()
    expect(deleteSetLog).not.toHaveBeenCalled()
    expect(deleteManySetLog).not.toHaveBeenCalled()
  })

  it('never names a session or user outside the caller and the resolved partner', async () => {
    signedIn()

    await PUT(putRequest({ setId: 'ps1', weight: 120 }), params)

    const wheres = [
      ...findFirstSession.mock.calls.map((call) => (call[0] as any)?.where),
      ...findFirstSetLog.mock.calls.map((call) => (call[0] as any)?.where),
      ...updateSetLog.mock.calls.map((call) => (call[0] as any)?.where),
      ...updateManySetLog.mock.calls.map((call) => (call[0] as any)?.where),
    ].filter(Boolean)

    expect(wheres.length).toBeGreaterThan(0)
    for (const where of wheres) {
      if ('sessionId' in where) expect(['s1', 's2']).toContain(where.sessionId)
      if ('userId' in where) expect([CALLER, PARTNER]).toContain(where.userId)
      if (where.session && 'userId' in where.session) {
        expect([CALLER, PARTNER]).toContain(where.session.userId)
      }
    }
  })
})

describe('PUT /api/sessions/[id]/partner/sets — source and contract', () => {
  it('puts dynamic on line 1', () => {
    expect(routeSource.split('\n')[0]).toBe("export const dynamic = 'force-dynamic'")
  })

  it('carries the openapi entry', () => {
    const operation = openapi.paths['/api/sessions/{id}/partner/sets']?.put

    expect(operation?.operationId).toBe('updatePartnerSessionSet')
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '400', '401', '404'])
    expect(operation.responses['200'].content['application/json'].schema.$ref).toBe(
      '#/components/schemas/SetLog'
    )
    expect(operation.security).toEqual([{ bearerAuth: [] }])
    expect(operation.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ])

    const body = operation.requestBody.content['application/json'].schema
    expect(body.required).toEqual(['setId'])
    expect(Object.keys(body.properties).sort()).toEqual(['reps', 'setId', 'weight'])
    expect(body.properties.setId).toEqual({ type: 'string' })
    expect(body.properties.weight).toEqual({ type: 'number' })
    expect(body.properties.reps).toEqual({ type: 'integer' })
  })
})
