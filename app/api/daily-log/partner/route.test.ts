import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn(), findUnique: vi.fn() },
    dailyLog: { findUnique: vi.fn(), upsert: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    foodEntry: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), upsert: vi.fn() },
    user: { findUnique: vi.fn() },
    userSettings: { findUnique: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { calcTargets } from '@/lib/nutrition'
import { GET } from './route'

const authMock = vi.mocked(auth)
const findFirstPartnership = vi.mocked(prisma.partnership.findFirst)
const findUniquePartnership = vi.mocked(prisma.partnership.findUnique)
const findUniqueLog = vi.mocked(prisma.dailyLog.findUnique)
const upsertLog = vi.mocked(prisma.dailyLog.upsert)
const createLog = vi.mocked(prisma.dailyLog.create)
const updateLog = vi.mocked(prisma.dailyLog.update)
const deleteLog = vi.mocked(prisma.dailyLog.delete)
const createEntry = vi.mocked(prisma.foodEntry.create)
const updateEntry = vi.mocked(prisma.foodEntry.update)
const deleteEntry = vi.mocked(prisma.foodEntry.delete)
const upsertEntry = vi.mocked(prisma.foodEntry.upsert)
const findUniqueUser = vi.mocked(prisma.user.findUnique)
const findUniqueSettings = vi.mocked(prisma.userSettings.findUnique)

const CALLER = 'u1'
const PARTNER = 'u2'
const THIRD = 'u3'
const DATE = '2026-01-01'
const DAY = new Date('2026-01-01T00:00:00.000Z')

const INCLUDE = { entries: { include: { food: true }, orderBy: { order: 'asc' } } }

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

function getRequest(query = `?date=${DATE}`): NextRequest {
  return new NextRequest(`http://localhost/api/daily-log/partner${query}`, { method: 'GET' })
}

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

// The partner targets projection: calcTargets minus maintenance, which the route must not ship.
function withoutMaintenance(targets: ReturnType<typeof calcTargets>) {
  return {
    calorieMax: targets.calorieMax,
    proteinTarget: targets.proteinTarget,
    proteinMin: targets.proteinMin,
    fatMin: targets.fatMin,
    carbTarget: targets.carbTarget,
    cutDeficit: targets.cutDeficit,
  }
}

function food(owner: string | null) {
  return {
    id: 'f1',
    name: 'Oats',
    amountG: 100,
    cal: 380,
    fatG: 7,
    carbG: 60,
    proteinG: 13,
    typicalG: 40,
    isCustom: false,
    userId: owner,
    presets: null,
  }
}

function entry(owner: string | null) {
  return {
    id: 'fe1',
    dailyLogId: 'l2',
    foodId: 'f1',
    multiplier: 1,
    amountG: 100,
    order: 0,
    coopGroupId: null,
    food: food(owner),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  findFirstPartnership.mockResolvedValue(null)
  findUniquePartnership.mockResolvedValue(null)
  findUniqueLog.mockResolvedValue(null)
  findUniqueUser.mockResolvedValue({ name: 'Wife' } as never)
  findUniqueSettings.mockResolvedValue(null)
})

// The route resolves the partner through acceptedPartnerId (findFirst) and the targets helper
// re-checks the same pair through getPartnership (findUnique), so both mocks carry the row.
function partnershipRow(status: 'accepted' | 'pending' | 'declined' = 'accepted') {
  findFirstPartnership.mockResolvedValue(partnership({ status }))
  findUniquePartnership.mockResolvedValue(partnership({ status }))
}

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/daily-log/partner — auth', () => {
  it('returns 401 without a session and queries nothing', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await GET(getRequest())

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(findUniqueLog).not.toHaveBeenCalled()
    expect(findUniqueUser).not.toHaveBeenCalled()
  })
})

describe('GET /api/daily-log/partner — no accepted partnership', () => {
  it('returns an empty body without an accepted partnership', async () => {
    signedIn()

    const res = await GET(getRequest())

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ partnerName: null, entries: [], targets: null })
    expect(findUniqueUser).not.toHaveBeenCalled()
    expect(findUniqueLog).not.toHaveBeenCalled()
    expect(findUniqueSettings).not.toHaveBeenCalled()
  })
})

