import { beforeEach, describe, expect, it, vi } from 'vitest'

const { redirectMock } = vi.hoisted(() => ({ redirectMock: vi.fn() }))

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: redirectMock }))
vi.mock('./_components/describe-view', () => ({ DescribeView: () => null }))

import { auth } from '@/auth'
import DescribePage from './page'
import { DescribeView } from './_components/describe-view'

const authMock = vi.mocked(auth)

beforeEach(() => {
  redirectMock.mockReset()
  authMock.mockReset()
})

describe('/describe page', () => {
  it('redirects to /login when there is no session user', async () => {
    authMock.mockResolvedValue(null as never)

    await DescribePage()

    expect(redirectMock).toHaveBeenCalledWith('/login')
  })

  it('renders the describe view for a signed-in user', async () => {
    authMock.mockResolvedValue({ user: { id: 'u1' } } as never)

    const element = await DescribePage()

    expect(redirectMock).not.toHaveBeenCalled()
    expect(element.type).toBe(DescribeView)
  })
})
