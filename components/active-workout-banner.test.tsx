// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

import { ActiveWorkoutBanner } from './active-workout-banner'

const bannerSource = readFileSync(
  path.resolve(process.cwd(), 'components/active-workout-banner.tsx'),
  'utf8',
)

const fetchMock = vi.fn()

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body }
}

const session = {
  id: 's1',
  userId: 'u1',
  name: 'Bench Press',
  startedAt: '2026-06-03T17:00:00.000Z',
  finishedAt: null,
  durationSec: null,
  notes: null,
  templateId: null,
  coopSessionId: null as string | null,
  setLogs: [
    {
      id: 'l1',
      exerciseId: 'x1',
      order: 0,
      setNumber: 1,
      weight: 135,
      reps: 8,
      completed: true,
      exercise: { id: 'x1', name: 'Bench Press' },
    },
  ],
}

function mockActive(body: unknown) {
  fetchMock.mockImplementation(async () => jsonResponse(body))
}

beforeEach(() => {
  fetchMock.mockReset()
  push.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ActiveWorkoutBanner — shared badge', () => {
  it('renders a Shared badge that inherits the banner colour', async () => {
    mockActive({ ...session, coopSessionId: 's2' })
    render(<ActiveWorkoutBanner />)

    const className = (await screen.findByText('Shared')).className
    expect(className).toContain('border-current')
    expect(className).toContain('text-current')
  })

  it('renders no Shared badge when coopSessionId is null', async () => {
    mockActive({ ...session, coopSessionId: null })
    render(<ActiveWorkoutBanner />)

    await screen.findByText('Bench Press')
    expect(screen.queryByText('Shared')).toBeNull()
  })

  it('renders nothing when the active session endpoint returns null', async () => {
    mockActive(null)
    const { container } = render(<ActiveWorkoutBanner />)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByText('Shared')).toBeNull()
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing when the active session request rejects', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    const { container } = render(<ActiveWorkoutBanner />)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByText('Shared')).toBeNull()
    expect(container).toBeEmptyDOMElement()
  })

  it('places the badge inside the banner button, after the name and before the timer', async () => {
    mockActive({ ...session, coopSessionId: 's2' })
    render(<ActiveWorkoutBanner />)

    const badge = await screen.findByText('Shared')
    const name = screen.getByText('Bench Press')
    const timer = screen.getByText(/^\d+:\d{2}$/)

    expect(badge.closest('button')).toBe(name.closest('button'))
    expect(name.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(badge.compareDocumentPosition(timer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('separates the badge from the session name in the button accessible name', async () => {
    mockActive({ ...session, coopSessionId: 's2' })
    render(<ActiveWorkoutBanner />)

    const badge = await screen.findByText('Shared')

    const button = screen.getByRole('button', { name: /Bench Press Shared/ })
    expect(button).toBe(badge.closest('button'))
    expect(screen.queryByRole('button', { name: /Bench PressShared/ })).toBeNull()
  })

  it('issues exactly one active-session request and adds no state', async () => {
    mockActive({ ...session, coopSessionId: 's2' })
    render(<ActiveWorkoutBanner />)

    await screen.findByText('Shared')
    expect(fetchMock.mock.calls).toHaveLength(1)
    for (const call of fetchMock.mock.calls) {
      expect(call[0]).toBe('/api/sessions/active')
    }
    const stateCalls =
      bannerSource
        .split('\n')
        .filter((line) => !line.includes("from 'react'"))
        .join('\n')
        .match(/\buseState\s*[<(]/g) ?? []
    expect(stateCalls).toHaveLength(2)
    expect(bannerSource).not.toContain('useMemo')
  })

  it('keeps its single Date.now() inside the effect and reads no browser global', () => {    expect(bannerSource).not.toContain('window.')
    expect(bannerSource).not.toContain('localStorage')
    expect(bannerSource).not.toContain('Math.random(')
    expect((bannerSource.match(/Date\.now\(/g) ?? [])).toHaveLength(1)

    const effectIndex = bannerSource.indexOf('useEffect(')
    const nowIndex = bannerSource.indexOf('Date.now(')
    expect(effectIndex).toBeGreaterThan(-1)
    expect(nowIndex).toBeGreaterThan(effectIndex)
    expect(bannerSource.slice(effectIndex, nowIndex)).not.toContain('useState')
  })

  it('names the first incomplete set as the current set', async () => {
    mockActive({
      ...session,
      setLogs: [
        session.setLogs[0],
        {
          id: 'l2',
          exerciseId: 'x1',
          order: 0,
          setNumber: 2,
          weight: 135,
          reps: 8,
          completed: false,
          exercise: { id: 'x1', name: 'Bench Press' },
        },
      ],
    })
    render(<ActiveWorkoutBanner />)

    await screen.findByText('Bench Press · Set 2 · 135lb × 8')
  })

  it('shows the all-complete fallback when every set is complete', async () => {
    mockActive({ ...session, setLogs: [{ ...session.setLogs[0], completed: true }] })
    render(<ActiveWorkoutBanner />)

    await screen.findByText('All sets complete — finish workout')
  })

  it('shows the empty-set fallback when the session carries no sets', async () => {
    mockActive({ ...session, setLogs: [] })
    render(<ActiveWorkoutBanner />)

    await screen.findByText('Tap to start logging sets')
  })

  it('pushes the session route when the banner is pressed', async () => {
    mockActive(session)
    render(<ActiveWorkoutBanner />)

    const button = await screen.findByRole('button', { name: /Bench Press/ })
    fireEvent.click(button)

    expect(push).toHaveBeenCalledWith('/session/s1')
  })

  it('falls back to placeholder text for a sparse set', async () => {
    mockActive({
      ...session,
      name: undefined,
      setLogs: [{ id: 'l9', exerciseId: 'x9', order: 0, completed: false }],
    })
    render(<ActiveWorkoutBanner />)

    await screen.findByText('Exercise · Set 1 · 0lb × 0')
    expect(screen.getByText('Active Workout')).toBeTruthy()
  })
})