describe('GET /api/daily-log/partner — the partner day', () => {
  beforeEach(() => {
    signedIn()
    partnershipRow()
  })

  it('returns an empty entry list for a missing day', async () => {
    const res = await GET(getRequest())

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ partnerName: 'Wife', entries: [], targets: null })
    expect(upsertLog).not.toHaveBeenCalled()
  })

  it('reads the partner day on userId_date', async () => {
    await GET(getRequest())

    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: PARTNER, date: DAY } },
      include: INCLUDE,
    })
  })

  it('reads the partner name once with select name', async () => {
    await GET(getRequest())

    expect(findUniqueUser).toHaveBeenCalledTimes(1)
    expect(findUniqueUser).toHaveBeenCalledWith({
      where: { id: PARTNER },
      select: { name: true },
    })
  })

  it('carries exactly partnerName, entries and targets', async () => {
    findUniqueLog.mockResolvedValue({ id: 'l2', userId: PARTNER, date: DAY, entries: [] } as never)

    const res = await GET(getRequest())

    expect(Object.keys(await res.json()).sort()).toEqual(['entries', 'partnerName', 'targets'])
  })

  it('ignores a partnerId query param', async () => {
    await GET(getRequest(`?date=${DATE}&partnerId=${THIRD}`))

    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: PARTNER, date: DAY } },
      include: INCLUDE,
    })
  })

  it('writes no row', async () => {
    findUniqueLog.mockResolvedValue({ id: 'l2', userId: PARTNER, date: DAY, entries: [] } as never)

    await GET(getRequest())

    for (const write of [
      upsertLog,
      createLog,
      updateLog,
      deleteLog,
      createEntry,
      updateEntry,
      deleteEntry,
      upsertEntry,
    ]) {
      expect(write).not.toHaveBeenCalled()
    }
  })
})

describe('GET /api/daily-log/partner — the partner targets', () => {
  const partnerSettings = {
    id: 's2',
    userId: PARTNER,
    weightLb: 140,
    mode: 'bulk',
    cutDeficit: 250,
    bulkSurplus: 300,
    calMultiplier: 12,
    proteinMultiplier: 1,
    proteinMinMultiplier: 0.7,
    fatMinMultiplier: 0.3,
    sex: 'female',
  }

  beforeEach(() => {
    signedIn()
    partnershipRow()
  })

  it('projects the partner own settings through calcTargets', async () => {
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    const res = await GET(getRequest())

    expect((await res.json()).targets).toEqual(withoutMaintenance(calcTargets(partnerSettings)))
  })

  it('carries no maintenance key, which would invert to the partner weight', async () => {
    // maintenance = weightLb * calMultiplier * sexFactor, so at the default multiplier the caller
    // could divide it back out to the partner's body weight. Neither card reads it.
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    const body = await (await GET(getRequest())).json()

    expect(body.targets).not.toHaveProperty('maintenance')
    expect(Object.keys(body.targets).sort()).toEqual([
      'calorieMax',
      'carbTarget',
      'cutDeficit',
      'fatMin',
      'proteinMin',
      'proteinTarget',
    ])
  })

  it('carries the partner cutDeficit in the targets body', async () => {
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    const body = await (await GET(getRequest())).json()

    expect(body.targets.cutDeficit).toBe(250)
  })

  it('reads the settings row keyed on the partner id, never the caller id', async () => {
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    await GET(getRequest())

    expect(findUniqueSettings).toHaveBeenCalledTimes(1)
    expect(findUniqueSettings).toHaveBeenCalledWith({ where: { userId: PARTNER } })
  })

  it('returns null targets when the partner has no settings row', async () => {
    findUniqueSettings.mockResolvedValue(null)

    const res = await GET(getRequest())

    expect((await res.json()).targets).toBeNull()
  })

  it('returns null targets while the partnership is pending and reads no settings', async () => {
    partnershipRow('pending')
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    const res = await GET(getRequest())

    expect((await res.json()).targets).toBeNull()
    expect(findUniqueSettings).not.toHaveBeenCalled()
  })

  it('returns null targets when the partnership is declined and reads no settings', async () => {
    partnershipRow('declined')
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    const res = await GET(getRequest())

    expect((await res.json()).targets).toBeNull()
    expect(findUniqueSettings).not.toHaveBeenCalled()
  })

  it('returns null targets when the partnership is revoked and reads no settings', async () => {
    // Revoked means the row is gone, so both partnership lookups find nothing.
    findFirstPartnership.mockResolvedValue(null)
    findUniquePartnership.mockResolvedValue(null)
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    const res = await GET(getRequest())

    expect((await res.json()).targets).toBeNull()
    expect(findUniqueSettings).not.toHaveBeenCalled()
  })

  it('keeps partnerName and entries alongside the targets', async () => {
    findUniqueLog.mockResolvedValue({ id: 'l2', entries: [entry(PARTNER)] } as never)
    findUniqueSettings.mockResolvedValue(partnerSettings as never)

    const body = await (await GET(getRequest())).json()

    expect(body.partnerName).toBe('Wife')
    expect(body.entries).toHaveLength(1)
    expect(body.targets.calorieMax).toBeCloseTo(1812, 6)
  })
})

