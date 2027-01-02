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
  sessions: { status: number; body: unknown } = { status: 200, body: { id: 's1' } },
  presets: unknown[] = []
) {
  fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (url === '/api/workouts') return jsonResponse([TEMPLATE])
    if (url === '/api/exercises') return jsonResponse([])
    if (url === '/api/partner') return jsonResponse(partner)
    if (url === '/api/sessions') return jsonResponse(sessions.body, sessions.status)
    if (url === '/api/coop-presets') return jsonResponse(presets)
    if (url.startsWith('/api/coop-presets/') && init?.method === 'DELETE') {
      return jsonResponse({ success: true })
    }
    if (url.startsWith('/api/workouts/')) {
      return jsonResponse({ id: TEMPLATE.id, name: TEMPLATE.name, exercises: [] })
    }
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

describe('WorkoutsView co-op start control', () => {
  const acceptedPartner = { partnership: accepted(), partnerActiveSessionId: null }

  /** The template card holds the detail button, the play button and the delete button, in order. */
  function playButton() {
    const card = screen.getByText('Legs').closest('div') as HTMLElement
    return card.querySelectorAll('button')[1]
  }

  function sessionPosts() {
    return fetchMock.mock.calls
      .filter(([url]) => url === '/api/sessions')
      .map(([, init]) => (init as { body?: string } | undefined)?.body)
  }

  async function selectPartner() {
    fireEvent.click(await screen.findByText('With Wife'))
  }

  it('renders both options when the partnership is accepted', async () => {
    stubFetch(acceptedPartner)

    render(<WorkoutsView />)

    expect(await screen.findByText('Just me')).toBeInTheDocument()
    expect(screen.getByText('With Wife')).toBeInTheDocument()
  })

  it('renders neither option when the partnership is pending', async () => {
    stubFetch({ partnership: accepted({ status: 'pending' }), partnerActiveSessionId: null })

    render(<WorkoutsView />)

    await screen.findByText('Legs')
    expect(screen.queryByText('Just me')).toBeNull()
    expect(screen.queryByText('With Wife')).toBeNull()
  })

  it('renders neither option when there is no partnership', async () => {
    stubFetch({ partnership: null, partnerActiveSessionId: null })

    render(<WorkoutsView />)

    await screen.findByText('Legs')
    expect(screen.queryByText('Just me')).toBeNull()
    expect(screen.queryByText('With Wife')).toBeNull()
  })

  it('renders a radiogroup of two radios with Just me checked', async () => {
    stubFetch(acceptedPartner)

    render(<WorkoutsView />)

    await screen.findByText('Just me')
    expect(screen.getByRole('radiogroup')).toBeInTheDocument()
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(2)
    expect(radios[0]).toHaveAttribute('aria-checked', 'true')
    expect(radios[1]).toHaveAttribute('aria-checked', 'false')
  })

  it('moves the checked radio on ArrowRight', async () => {
    stubFetch(acceptedPartner)

    render(<WorkoutsView />)

    await screen.findByText('Just me')
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowRight' })

    const radios = screen.getAllByRole('radio')
    expect(radios[0]).toHaveAttribute('aria-checked', 'false')
    expect(radios[1]).toHaveAttribute('aria-checked', 'true')
  })

  it('posts no coop key from the play button under Just me', async () => {
    stubFetch(acceptedPartner)

    render(<WorkoutsView />)

    await screen.findByText('Just me')
    fireEvent.click(playButton())

    await waitFor(() => expect(sessionPosts()).toEqual([JSON.stringify({ templateId: 't1' })]))
  })

  it('posts coop true from the play button under the partner option', async () => {
    stubFetch(acceptedPartner)

    render(<WorkoutsView />)

    await selectPartner()
    fireEvent.click(playButton())

    await waitFor(() =>
      expect(sessionPosts()).toEqual([JSON.stringify({ templateId: 't1', coop: true })])
    )
  })

  it('posts coop true from the detail sheet Start Workout button', async () => {
    stubFetch(acceptedPartner)

    render(<WorkoutsView />)

    await selectPartner()
    fireEvent.click(screen.getByText('Legs'))
    fireEvent.click(await screen.findByText('Start Workout'))

    await waitFor(() =>
      expect(sessionPosts()).toEqual([JSON.stringify({ templateId: 't1', coop: true })])
    )
  })

  it('posts coop true from Start Empty Workout', async () => {
    stubFetch(acceptedPartner)

    render(<WorkoutsView />)

    await selectPartner()
    fireEvent.click(screen.getByText('Start Empty Workout'))

    await waitFor(() =>
      expect(sessionPosts()).toEqual([JSON.stringify({ name: 'Quick Workout', coop: true })])
    )
  })

  it('toasts the server error on a 409 with no session id and does not navigate', async () => {
    stubFetch(acceptedPartner, { status: 409, body: { error: 'No accepted partner' } })

    render(<WorkoutsView />)

    await selectPartner()
    fireEvent.click(screen.getByText('Start Empty Workout'))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('No accepted partner'))
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('pushes the caller own session on a 409 that names it', async () => {
    stubFetch(acceptedPartner, {
      status: 409,
      body: { error: 'You already have an active workout', sessionId: 's9', name: 'Legs' },
    })

    render(<WorkoutsView />)

    await selectPartner()
    fireEvent.click(screen.getByText('Start Empty Workout'))

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/session/s9'))
    expect(toastError).toHaveBeenCalledWith('You already have an active workout')
  })
})

describe('WorkoutsView shared presets', () => {
  const PRESET = {
    id: 'cp1',
    name: 'Push Day',
    userAId: 'u1',
    userBId: 'u2',
    createdByUserId: 'u1',
    entries: [
      { id: 'pe1', exerciseId: 'e1', order: 0, userId: 'u1', sets: 2, reps: 5, weight: 100 },
      { id: 'pe2', exerciseId: 'e1', order: 0, userId: 'u2', sets: 2, reps: 8, weight: 80 },
    ],
  }
  const acceptedPartner = { partnership: accepted(), partnerActiveSessionId: null }

  const sessionPosts = () =>
    fetchMock.mock.calls
      .filter(([url]) => url === '/api/sessions')
      .map(([, init]) => (init as { body?: string } | undefined)?.body)

  const presetDeletes = () =>
    fetchMock.mock.calls.filter(
      ([url, init]) =>
        String(url).startsWith('/api/coop-presets/') &&
        (init as { method?: string } | undefined)?.method === 'DELETE'
    )

  it('renders the shared presets section when the list is non-empty', async () => {
    stubFetch(acceptedPartner, undefined, [PRESET])

    render(<WorkoutsView />)

    expect(await screen.findByText('Shared presets')).toBeInTheDocument()
    expect(screen.getByText('Push Day')).toBeInTheDocument()
  })

  it('renders no section when the list is empty', async () => {
    stubFetch(acceptedPartner, undefined, [])

    render(<WorkoutsView />)

    await screen.findByText('Legs')
    expect(screen.queryByText('Shared presets')).toBeNull()
  })

  it('keeps the template list when the preset read rejects', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/workouts') return jsonResponse([TEMPLATE])
      if (url === '/api/exercises') return jsonResponse([])
      if (url === '/api/partner') return jsonResponse(acceptedPartner)
      if (url === '/api/coop-presets') throw new Error('network down')
      throw new Error(`unexpected fetch ${url}`)
    })

    render(<WorkoutsView />)

    expect(await screen.findByText('Legs')).toBeInTheDocument()
    expect(screen.queryByText('Shared presets')).toBeNull()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('posts coopPresetId from Start and pushes the session', async () => {
    stubFetch(acceptedPartner, undefined, [PRESET])

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start Push Day' }))

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/session/s1'))
    expect(sessionPosts()).toEqual([JSON.stringify({ coopPresetId: 'cp1' })])
  })

  it('pushes the caller own session on a 409 that names it', async () => {
    stubFetch(
      acceptedPartner,
      {
        status: 409,
        body: { error: 'You already have an active workout', sessionId: 's9', name: 'Legs' },
      },
      [PRESET]
    )

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start Push Day' }))

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/session/s9'))
    expect(toastError).toHaveBeenCalledWith('You already have an active workout')
  })

  it('toasts the server error on a 409 with no session id', async () => {
    stubFetch(
      acceptedPartner,
      { status: 409, body: { error: 'Your partner already has an active workout' } },
      [PRESET]
    )

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start Push Day' }))

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Your partner already has an active workout')
    )
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('posts the preset start once when Start is tapped twice', async () => {
    let release: (value: unknown) => void = () => {}
    const pending = new Promise((resolve) => {
      release = resolve
    })
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/workouts') return jsonResponse([TEMPLATE])
      if (url === '/api/exercises') return jsonResponse([])
      if (url === '/api/partner') return jsonResponse(acceptedPartner)
      if (url === '/api/coop-presets') return jsonResponse([PRESET])
      if (url === '/api/sessions') return pending
      throw new Error(`unexpected fetch ${url}`)
    })

    render(<WorkoutsView />)
    const control = await screen.findByRole('button', { name: 'Start Push Day' })
    fireEvent.click(control)
    fireEvent.click(control)

    expect(sessionPosts()).toHaveLength(1)

    release(jsonResponse({ id: 's1' }))
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/session/s1'))
  })

  it('confirms and removes the row on Delete', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    stubFetch(acceptedPartner, undefined, [PRESET])

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Push Day' }))

    await waitFor(() => expect(presetDeletes()).toHaveLength(1))
    expect(String(presetDeletes()[0][0])).toBe('/api/coop-presets/cp1')
    await waitFor(() => expect(screen.queryByText('Push Day')).toBeNull())
  })

  it('sends no delete when the confirmation is cancelled', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false))
    stubFetch(acceptedPartner, undefined, [PRESET])

    render(<WorkoutsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Push Day' }))

    await waitFor(() => expect(screen.getByText('Push Day')).toBeInTheDocument())
    expect(presetDeletes()).toHaveLength(0)
  })
})
