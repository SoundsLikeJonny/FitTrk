// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import { HistoryView } from './history-view'

const historyViewSource = readFileSync(
  path.resolve(process.cwd(), 'app/(app)/history/_components/history-view.tsx'),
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
  finishedAt: '2026-06-03T17:45:00.000Z',
  durationSec: 2700,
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

function mockSessions(rows: unknown[], ok = true, status = 200) {
  fetchMock.mockImplementation(async () => jsonResponse(rows, ok, status))
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('HistoryView — shared badge', () => {
  it('renders a Shared badge for a session with a coopSessionId', async () => {
    mockSessions([{ ...session, coopSessionId: 's2' }])
    render(<HistoryView />)

    await screen.findByText('Shared')
  })

  it('renders no Shared badge when coopSessionId is null', async () => {
    mockSessions([{ ...session, coopSessionId: null }])
    render(<HistoryView />)

    await screen.findByText('Bench Press')
    expect(screen.queryByText('Shared')).toBeNull()
  })

  it('renders no Shared badge when the coopSessionId key is absent', async () => {
    mockSessions([session])
    render(<HistoryView />)

    await screen.findByText('Bench Press')
    expect(screen.queryByText('Shared')).toBeNull()
  })

  it('renders no Shared badge when coopSessionId is an empty string', async () => {
    mockSessions([{ ...session, coopSessionId: '' }])
    render(<HistoryView />)

    await screen.findByText('Bench Press')
    expect(screen.queryByText('Shared')).toBeNull()
  })

  it('places the badge inside the row button, after the name, on a min-w-0 flex line', async () => {
    mockSessions([{ ...session, coopSessionId: 's2' }])
    render(<HistoryView />)

    const badge = await screen.findByText('Shared')
    const name = screen.getByText('Bench Press')

    expect(badge.closest('button')).toBe(name.closest('button'))
    expect(name.className).toContain('truncate')
    expect(badge.parentElement?.className).toContain('min-w-0')
    expect(name.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('renders no badge when the sessions request fails', async () => {
    mockSessions([], false, 500)
    render(<HistoryView />)

    await screen.findByText('No completed workouts yet')
    expect(screen.queryByText('Shared')).toBeNull()
    expect(document.querySelector('[data-coop-badge]')).toBeNull()
  })

  it('renders no badge for an empty history list', async () => {
    mockSessions([])
    render(<HistoryView />)

    await screen.findByText('No completed workouts yet')
    expect(screen.queryByText('Shared')).toBeNull()
    expect(document.querySelector('[data-coop-badge]')).toBeNull()
  })

  it('issues exactly one sessions request per mount', async () => {
    mockSessions([{ ...session, coopSessionId: 's2' }])
    render(<HistoryView />)

    await screen.findByText('Shared')
    expect(fetchMock.mock.calls).toHaveLength(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/sessions?limit=50')
  })

  it('adds no state and no impure module-scope value', () => {
    expect(historyViewSource).not.toContain('window.')
    expect(historyViewSource).not.toContain('localStorage')
    expect(historyViewSource).not.toContain('Date.now(')
    expect(historyViewSource).not.toContain('Math.random(')
    const stateCalls =
      historyViewSource
        .split('\n')
        .filter((line) => !line.includes("from 'react'"))
        .join('\n')
        .match(/\buseState\s*[<(]/g) ?? []
    expect(stateCalls).toHaveLength(4)
  })
})

describe('HistoryView — rejected sessions fetch', () => {
  function rejectSessions(error: unknown = new TypeError('Failed to fetch')) {
    fetchMock.mockImplementation(async () => {
      throw error
    })
  }

  it('clears loading and renders the failure state instead of an empty body', async () => {
    rejectSessions()
    render(<HistoryView />)

    await screen.findByText("Couldn't load your history")
    expect(screen.queryByText('No completed workouts yet')).toBeNull()
  })

  it('renders no list and no badge when the request rejects', async () => {
    rejectSessions()
    render(<HistoryView />)

    await screen.findByText("Couldn't load your history")
    expect(screen.queryByText('Bench Press')).toBeNull()
    expect(screen.queryByText('Shared')).toBeNull()
    expect(document.querySelector('[data-coop-badge]')).toBeNull()
  })

  it('keeps the empty state and never the failure state for a resolved ok:false response', async () => {
    mockSessions([], false, 500)
    render(<HistoryView />)

    await screen.findByText('No completed workouts yet')
    expect(screen.queryByText("Couldn't load your history")).toBeNull()
  })

  it('renders the list and neither terminal state on success', async () => {
    mockSessions([session])
    render(<HistoryView />)

    await screen.findByText('Bench Press')
    expect(screen.queryByText("Couldn't load your history")).toBeNull()
    expect(screen.queryByText('No completed workouts yet')).toBeNull()
  })

  it('issues exactly one sessions request per mount when the request rejects', async () => {
    rejectSessions()
    render(<HistoryView />)

    await screen.findByText("Couldn't load your history")
    expect(fetchMock.mock.calls).toHaveLength(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/sessions?limit=50')
  })

  it('writes no state after unmount', async () => {
    rejectSessions()
    const { unmount } = render(<HistoryView />)
    unmount()

    await Promise.resolve()
    await Promise.resolve()
    expect(fetchMock.mock.calls).toHaveLength(1)
  })

  it('builds the failure state from design tokens only', async () => {
    rejectSessions()
    render(<HistoryView />)

    const text = await screen.findByText("Couldn't load your history")
    const block = text.parentElement as HTMLElement
    expect(block.className).toContain('text-muted-foreground')
    expect(block.className).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(block.className).not.toMatch(/rgba?\(/i)
  })
})