describe('GET /api/daily-log/partner — redaction', () => {
  beforeEach(() => {
    signedIn()
    partnershipRow()
  })

  it("redacts a third user's food owner", async () => {
    findUniqueLog.mockResolvedValue({ id: 'l2', entries: [entry(THIRD)] } as never)

    const res = await GET(getRequest())
    const body = await res.json()

    expect(body.entries[0].food.userId).toBeNull()
    expect(body.entries[0].food.name).toBe('Oats')
    expect(body.entries[0].food.cal).toBe(380)
    expect(body.entries[0].food.proteinG).toBe(13)
  })

  it("keeps the partner's own food owner", async () => {
    findUniqueLog.mockResolvedValue({ id: 'l2', entries: [entry(PARTNER)] } as never)

    const res = await GET(getRequest())
    const body = await res.json()

    expect(body.entries[0].food.userId).toBe(PARTNER)
  })
})

describe('GET /api/daily-log/partner — the date param', () => {
  beforeEach(() => {
    signedIn()
    partnershipRow()
  })

  it('defaults the date to today in UTC', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-31T12:00:00.000Z'))

    await GET(getRequest(''))

    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: PARTNER, date: new Date('2026-12-31T00:00:00.000Z') } },
      include: INCLUDE,
    })
  })

  it('builds a UTC midnight from a present date param', async () => {
    await GET(getRequest('?date=2026-03-04'))

    expect(findUniqueLog).toHaveBeenCalledWith({
      where: { userId_date: { userId: PARTNER, date: new Date('2026-03-04T00:00:00.000Z') } },
      include: INCLUDE,
    })
  })
})

describe('GET /api/daily-log/partner — an invalid date', () => {
  beforeEach(() => {
    signedIn()
    partnershipRow()
  })

  it('returns 400 for a malformed date and queries nothing', async () => {
    const res = await GET(getRequest('?date=garbage'))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Invalid date' })
    expect(findFirstPartnership).not.toHaveBeenCalled()
    expect(findUniqueLog).not.toHaveBeenCalled()
    expect(findUniqueUser).not.toHaveBeenCalled()
  })

  it('returns 400 for an empty date param', async () => {
    const res = await GET(getRequest('?date='))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Invalid date' })
    expect(findUniqueLog).not.toHaveBeenCalled()
  })

  it('returns 400 for a date the calendar does not have', async () => {
    const res = await GET(getRequest('?date=2026-13-45'))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Invalid date' })
    expect(findUniqueLog).not.toHaveBeenCalled()
  })

  // new Date('2026-02-30T00:00:00.000Z') rolls over to 2026-03-02 instead of NaN, so the pattern
  // and the NaN check both pass and the route would answer with another day's entries.
  it.each(['2026-02-30', '2026-04-31'])('returns 400 for %s', async (day) => {
    const res = await GET(getRequest(`?date=${day}`))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Invalid date' })
    expect(findUniqueLog).not.toHaveBeenCalled()
    expect(findUniqueUser).not.toHaveBeenCalled()
  })
})

describe('GET /api/daily-log/partner — source', () => {
  it('puts dynamic on line 1', () => {
    const source = readFileSync(new URL('./route.ts', import.meta.url), 'utf8')

    expect(source.split('\n')[0]).toBe("export const dynamic = 'force-dynamic'")
  })
})
