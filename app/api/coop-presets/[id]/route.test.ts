import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    coopWorkoutPreset: { deleteMany: vi.fn() },
  },
}))

import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { DELETE } from './route'

const authMock = vi.mocked(auth)
const deleteManyPresets = vi.mocked(prisma.coopWorkoutPreset.deleteMany)

const CALLER = 'u1'

const routeSource = readFileSync(
  path.resolve(process.cwd(), 'app/api/coop-presets/[id]/route.ts'),
  'utf8',
)
const openapi = JSON.parse(readFileSync(path.resolve(process.cwd(), 'openapi.json'), 'utf8'))

function deleteRequest(): NextRequest {
  return new NextRequest('http://localhost/api/coop-presets/cp1', { method: 'DELETE' })
}

const params = { params: Promise.resolve({ id: 'cp1' }) }

function signedIn(id: string | undefined = CALLER) {
  authMock.mockResolvedValue({ user: id ? { id } : {} } as never)
}

beforeEach(() => {
  vi.resetAllMocks()
  deleteManyPresets.mockResolvedValue({ count: 1 } as never)
})

describe('DELETE /api/coop-presets/[id]', () => {
  it('returns 401 without a session and queries nothing', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(deleteManyPresets).not.toHaveBeenCalled()
  })

  it('reads the id from the async params', async () => {
    signedIn()

    await DELETE(deleteRequest(), params)

    expect((deleteManyPresets.mock.calls[0][0] as { where: { id: string } }).where.id).toBe('cp1')
  })

  it('scopes the delete to the caller on either side', async () => {
    signedIn()

    await DELETE(deleteRequest(), params)

    expect(deleteManyPresets).toHaveBeenCalledWith({
      where: { id: 'cp1', OR: [{ userAId: CALLER }, { userBId: CALLER }] },
    })
  })

  it('returns 404 when the preset is not the caller', async () => {
    signedIn()
    deleteManyPresets.mockResolvedValue({ count: 0 } as never)

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
  })

  it('returns 200 when the caller owns the preset', async () => {
    signedIn()

    const res = await DELETE(deleteRequest(), params)

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })
  })
})

describe('DELETE /api/coop-presets/[id] — source and contract', () => {
  it('puts dynamic on line 1', () => {
    expect(routeSource.split('\n')[0]).toBe("export const dynamic = 'force-dynamic'")
  })

  it('carries the openapi entry', () => {
    const operation = openapi.paths['/api/coop-presets/{id}'].delete

    expect(operation.operationId).toBe('deleteCoopPreset')
    expect(operation.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ])
    expect(operation.security).toEqual([{ bearerAuth: [] }])
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '401', '404'])
  })
})
