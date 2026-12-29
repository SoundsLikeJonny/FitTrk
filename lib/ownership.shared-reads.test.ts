import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'

vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findFirst: vi.fn() },
    exercise: { count: vi.fn() },
  },
}))

import { usableBy } from '@/lib/ownership'
import { exercisesUsable } from '@/lib/ownership'
import { libraryOwner } from '@/lib/ownership'
import { writeGuard } from '@/lib/ownership'
import { prisma } from '@/lib/db'

const count = vi.mocked(prisma.exercise.count)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('usableBy with a partner', () => {
  it('adds the accepted partner as a third branch', () => {
    expect(usableBy('u1', 'u2')).toEqual({
      OR: [{ userId: null, isCustom: false }, { userId: 'u1' }, { userId: 'u2' }],
    })
  })

  it('stays synchronous', () => {
    const where = usableBy('u1', 'u2')
    expect(typeof where).toBe('object')
    expect(where).not.toBeInstanceOf(Promise)
  })
})

describe('usableBy without a usable partner', () => {
  const twoBranches = { OR: [{ userId: null, isCustom: false }, { userId: 'u1' }] }

  it('matches the two-branch shape when no partner id is passed', () => {
    expect(usableBy('u1')).toEqual(twoBranches)
  })

  it('matches the two-branch shape for a null partner id', () => {
    expect(usableBy('u1', null)).toEqual(twoBranches)
  })

  it('matches the two-branch shape for an empty partner id', () => {
    expect(usableBy('u1', '')).toEqual(twoBranches)
  })

  it('matches the two-branch shape when the partner id is the caller', () => {
    expect(usableBy('u1', 'u1')).toEqual(twoBranches)
  })
})

describe('exercisesUsable with a partner', () => {
  it('counts through the three-branch usableBy when a partner id is passed', async () => {
    count.mockResolvedValue(1)

    await expect(exercisesUsable(['e1'], 'u1', 'u2')).resolves.toBe(true)

    expect(count).toHaveBeenCalledWith({ where: { id: { in: ['e1'] }, ...usableBy('u1', 'u2') } })
  })

  it('counts through the two-branch usableBy when no partner id is passed', async () => {
    count.mockResolvedValue(1)

    await expect(exercisesUsable(['e1'], 'u1')).resolves.toBe(true)

    expect(count).toHaveBeenCalledWith({ where: { id: { in: ['e1'] }, ...usableBy('u1') } })
  })

  it('accepts an empty list with a partner id without querying', async () => {
    await expect(exercisesUsable([], 'u1', 'u2')).resolves.toBe(true)
    expect(count).not.toHaveBeenCalled()
  })
})

describe('libraryOwner', () => {
  it('tags a null owner as a starter row', () => {
    expect(libraryOwner({ userId: null }, 'u1')).toBe('starter')
  })

  it('tags the caller own row as mine', () => {
    expect(libraryOwner({ userId: 'u1' }, 'u1')).toBe('mine')
  })

  it('tags any other owner as the partner', () => {
    expect(libraryOwner({ userId: 'u2' }, 'u1')).toBe('partner')
  })
})

describe('writeGuard stays read-only for a partner row', () => {
  it('404s a partner row with a synchronous NextResponse', () => {
    const response = writeGuard({ userId: 'u2' }, 'u1', 'food')

    expect(response).toBeInstanceOf(NextResponse)
    expect(response).not.toBeInstanceOf(Promise)
    expect(response?.status).toBe(404)
  })

  it('403s a starter row', () => {
    expect(writeGuard({ userId: null }, 'u1', 'food')?.status).toBe(403)
  })
})
