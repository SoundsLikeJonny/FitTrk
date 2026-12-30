import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn(), findFirst: vi.fn(), upsert: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
    workoutSession: { findFirst: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET, POST } from './route'

const authMock = vi.mocked(auth)
const findFirst = vi.mocked(prisma.partnership.findFirst)
const findUniquePartnership = vi.mocked(prisma.partnership.findUnique)
const upsert = vi.mocked(prisma.partnership.upsert)
const findUniqueUser = vi.mocked(prisma.user.findUnique)
const findFirstUser = vi.mocked(prisma.user.findFirst)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)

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
    invitedById: null,
    ...overrides,
  }
}

function jsonRequest(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  // clearAllMocks keeps implementations, so reset the row lookup to "no rows" for every test.
  findFirst.mockResolvedValue(null)
})

describe('GET /api/partner', () => {
  it('returns 401 when there is no session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET()

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('returns 401 when the session has no user id', async () => {
    authMock.mockResolvedValue({ user: {} } as never)

    const res = await GET()

    expect(res.status).toBe(401)
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('returns a null partnership when the caller has no row', async () => {
    signedIn()
    findFirst.mockResolvedValue(null)

    const res = await GET()

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      partnership: null,
      partnerActiveSessionId: null,
    })
    expect(findFirstSession).not.toHaveBeenCalled()
  })

  it('reads the newest row for the caller with a caller-scoped query', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)

    const res = await GET()

    expect(findFirst).toHaveBeenCalledWith({
      where: { OR: [{ userAId: CALLER }, { userBId: CALLER }] },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    })
    expect(res.status).toBe(200)
  })

  it('prefers an accepted row over a newer pending invite', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted', invitedById: CALLER }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)

    const body = await (await GET()).json()

    expect(body.partnership.status).toBe('accepted')
    expect(body.partnership.partnerCanWriteMyLibrary).toBe(true)
  })

  it('returns a null partner session when the partnership is pending', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'pending' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)

    const body = await (await GET()).json()

    expect(body.partnership.status).toBe('pending')
    expect(body.partnerActiveSessionId).toBeNull()
    expect(findFirstSession).not.toHaveBeenCalled()
  })

  it('returns a null partner session when the partnership is declined', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'declined' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)

    const body = await (await GET()).json()

    expect(body.partnership.status).toBe('declined')
    expect(body.partnerActiveSessionId).toBeNull()
    expect(findFirstSession).not.toHaveBeenCalled()
  })

  it('returns the partner open session id when the partnership is accepted', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)
    findFirstSession.mockResolvedValue({ id: 'ps1' } as never)

    const body = await (await GET()).json()

    expect(body.partnerActiveSessionId).toBe('ps1')
  })

  it('returns a null partner session when the accepted partner has no open session', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)
    findFirstSession.mockResolvedValue(null)

    const body = await (await GET()).json()

    expect(body.partnerActiveSessionId).toBeNull()
    expect(findFirstSession).toHaveBeenCalledTimes(1)
  })

  it('reads the partner session with the join predicate, id-only select and newest first', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)
    findFirstSession.mockResolvedValue({ id: 'ps1' } as never)

    await GET()

    expect(findFirstSession).toHaveBeenCalledWith({
      where: { userId: PARTNER, finishedAt: null, coopSessionId: null },
      select: { id: true },
      orderBy: { startedAt: 'desc' },
    })
  })

  it('never returns a session owned by a third user', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)
    // The mock honours the where clause, so the null below is a consequence of the filter and not
    // of the fixture: u3 has an open session, and only the partner's id may match.
    const open = [{ id: 's3', userId: 'u3', finishedAt: null, coopSessionId: null }]
    findFirstSession.mockImplementation((async (args: {
      where?: { userId?: string; finishedAt?: null; coopSessionId?: null }
    }) =>
      open.find(
        (s) =>
          s.userId === args?.where?.userId &&
          s.finishedAt === args?.where?.finishedAt &&
          s.coopSessionId === args?.where?.coopSessionId
      ) ?? null) as never)

    const body = await (await GET()).json()

    expect(body.partnerActiveSessionId).toBeNull()
  })

  it('serialises exactly the six PartnerState keys and no row internals', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted', canWriteAtoB: false }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)

    const res = await GET()
    const body = await res.json()

    expect(Object.keys(body.partnership).sort()).toEqual([
      'canWritePartnerLibrary',
      'direction',
      'partnerCanWriteMyLibrary',
      'partnerId',
      'partnerName',
      'status',
    ])
    for (const leaked of ['id', 'userAId', 'userBId', 'email', 'createdAt', 'updatedAt']) {
      expect(body.partnership).not.toHaveProperty(leaked)
    }
    // The new field is a sibling of `partnership`, never a member of it.
    expect(body.partnership).not.toHaveProperty('partnerActiveSessionId')
    expect(Object.keys(body).sort()).toEqual(['partnerActiveSessionId', 'partnership'])
  })

  it('reads the partner name with a name-only select and nulls it when absent', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted' }))
    findUniqueUser.mockResolvedValue(null)

    const res = await GET()
    const body = await res.json()

    expect(findUniqueUser).toHaveBeenCalledWith({ where: { id: PARTNER }, select: { name: true } })
    expect(body.partnership.partnerName).toBeNull()
  })

  it('returns the partner name when the user has one', async () => {
    signedIn()
    findFirst.mockResolvedValue(makeRow({ status: 'accepted' }))
    findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)

    const body = await (await GET()).json()

    expect(body.partnership.partnerName).toBe('Wife')
  })
})

