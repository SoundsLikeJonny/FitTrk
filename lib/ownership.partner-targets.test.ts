import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Partnership } from '@prisma/client'

vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn(), findFirst: vi.fn() },
    userSettings: { findUnique: vi.fn() },
  },
}))

import { prisma } from '@/lib/db'
import { calcTargets } from '@/lib/nutrition'
import { partnerTargetsFor } from '@/lib/ownership'

const findPartnership = vi.mocked(prisma.partnership.findUnique)
const findSettings = vi.mocked(prisma.userSettings.findUnique)

const CALLER = 'a'
const PARTNER = 'b'

/** The partner's own row. Different from the caller's on every column that moves a target. */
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

/** The caller's row. A helper that leaked these numbers would answer 1730, not the partner's. */
const callerSettings = {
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
  sex: 'male',
}

// The partner targets projection: calcTargets minus maintenance, which the helper must not return.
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

function row(overrides: Partial<Partnership> = {}): Partnership {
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

beforeEach(() => {
  vi.clearAllMocks()
  findPartnership.mockResolvedValue(null)
  findSettings.mockResolvedValue(null)
})

describe('partnerTargetsFor — accepted partnership', () => {
  it('projects the partner own settings through calcTargets', async () => {
    findPartnership.mockResolvedValue(row())
    findSettings.mockResolvedValue(partnerSettings as never)

    await expect(partnerTargetsFor(CALLER, PARTNER)).resolves.toEqual(
      withoutMaintenance(calcTargets(partnerSettings))
    )
  })

  it('carries no maintenance key, which would invert to the partner weight', async () => {
    // maintenance = weightLb * calMultiplier * sexFactor, so at the default multiplier the caller
    // could divide it back out to the partner's body weight. Neither card reads it.
    findPartnership.mockResolvedValue(row())
    findSettings.mockResolvedValue(partnerSettings as never)

    const targets = await partnerTargetsFor(CALLER, PARTNER)

    expect(targets).not.toHaveProperty('maintenance')
    expect(Object.keys(targets ?? {}).sort()).toEqual([
      'calorieMax',
      'carbTarget',
      'cutDeficit',
      'fatMin',
      'proteinMin',
      'proteinTarget',
    ])
  })

  it('carries the partner cutDeficit so the calorie bar can place its ideal marker', async () => {
    findPartnership.mockResolvedValue(row())
    findSettings.mockResolvedValue(partnerSettings as never)

    const targets = await partnerTargetsFor(CALLER, PARTNER)

    expect(targets?.cutDeficit).toBe(partnerSettings.cutDeficit)
    expect(targets?.cutDeficit).toBe(250)
  })

  it('reads the settings row keyed on the partner id, never the caller id', async () => {
    findPartnership.mockResolvedValue(row())
    findSettings.mockResolvedValue(partnerSettings as never)

    await partnerTargetsFor(CALLER, PARTNER)

    expect(findSettings).toHaveBeenCalledTimes(1)
    expect(findSettings).toHaveBeenCalledWith({ where: { userId: PARTNER } })
  })

  it('answers the partner numbers, not the caller numbers', async () => {
    findPartnership.mockResolvedValue(row())
    findSettings.mockResolvedValue(partnerSettings as never)

    const targets = await partnerTargetsFor(CALLER, PARTNER)

    // 140 lb, bulk, female: 140 * 12 * 0.9 + 300 = 1812. The caller's own row answers 1730.
    expect(targets?.calorieMax).toBeCloseTo(1812, 6)
    expect(targets?.calorieMax).not.toBeCloseTo(calcTargets(callerSettings).calorieMax, 6)
  })

  it('resolves the pair in canonical order whichever side the caller is', async () => {
    findPartnership.mockResolvedValue(row())
    findSettings.mockResolvedValue(partnerSettings as never)

    await partnerTargetsFor(PARTNER, CALLER)

    expect(findPartnership).toHaveBeenCalledWith({
      where: { userAId_userBId: { userAId: CALLER, userBId: PARTNER } },
    })
    expect(findSettings).toHaveBeenCalledWith({ where: { userId: CALLER } })
  })

  it('returns null when the partner has no settings row', async () => {
    findPartnership.mockResolvedValue(row())
    findSettings.mockResolvedValue(null)

    await expect(partnerTargetsFor(CALLER, PARTNER)).resolves.toBeNull()
  })
})

describe('partnerTargetsFor — a partnership that grants no read', () => {
  it.each(['pending', 'declined'] as const)('returns null for a %s row', async (status) => {
    findPartnership.mockResolvedValue(row({ status }))
    findSettings.mockResolvedValue(partnerSettings as never)

    await expect(partnerTargetsFor(CALLER, PARTNER)).resolves.toBeNull()
    expect(findSettings).not.toHaveBeenCalled()
  })

  it('returns null for a revoked partnership and reads no settings', async () => {
    // Revoked means the row is gone: the delete path removed it.
    findPartnership.mockResolvedValue(null)
    findSettings.mockResolvedValue(partnerSettings as never)

    await expect(partnerTargetsFor(CALLER, PARTNER)).resolves.toBeNull()
    expect(findSettings).not.toHaveBeenCalled()
  })

  it('returns null when no partnership row ever existed', async () => {
    findPartnership.mockResolvedValue(null)

    await expect(partnerTargetsFor(CALLER, PARTNER)).resolves.toBeNull()
    expect(findSettings).not.toHaveBeenCalled()
  })

  it('returns null for the caller own id without querying', async () => {
    await expect(partnerTargetsFor(CALLER, CALLER)).resolves.toBeNull()
    expect(findPartnership).not.toHaveBeenCalled()
    expect(findSettings).not.toHaveBeenCalled()
  })
})
