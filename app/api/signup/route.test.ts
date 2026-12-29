import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/db', () => ({
  prisma: { user: { findUnique: vi.fn(), create: vi.fn() } },
}))
vi.mock('bcryptjs', () => ({ default: { hash: vi.fn(async () => 'hashed') } }))

import { prisma } from '@/lib/db'
import { POST } from './route'

const findUnique = vi.mocked(prisma.user.findUnique)
const create = vi.mocked(prisma.user.create)

function jsonRequest(body?: unknown): NextRequest {
  return new NextRequest('http://localhost/api/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  findUnique.mockResolvedValue(null)
  create.mockResolvedValue({ id: 'u1', email: 'wife@example.com', name: 'Wife' } as never)
})

describe('POST /api/signup', () => {
  it('returns 400 when the email or password is missing', async () => {
    const res = await POST(jsonRequest({ email: 'wife@example.com' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Email and password are required' })
    expect(create).not.toHaveBeenCalled()
  })

  it('stores the email trimmed and lowercased', async () => {
    await POST(jsonRequest({ email: '  Wife@Example.COM ', password: 'secret', name: 'Wife' }))

    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: 'wife@example.com' }),
      })
    )
  })

  it('checks for an existing account with the normalised email', async () => {
    await POST(jsonRequest({ email: '  Wife@Example.COM ', password: 'secret' }))

    expect(findUnique).toHaveBeenCalledWith({ where: { email: 'wife@example.com' } })
  })

  it('returns 409 when the normalised email already exists', async () => {
    findUnique.mockResolvedValue({ id: 'u9' } as never)

    const res = await POST(jsonRequest({ email: 'Wife@Example.COM', password: 'secret' }))

    expect(res.status).toBe(409)
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 500 when the write fails', async () => {
    create.mockRejectedValue(new Error('db down'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(jsonRequest({ email: 'wife@example.com', password: 'secret' }))

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toEqual({ error: 'Failed to create account' })
    consoleError.mockRestore()
  })

  it('returns 400 for a literal null body', async () => {
    const res = await POST(jsonRequest(null))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Email and password are required' })
    expect(create).not.toHaveBeenCalled()
  })

  it.each([
    ['a number', 123],
    ['an object', { $ne: null }],
    ['an array', ['wife@example.com']],
    ['a boolean', true],
    ['whitespace only', '   '],
  ])('rejects %s as the email with 400 and creates nothing', async (_label, email) => {
    const res = await POST(jsonRequest({ email, password: 'secret' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Email and password are required' })
    expect(findUnique).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })
})

describe('POST /api/signup — sex', () => {
  it('seeds female settings when the body carries sex female', async () => {
    const res = await POST(jsonRequest({ email: 'wife@example.com', password: 'secret', sex: 'female' }))

    expect(res.status).toBe(200)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          settings: { create: expect.objectContaining({ sex: 'female' }) },
        }),
      })
    )
  })

  it('seeds male settings when the body omits sex', async () => {
    const res = await POST(jsonRequest({ email: 'wife@example.com', password: 'secret' }))

    expect(res.status).toBe(200)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          settings: { create: expect.objectContaining({ sex: 'male' }) },
        }),
      })
    )
  })

  it.each([
    ['other', { sex: 'other' }],
    ['empty string', { sex: '' }],
    ['number', { sex: 1 }],
  ])('rejects %s with 400 and creates nothing', async (_label, extra) => {
    const res = await POST(jsonRequest({ email: 'wife@example.com', password: 'secret', ...extra }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'sex must be male or female' })
    expect(create).not.toHaveBeenCalled()
  })
})