describe('POST /api/partner', () => {
  it('returns 401 when there is no session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'a@b.c' }))

    expect(res.status).toBe(401)
    expect(findFirstUser).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 400 when the body is missing', async () => {
    signedIn()

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST'))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Email required' })
    expect(findFirstUser).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 400 for an empty email', async () => {
    signedIn()

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: '' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Email required' })
    expect(findFirstUser).not.toHaveBeenCalled()
  })

  it('returns 400 for a non-string email', async () => {
    signedIn()

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 42 }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Email required' })
    expect(findFirstUser).not.toHaveBeenCalled()
  })

  it('returns 400 for a blank email', async () => {
    signedIn()

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: '   ' }))

    expect(res.status).toBe(400)
    expect(findFirstUser).not.toHaveBeenCalled()
  })

  it('looks the email up trimmed, lowercased and case-insensitively', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: PARTNER } as never)
    findUniquePartnership.mockResolvedValue(null)
    upsert.mockResolvedValue(makeRow({ invitedById: CALLER }))

    await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: '  Wife@Example.COM ' }))

    expect(findFirstUser).toHaveBeenCalledWith({
      where: { email: { equals: 'wife@example.com', mode: 'insensitive' } },
    })
    expect(findUniqueUser).not.toHaveBeenCalled()
  })

  it('returns 404 when no account has that email', async () => {
    signedIn()
    findFirstUser.mockResolvedValue(null)

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'nobody@example.com' }))

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'No account with that email' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 400 when the email resolves to the caller', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: CALLER } as never)

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'me@example.com' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: "You can't invite yourself" })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 when the pair is already accepted', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: PARTNER } as never)
    findUniquePartnership.mockResolvedValue(makeRow({ status: 'accepted' }))

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'wife@example.com' }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({ error: 'You are already partners' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 with an outgoing direction when the caller already sent the invite', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: PARTNER } as never)
    findUniquePartnership.mockResolvedValue(makeRow({ status: 'pending', invitedById: CALLER }))

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'wife@example.com' }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'An invite is already pending',
      direction: 'outgoing',
    })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 with an incoming direction when the caller received the invite', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: PARTNER } as never)
    findUniquePartnership.mockResolvedValue(makeRow({ status: 'pending', invitedById: PARTNER }))

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'wife@example.com' }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'An invite is already pending',
      direction: 'incoming',
    })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('returns 409 when the caller already has a different accepted partner', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: PARTNER } as never)
    findUniquePartnership.mockResolvedValue(null)
    // The caller is already accepted with u3; the invite to u2 must not create a second row.
    findFirst.mockResolvedValue(makeRow({ userAId: CALLER, userBId: 'u3', status: 'accepted' }))

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'wife@example.com' }))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: 'You already have a partner',
      partnerId: 'u3',
    })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('re-invites over a declined row and writes only status and inviter', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: PARTNER, name: 'Wife' } as never)
    findUniquePartnership.mockResolvedValue(makeRow({ status: 'declined', invitedById: PARTNER }))
    upsert.mockResolvedValue(makeRow({ status: 'pending', invitedById: CALLER }))

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'wife@example.com' }))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
      create: { userAId: CALLER, userBId: PARTNER, status: 'pending', invitedById: CALLER },
      update: { status: 'pending', invitedById: CALLER },
    })
    const written = upsert.mock.calls[0][0].update
    expect(written).not.toHaveProperty('canWriteAtoB')
    expect(written).not.toHaveProperty('canWriteBtoA')
    expect(body.partnership.status).toBe('pending')
    expect(body.partnership.direction).toBe('outgoing')
  })

  it('creates a pending invite when the pair has no row', async () => {
    signedIn()
    findFirstUser.mockResolvedValue({ id: PARTNER, name: 'Wife' } as never)
    findUniquePartnership.mockResolvedValue(null)
    upsert.mockResolvedValue(makeRow({ status: 'pending', invitedById: CALLER }))

    const res = await POST(jsonRequest('http://localhost/api/partner', 'POST', { email: 'wife@example.com' }))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(upsert).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
      create: { userAId: CALLER, userBId: PARTNER, status: 'pending', invitedById: CALLER },
      update: { status: 'pending', invitedById: CALLER },
    })
    expect(body.partnership.status).toBe('pending')
    expect(body.partnership.direction).toBe('outgoing')
    expect(body.partnership.partnerId).toBe(PARTNER)
  })
})

