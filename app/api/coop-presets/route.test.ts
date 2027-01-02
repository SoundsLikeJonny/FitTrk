import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    workoutSession: { findFirst: vi.fn() },
    coopWorkoutPreset: {
      findMany: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    coopPresetEntry: { create: vi.fn(), deleteMany: vi.fn(), update: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET, POST } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)
const findManyPresets = vi.mocked(prisma.coopWorkoutPreset.findMany)
const createPreset = vi.mocked(prisma.coopWorkoutPreset.create)
const deleteManyPresets = vi.mocked(prisma.coopWorkoutPreset.deleteMany)
const updatePreset = vi.mocked(prisma.coopWorkoutPreset.update)
const upsertPreset = vi.mocked(prisma.coopWorkoutPreset.upsert)
const createEntry = vi.mocked(prisma.coopPresetEntry.create)
const deleteManyEntries = vi.mocked(prisma.coopPresetEntry.deleteMany)
const updateEntry = vi.mocked(prisma.coopPresetEntry.update)

const CALLER = 'u1'
const PARTNER = 'u2'

const routeSource = readFileSync(
  path.resolve(process.cwd(), 'app/api/coop-presets/route.ts'),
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

function postRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/coop-presets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

/** Every Prisma entry point the route could reach, so "no query" is one assertion. */
function prismaCalls() {
  return [
    findFirstPartnership,
    findFirstSession,
    findManyPresets,
    createPreset,
    deleteManyPresets,
    updatePreset,
    upsertPreset,
    createEntry,
    deleteManyEntries,
    updateEntry,
  ].reduce((total, mock) => total + mock.mock.calls.length, 0)
}

const CALLER_SETS = [
  { id: 'l1', exerciseId: 'e1', order: 0, setNumber: 1, weight: 100, reps: 5, completed: true },
  { id: 'l2', exerciseId: 'e1', order: 0, setNumber: 2, weight: 100, reps: 5, completed: true },
  { id: 'l3', exerciseId: 'e1', order: 0, setNumber: 3, weight: 100, reps: 5, completed: false },
]

const PARTNER_SETS = [
  { id: 'pl1', exerciseId: 'e1', order: 0, setNumber: 1, weight: 80, reps: 8, completed: true },
  { id: 'pl2', exerciseId: 'e1', order: 0, setNumber: 2, weight: 80, reps: 8, completed: true },
]

const OWNED = { id: 's1', coopSessionId: 's2', setLogs: CALLER_SETS }
const TWIN = { id: 's2', coopSessionId: 's1', setLogs: PARTNER_SETS }

/** The two session reads of a successful save, in handler order. */
function mockSaveLookups(owned: unknown = OWNED, twin: unknown = TWIN) {
  findFirstSession.mockResolvedValueOnce(owned as never).mockResolvedValueOnce(twin as never)
}

/** Echoes the nested entries back, so the response body reflects the payload the route wrote. */
function echoCreate() {
  createPreset.mockImplementation((async (args: { data: Record<string, any> }) => {
    const { entries, ...rest } = args.data
    return {
      id: 'cp1',
      ...rest,
      entries: (entries?.create ?? []).map((entry: Record<string, unknown>, i: number) => ({
        id: `cpe${i}`,
        presetId: 'cp1',
        ...entry,
      })),
    }
  }) as never)
}

const writtenEntries = () =>
  (createPreset.mock.calls[0][0] as { data: { entries: { create: Record<string, any>[] } } }).data
    .entries.create

beforeEach(() => {
  vi.resetAllMocks()
  findFirstPartnership.mockResolvedValue(partnership())
  findFirstSession.mockResolvedValue(null)
  findManyPresets.mockResolvedValue([])
  createPreset.mockResolvedValue({ id: 'cp1', entries: [] } as never)
})

describe('POST /api/coop-presets — auth and body guards', () => {
  it('returns 401 without a session and queries nothing', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 without a name', async () => {
    signedIn()

    const res = await POST(postRequest({ sessionId: 's1' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Name is required' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 on an empty name', async () => {
    signedIn()

    const res = await POST(postRequest({ sessionId: 's1', name: '' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Name is required' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 on a whitespace-only name', async () => {
    signedIn()

    const res = await POST(postRequest({ sessionId: 's1', name: '   ' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Name is required' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns 400 without a sessionId', async () => {
    signedIn()

    const res = await POST(postRequest({ name: 'Push Day' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'sessionId required' })
    expect(prismaCalls()).toBe(0)
  })
})

describe('POST /api/coop-presets — resolution guards', () => {
  it('returns 404 for a session the caller does not own', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(createPreset).not.toHaveBeenCalled()
  })

  it('reads the owned session scoped to the caller', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(findFirstSession).toHaveBeenNthCalledWith(1, {
      where: { id: 's1', userId: CALLER },
      include: { setLogs: { orderBy: [{ order: 'asc' }, { setNumber: 'asc' }] } },
    })
  })

  it('returns 404 for a session with no twin link', async () => {
    signedIn()
    findFirstSession.mockResolvedValue({ id: 's1', coopSessionId: null, setLogs: [] } as never)

    const res = await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(createPreset).not.toHaveBeenCalled()
  })

  it('returns 404 when no partnership is accepted', async () => {
    signedIn()
    findFirstSession.mockResolvedValueOnce(OWNED as never)
    findFirstPartnership.mockResolvedValue(null)

    const res = await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(findFirstSession).toHaveBeenCalledTimes(1)
    expect(createPreset).not.toHaveBeenCalled()
  })

  it('returns 404 when the twin session does not resolve', async () => {
    signedIn()
    findFirstSession.mockResolvedValueOnce(OWNED as never).mockResolvedValueOnce(null as never)

    const res = await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(createPreset).not.toHaveBeenCalled()
  })

  it('reads the twin session scoped to the resolved partner', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(findFirstSession).toHaveBeenNthCalledWith(2, {
      where: { id: 's2', userId: PARTNER },
      include: { setLogs: { orderBy: [{ order: 'asc' }, { setNumber: 'asc' }] } },
    })
  })
})

describe('POST /api/coop-presets — the write', () => {
  it('returns 201 with the preset and its entries', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    const res = await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.id).toBe('cp1')
    expect(body.entries).toHaveLength(2)
  })

  it('writes one entry per exercise per side', async () => {
    signedIn()
    const twoExercises = [
      { id: 'l1', exerciseId: 'e1', order: 0, setNumber: 1, weight: 100, reps: 5, completed: true },
      { id: 'l2', exerciseId: 'e2', order: 1, setNumber: 1, weight: 50, reps: 10, completed: true },
    ]
    const twinTwoExercises = [
      { id: 'pl1', exerciseId: 'e1', order: 0, setNumber: 1, weight: 80, reps: 8, completed: true },
      { id: 'pl2', exerciseId: 'e2', order: 1, setNumber: 1, weight: 40, reps: 12, completed: true },
    ]
    mockSaveLookups(
      { id: 's1', coopSessionId: 's2', setLogs: twoExercises },
      { id: 's2', coopSessionId: 's1', setLogs: twinTwoExercises }
    )
    echoCreate()

    const res = await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(res.status).toBe(201)
    const entries = writtenEntries()
    expect(entries).toHaveLength(4)
    for (const exerciseId of ['e1', 'e2']) {
      expect(entries.filter((entry) => entry.exerciseId === exerciseId)).toHaveLength(2)
    }
    await expect(res.json()).resolves.toMatchObject({ entries: expect.any(Array) })
  })

  it('takes the caller sets, reps and weight from the caller rows', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    const callerEntry = writtenEntries().find((entry) => entry.userId === CALLER)
    expect(callerEntry).toMatchObject({ exerciseId: 'e1', sets: 3, reps: 5, weight: 100 })
  })

  it('takes the partner sets, reps and weight from the partner rows', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    const partnerEntry = writtenEntries().find((entry) => entry.userId === PARTNER)
    expect(partnerEntry).toMatchObject({ exerciseId: 'e1', sets: 2, reps: 8, weight: 80 })
  })

  it('takes the entry order from the caller first row', async () => {
    signedIn()
    mockSaveLookups(
      {
        id: 's1',
        coopSessionId: 's2',
        setLogs: [
          { id: 'l1', exerciseId: 'e1', order: 2, setNumber: 1, weight: 100, reps: 5, completed: true },
          { id: 'l2', exerciseId: 'e1', order: 2, setNumber: 2, weight: 100, reps: 5, completed: true },
        ],
      },
      { id: 's2', coopSessionId: 's1', setLogs: [] }
    )
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    for (const entry of writtenEntries()) expect(entry.order).toBe(2)
  })

  it('writes a zero entry when the partner has no row for the exercise', async () => {
    signedIn()
    mockSaveLookups(OWNED, { id: 's2', coopSessionId: 's1', setLogs: [] })
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    const partnerEntry = writtenEntries().find((entry) => entry.userId === PARTNER)
    expect(partnerEntry).toMatchObject({ sets: 0, reps: 0, weight: 0 })
  })

  it('stores the canonical pair and the creator', async () => {
    signedIn('a1')
    findFirstPartnership.mockResolvedValue(
      partnership({ userAId: 'a1', userBId: 'b2' })
    )
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    const data = (createPreset.mock.calls[0][0] as { data: Record<string, unknown> }).data
    expect(data.userAId).toBe('a1')
    expect(data.userBId).toBe('b2')
    expect(data.createdByUserId).toBe('a1')
  })

  it('orders the pair with the caller as userB when the caller sorts last', async () => {
    signedIn('z9')
    findFirstPartnership.mockResolvedValue(
      partnership({ userAId: 'a1', userBId: 'z9' })
    )
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    const data = (createPreset.mock.calls[0][0] as { data: Record<string, unknown> }).data
    expect(data.userAId).toBe('a1')
    expect(data.userBId).toBe('z9')
    expect(data.createdByUserId).toBe('z9')
  })

  it('writes the preset and its entries in one create', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(createPreset).toHaveBeenCalledTimes(1)
    const data = (createPreset.mock.calls[0][0] as { data: Record<string, any> }).data
    expect(data.name).toBe('Push Day')
    expect(Array.isArray(data.entries.create)).toBe(true)
    expect(data.entries.create).toHaveLength(2)
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('writes no other row', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day' }))

    expect(updatePreset).not.toHaveBeenCalled()
    expect(upsertPreset).not.toHaveBeenCalled()
    expect(deleteManyPresets).not.toHaveBeenCalled()
    expect(deleteManyEntries).not.toHaveBeenCalled()
    expect(updateEntry).not.toHaveBeenCalled()
  })

  it('never names a session or user outside the caller and the resolved partner', async () => {
    signedIn()
    mockSaveLookups()
    echoCreate()

    await POST(postRequest({ sessionId: 's1', name: 'Push Day', partnerId: 'u9', userId: 'u9' }))

    const wheres = findFirstSession.mock.calls.map((call) => (call[0] as any)?.where)
    expect(wheres.length).toBeGreaterThan(0)
    for (const where of wheres) {
      if ('userId' in where) expect([CALLER, PARTNER]).toContain(where.userId)
    }
    for (const entry of writtenEntries()) {
      expect([CALLER, PARTNER]).toContain(entry.userId)
    }
  })
})

describe('GET /api/coop-presets', () => {
  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET()

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(prismaCalls()).toBe(0)
  })

  it('returns an empty list when no partnership is accepted', async () => {
    signedIn()
    findFirstPartnership.mockResolvedValue(null)

    const res = await GET()

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual([])
    expect(findManyPresets).not.toHaveBeenCalled()
  })

  it('lists the accepted pair presets', async () => {
    signedIn()

    await GET()

    expect(findManyPresets).toHaveBeenCalledWith({
      where: {
        OR: [
          { userAId: CALLER, userBId: PARTNER },
          { userAId: PARTNER, userBId: CALLER },
        ],
      },
      include: { entries: true },
      orderBy: { updatedAt: 'desc' },
    })
  })

  it('returns 200 with the presets', async () => {
    signedIn()
    const presets = [{ id: 'cp1', name: 'Push Day', entries: [] }]
    findManyPresets.mockResolvedValue(presets as never)

    const res = await GET()

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual(presets)
  })
})

describe('POST /api/coop-presets — source and contract', () => {
  it('puts dynamic on line 1', () => {
    expect(routeSource.split('\n')[0]).toBe("export const dynamic = 'force-dynamic'")
  })

  it('carries the openapi entries', () => {
    const pathItem = openapi.paths['/api/coop-presets']

    expect(pathItem.get.operationId).toBe('listCoopPresets')
    expect(pathItem.post.operationId).toBe('createCoopPreset')
    expect(Object.keys(pathItem.get.responses).sort()).toEqual(['200', '401'])
    expect(Object.keys(pathItem.post.responses).sort()).toEqual(['201', '400', '401', '404'])
    expect(pathItem.get.security).toEqual([{ bearerAuth: [] }])
    expect(pathItem.post.security).toEqual([{ bearerAuth: [] }])
  })
})
