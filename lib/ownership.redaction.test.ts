import { describe, expect, it } from 'vitest'

import { redactForeignFoodOwner, redactForeignFoodOwners } from '@/lib/ownership'

// T18. Kept out of lib/ownership.test.ts on purpose: that file is checksum-pinned by T3's AC16
// (lib/ownership.pinned.test.ts) and must stay byte-identical.

describe('redactForeignFoodOwner', () => {
  const food = { id: 'f1', name: 'Oats', cal: 380, userId: 'u9' as string | null }

  it('strips the owner id from a food the caller may no longer read', () => {
    expect(redactForeignFoodOwner(food, 'u1', null)).toEqual({
      id: 'f1',
      name: 'Oats',
      cal: 380,
      userId: null,
    })
  })

  it('leaves the caller own food untouched', () => {
    const own = { ...food, userId: 'u1' }
    expect(redactForeignFoodOwner(own, 'u1', null)).toBe(own)
  })

  it('leaves a shared starter food untouched', () => {
    const starter = { ...food, userId: null }
    expect(redactForeignFoodOwner(starter, 'u1', null)).toBe(starter)
  })

  it('leaves the accepted partner food untouched', () => {
    const partnerFood = { ...food, userId: 'u2' }
    expect(redactForeignFoodOwner(partnerFood, 'u1', 'u2')).toBe(partnerFood)
  })

  it('does not mutate the row it redacts', () => {
    const original = { ...food }
    redactForeignFoodOwner(original, 'u1', null)
    expect(original.userId).toBe('u9')
  })
})

describe('redactForeignFoodOwners', () => {
  it('redacts only the entries whose food belongs to a third user', () => {
    const log = {
      id: 'l1',
      entries: [
        { id: 'e1', coopGroupId: 'g1', food: { id: 'f1', name: 'Mine', userId: 'u1' } },
        { id: 'e2', coopGroupId: 'g1', food: { id: 'f2', name: 'Partner', userId: 'u2' } },
        { id: 'e3', coopGroupId: 'g2', food: { id: 'f3', name: 'Ex', userId: 'u9' } },
      ],
    }

    const out = redactForeignFoodOwners(log, 'u1', 'u2')

    expect(out.entries?.map((e) => e.food?.userId)).toEqual(['u1', 'u2', null])
    expect(out.entries?.map((e) => e.id)).toEqual(['e1', 'e2', 'e3'])
    expect(out.entries?.map((e) => e.coopGroupId)).toEqual(['g1', 'g1', 'g2'])
    expect(out.entries?.[2].food?.name).toBe('Ex')
    expect(out.id).toBe('l1')
  })

  it('returns a log with no entries unchanged', () => {
    const log = { id: 'l1' }
    expect(redactForeignFoodOwners(log, 'u1', null)).toBe(log)
  })

  it('returns an empty entry list unchanged', () => {
    const log = { id: 'l1', entries: [] as { food?: { userId: string | null } | null }[] }
    expect(redactForeignFoodOwners(log, 'u1', null).entries).toEqual([])
  })

  it('leaves an entry with no food alone', () => {
    const log = { id: 'l1', entries: [{ id: 'e1', food: null }] }
    expect(redactForeignFoodOwners(log, 'u1', null).entries).toEqual([{ id: 'e1', food: null }])
  })
})
