import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    workoutSession: { findFirst: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { GET } from './route'

const authMock = vi.mocked(auth)
const findFirstSession = vi.mocked(prisma.workoutSession.findFirst)

const CALLER = 'u1'
const OTHER = 'u2'

function signedIn() {
  authMock.mockResolvedValue({ user: { id: CALLER } } as never)
}

function signedOut() {
  authMock.mockResolvedValue(null as never)
}

const ACTIVE_SESSION = {
  id: 's1',
  userId: CALLER,
  name: 'Push Day',
  startedAt: new Date('2026-06-03T17:00:00.000Z'),
  finishedAt: null,
  durationSec: null,
  notes: null,
  templateId: null,
  coopSessionId: null,
  template: null,
  setLogs: [
    {
      id: 'l1',
      sessionId: 's1',
      exerciseId: 'e1',
      order: 0,
      setNumber: 1,
      weight: 135,
      reps: 8,
      completed: false,
      rpe: null,
      coopSetId: null,
      exercise: { id: 'e1', name: 'Bench Press' },
    },
  ],
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/sessions/active', () => {
  it('returns 401 and reads no row when there is no session user', async () => {
    signedOut()

    const res = await GET()

    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(findFirstSession).not.toHaveBeenCalled()
  })

  it('returns a null body when the caller has no unfinished session', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(null)

    const res = await GET()

    expect(res.status).toBe(200)
    expect(await res.json()).toBeNull()
    expect(findFirstSession).toHaveBeenCalledTimes(1)
  })

  it('returns the active session with its setLogs', async () => {
    signedIn()
    findFirstSession.mockResolvedValue(ACTIVE_SESSION as never)

    const res = await GET()

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.id).toBe('s1')
    expect(body.setLogs).toHaveLength(1)
    expect(body.setLogs[0].exercise.name).toBe('Bench Press')
    expect(findFirstSession).toHaveBeenCalledWith({
      where: { userId: CALLER, finishedAt: null },
      include: {
        setLogs: {
          include: { exercise: true },
          orderBy: [{ order: 'asc' }, { setNumber: 'asc' }],
        },
        template: true,
      },
      orderBy: { startedAt: 'desc' },
    })
  })

  it("does not return another user's unfinished session", async () => {
    signedIn()
    // The scoped query finds nothing for the caller, so the other user's open row never surfaces.
    findFirstSession.mockResolvedValue(null)

    const res = await GET()

    const where = findFirstSession.mock.calls[0][0]?.where
    expect(where).toEqual({ userId: CALLER, finishedAt: null })
    expect(where?.userId).not.toBe(OTHER)
    expect(res.status).toBe(200)
    expect(await res.json()).toBeNull()
  })
})
