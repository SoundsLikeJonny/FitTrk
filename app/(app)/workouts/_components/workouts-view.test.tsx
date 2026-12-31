// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'

import { WorkoutsView } from './workouts-view'

const fetchMock = vi.fn()
const toastError = vi.mocked(toast.error)

const TEMPLATE = { id: 't1', name: 'Legs', exercises: [{ id: 'te1', sets: 3, reps: 10 }] }

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function accepted(overrides: Record<string, unknown> = {}) {
  return {
    partnerId: 'u2',
    partnerName: 'Wife',
    status: 'accepted',
    direction: 'incoming',
    canWritePartnerLibrary: true,
    partnerCanWriteMyLibrary: true,
    ...overrides,
  }
}

function stubFetch(
  partner: unknown,
  sessions: { status: number; body: unknown } = { status: 200, body: { id: 's1' } }
) {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/workouts') return jsonResponse([TEMPLATE])
    if (url === '/api/exercises') return jsonResponse([])
    if (url === '/api/partner') return jsonResponse(partner)
    if (url === '/api/sessions') return jsonResponse(sessions.body, sessions.status)
    throw new Error(`unexpected fetch ${url}`)
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  pushMock.mockReset()
  toastError.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('WorkoutsView join control', () => {
  it('renders the join control when the partner is accepted and has an open session', async () => {
    stubFetch({ partnership: accepted(), partnerActiveSessionId: 'ps1' })

    render(<WorkoutsView />)

    expect(await screen.findByText("Join partner's workout")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/partner')
  })

  it('renders no join control when the partnership is pending', async () => {
    stubFetch({ partnership: accepted({ status: 'pending' }), partnerActiveSessionId: 'ps1' })

    render(<WorkoutsView />)

    await screen.findByText('Legs')
    expect(screen.queryByText("Join partner's workout")).toBeNull()
  })

  it('renders no join control when the partner has no open session', async () => {
    stubFetch({ partnership: accepted(), partnerActiveSessionId: null })

    render(<WorkoutsView />)

    await screen.findByText('Legs')
    expect(screen.queryByText("Join partner's workout")).toBeNull()
  })

  it('posts the join and pushes the returned session on 200', async () => {
    stubFetch({ partnership: accepted(), partnerActiveSessionId: 'ps1' })

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByText("Join partner's workout"))

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/session/s1'))
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ sessionId: 'ps1' }) })
    )
  })

  it('pushes the caller own session and toasts on 409', async () => {
    stubFetch(
      { partnership: accepted(), partnerActiveSessionId: 'ps1' },
      {
        status: 409,
        body: { error: 'You already have an active workout', sessionId: 's9', name: 'Legs' },
      }
    )

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByText("Join partner's workout"))

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/session/s9'))
    expect(toastError).toHaveBeenCalledWith('You already have an active workout')
  })

  it('toasts and re-enables the control when the join fetch rejects', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/workouts') return jsonResponse([TEMPLATE])
      if (url === '/api/exercises') return jsonResponse([])
      if (url === '/api/partner') {
        return jsonResponse({ partnership: accepted(), partnerActiveSessionId: 'ps1' })
      }
      if (url === '/api/sessions') throw new Error('network down')
      throw new Error(`unexpected fetch ${url}`)
    })

    render(<WorkoutsView />)
    const control = await screen.findByText("Join partner's workout")
    fireEvent.click(control)

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to join workout'))
    expect(control.closest('button')).not.toBeDisabled()
  })

  it('does not push an undefined session when the 409 body has no session id', async () => {
    stubFetch(
      { partnership: accepted(), partnerActiveSessionId: 'ps1' },
      { status: 409, body: { error: 'You already have an active workout' } }
    )

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByText("Join partner's workout"))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to join workout'))
    const pushed = pushMock.mock.calls.map(([path]) => String(path))
    expect(pushed.some((path) => path.includes('undefined'))).toBe(false)
  })

  it('posts the join once when the control is tapped twice', async () => {
    let release: (value: unknown) => void = () => {}
    const pending = new Promise((resolve) => {
      release = resolve
    })
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/workouts') return jsonResponse([TEMPLATE])
      if (url === '/api/exercises') return jsonResponse([])
      if (url === '/api/partner') {
        return jsonResponse({ partnership: accepted(), partnerActiveSessionId: 'ps1' })
      }
      if (url === '/api/sessions') return pending
      throw new Error(`unexpected fetch ${url}`)
    })

    render(<WorkoutsView />)
    const control = await screen.findByText("Join partner's workout")
    fireEvent.click(control)
    fireEvent.click(control)

    const joinCalls = fetchMock.mock.calls.filter(([url]) => url === '/api/sessions')
    expect(joinCalls).toHaveLength(1)
    expect(joinCalls[0][1]).toEqual(
      expect.objectContaining({ body: JSON.stringify({ sessionId: 'ps1' }) })
    )

    release(jsonResponse({ id: 's1' }))
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/session/s1'))
  })

  it('keeps the template list and hides the control when the partner read rejects', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/workouts') return jsonResponse([TEMPLATE])
      if (url === '/api/exercises') return jsonResponse([])
      if (url === '/api/partner') throw new Error('network down')
      throw new Error(`unexpected fetch ${url}`)
    })

    render(<WorkoutsView />)

    expect(await screen.findByText('Legs')).toBeInTheDocument()
    expect(screen.queryByText("Join partner's workout")).toBeNull()
  })
})