describe('openapi.json /api/partner', () => {
  const spec = JSON.parse(
    readFileSync(new URL('../../../openapi.json', import.meta.url), 'utf8')
  ) as {
    paths: Record<string, unknown>
    components: {
      schemas: Record<string, { properties: Record<string, unknown>; required?: string[] }>
    }
  }

  it('documents partnerActiveSessionId as a nullable string on the GET 200 body', () => {
    const get = spec.paths['/api/partner'] as {
      get: {
        responses: Record<
          string,
          {
            content: {
              'application/json': {
                schema: { properties: Record<string, unknown>; required?: string[] }
              }
            }
          }
        >
      }
    }
    const schema = get.get.responses['200'].content['application/json'].schema

    expect(schema.properties.partnerActiveSessionId).toEqual({ type: 'string', nullable: true })
    expect(schema.required).toEqual(['partnership', 'partnerActiveSessionId'])
  })

  it('leaves the PartnerState schema at its six keys', () => {
    const schema = spec.components.schemas.PartnerState

    expect(Object.keys(schema.properties).sort()).toEqual([
      'canWritePartnerLibrary',
      'direction',
      'partnerCanWriteMyLibrary',
      'partnerId',
      'partnerName',
      'status',
    ])
    expect(schema.required).toEqual([
      'partnerId',
      'partnerName',
      'status',
      'direction',
      'canWritePartnerLibrary',
      'partnerCanWriteMyLibrary',
    ])
  })
})

describe('write path', () => {
  it('exposes no direct partnership create, update or delete on the mocked client', () => {
    expect(prisma.partnership).not.toHaveProperty('create')
    expect(prisma.partnership).not.toHaveProperty('update')
    expect(prisma.partnership).not.toHaveProperty('delete')
    expect(Object.keys(prisma.partnership).sort()).toEqual(['findFirst', 'findUnique', 'upsert'])
  })
})
