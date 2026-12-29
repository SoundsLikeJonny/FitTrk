import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'

vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn(), findFirst: vi.fn() },
    exercise: { count: vi.fn() },
  },
}))

import { prisma } from '@/lib/db'
import {
  exercisesUsable,
  notFound,
  sharedReadOnly,
  usableBy,
  writeGuard,
} from '@/lib/ownership'

const count = vi.mocked(prisma.exercise.count)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('usableBy', () => {
  it('matches shared starter rows plus the caller own rows', () => {
    expect(usableBy('u1')).toEqual({ OR: [{ userId: null, isCustom: false }, { userId: 'u1' }] })
  })
})

describe('notFound', () => {
  it('is a 404 with the Not found body', async () => {
    const response = notFound()
    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toEqual({ error: 'Not found' })
  })
})

describe('sharedReadOnly', () => {
  it('is a 403 explaining shared foods are read-only', async () => {
    const response = sharedReadOnly('food')
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({
      error: "Shared starter foods can't be edited or deleted. Add your own instead.",
    })
  })

  it('is a 403 explaining shared exercises are read-only', async () => {
    const response = sharedReadOnly('exercise')
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({
      error: "Shared starter exercises can't be edited or deleted. Add your own instead.",
    })
  })
})

describe('writeGuard', () => {
  it('404s a missing row', () => {
    expect(writeGuard(null, 'u1', 'food')?.status).toBe(404)
  })

  it('403s a shared starter row', () => {
    expect(writeGuard({ userId: null }, 'u1', 'food')?.status).toBe(403)
  })

  it('404s another user row', () => {
    expect(writeGuard({ userId: 'u2' }, 'u1', 'food')?.status).toBe(404)
  })

  it('allows the caller own row', () => {
    expect(writeGuard({ userId: 'u1' }, 'u1', 'food')).toBeNull()
  })

  it('stays synchronous', () => {
    const response = writeGuard({ userId: 'u2' }, 'u1', 'food')
    expect(response).toBeInstanceOf(NextResponse)
    expect(response).not.toBeInstanceOf(Promise)
  })
})

describe('exercisesUsable', () => {
  it('accepts an empty list without querying', async () => {
    await expect(exercisesUsable([], 'u1')).resolves.toBe(true)
    expect(count).not.toHaveBeenCalled()
  })

  it('counts unique ids through usableBy', async () => {
    count.mockResolvedValue(1)
    await expect(exercisesUsable(['e1', 'e1'], 'u1')).resolves.toBe(true)
    expect(count).toHaveBeenCalledWith({ where: { id: { in: ['e1'] }, ...usableBy('u1') } })
  })

  it('rejects a non-string id without querying', async () => {
    await expect(exercisesUsable([1], 'u1')).resolves.toBe(false)
    expect(count).not.toHaveBeenCalled()
  })
})
