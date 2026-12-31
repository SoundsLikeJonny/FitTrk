import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { NextRequest } from 'next/server'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    userSettings: { findUnique: vi.fn(), create: vi.fn(), upsert: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET, PUT } from './route'

const authMock = vi.mocked(auth)
const findUnique = vi.mocked(prisma.userSettings.findUnique)
const create = vi.mocked(prisma.userSettings.create)
const upsert = vi.mocked(prisma.userSettings.upsert)

const CALLER = 'u1'

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    userId: CALLER,
    weightLb: 165,
    mode: 'cut',
    cutDeficit: 250,
    bulkSurplus: 250,
    calMultiplier: 12,
    proteinMultiplier: 1,
    proteinMinMultiplier: 0.7,
    fatMinMultiplier: 0.3,
    weightUnit: 'lb',
    restTimerDefault: 90,
    sex: 'male',
    ...overrides,
  }
}

function putRequest(body?: unknown): NextRequest {
  return new NextRequest('http://localhost/api/settings', {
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
  upsert.mockResolvedValue(makeRow() as never)
})

describe('PUT /api/settings — sex', () => {
  it('persists female in both the update and create payloads', async () => {
    signedIn()

    const res = await PUT(putRequest({ sex: 'female' }))

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userId: CALLER },
      update: { sex: 'female' },
      create: { sex: 'female', userId: CALLER },
    })
  })

  it('persists male', async () => {
    signedIn()

    const res = await PUT(putRequest({ sex: 'male' }))

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userId: CALLER },
      update: { sex: 'male' },
      create: { sex: 'male', userId: CALLER },
    })
  })

  it.each([
    ['other', { sex: 'other' }],
    ['empty string', { sex: '' }],
    ['number', { sex: 1 }],
  ])('rejects %s with 400 and writes nothing', async (_label, body) => {
    signedIn()

    const res = await PUT(putRequest(body))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'sex must be male or female' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('treats sex null as absent and sends no sex key', async () => {
    signedIn()

    const res = await PUT(putRequest({ sex: null }))

    expect(res.status).toBe(200)
    const payload = upsert.mock.calls[0][0] as { update: Record<string, unknown> }
    expect('sex' in payload.update).toBe(false)
  })

  it('leaves sex untouched when the body omits it', async () => {
    signedIn()

    const res = await PUT(putRequest({ weightLb: 170 }))

    expect(res.status).toBe(200)
    const payload = upsert.mock.calls[0][0] as { update: Record<string, unknown> }
    expect(payload.update.weightLb).toBe(170)
    expect('sex' in payload.update).toBe(false)
  })
})

describe('PUT /api/settings — auth and scope', () => {
  it('returns 401 and makes no Prisma call without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await PUT(putRequest({ sex: 'female' }))

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('scopes the upsert to the caller id', async () => {
    signedIn()

    await PUT(putRequest({ sex: 'female' }))

    const payload = upsert.mock.calls[0][0] as { where: { userId: string }; create: { userId: string } }
    expect(payload.where).toEqual({ userId: CALLER })
    expect(payload.create.userId).toBe(CALLER)
  })
})

describe('GET /api/settings', () => {
  it('returns the existing row including sex without writing', async () => {
    signedIn()
    findUnique.mockResolvedValue(makeRow({ sex: 'female' }) as never)

    const res = await GET()

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({ userId: CALLER, sex: 'female' })
    expect(findUnique).toHaveBeenCalledWith({ where: { userId: CALLER } })
    expect(upsert).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it('creates the row scoped to the caller when it is absent and returns it', async () => {
    signedIn()
    findUnique.mockResolvedValue(null)
    create.mockResolvedValue(makeRow() as never)

    const res = await GET()

    expect(res.status).toBe(200)
    expect(findUnique).toHaveBeenCalledWith({ where: { userId: CALLER } })
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith({ data: { userId: CALLER } })
    expect(upsert).not.toHaveBeenCalled()
    await expect(res.json()).resolves.toMatchObject({ userId: CALLER, sex: 'male' })
  })

  it('returns 401 without a session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET()

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findUnique).not.toHaveBeenCalled()
  })
})

describe('openapi.json /api/settings', () => {
  const spec = JSON.parse(
    readFileSync(new URL('../../../openapi.json', import.meta.url), 'utf8')
  ) as {
    paths: Record<
      string,
      {
        get: { 'x-observed': { schema: { properties: Record<string, unknown> } } }
        put: { requestBody: { content: { 'application/json': { schema: { properties: Record<string, unknown> } } } } }
      }
    >
  }

  it('documents sex with an enum on the PUT request body', () => {
    const properties = spec.paths['/api/settings'].put.requestBody.content['application/json'].schema.properties

    expect(properties.sex).toEqual({ type: 'string', enum: ['male', 'female'] })
  })

  it('documents sex on the GET observed response', () => {
    const properties = spec.paths['/api/settings'].get['x-observed'].schema.properties

    expect(properties.sex).toEqual({ type: 'string' })
  })
})
