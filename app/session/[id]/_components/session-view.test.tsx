// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

const { push, back } = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, back }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { toast } from 'sonner'
import { SessionView } from './session-view'

const sessionViewSource = readFileSync(
  path.resolve(process.cwd(), 'app/session/[id]/_components/session-view.tsx'),
  'utf8',
)

const fetchMock = vi.fn()

// jsdom does not implement scrollIntoView (spec section 7), so the suite installs its own and
// removes it again after each test.
const scrollIntoView = vi.fn()
// The descriptor is saved before the stub lands, so afterEach can put the prototype back.
let scrollIntoViewDescriptor: PropertyDescriptor | undefined

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    userId: 'u1',
    name: 'Bench Press',
    startedAt: '2026-06-03T17:00:00.000Z',
    finishedAt: null,
    durationSec: null,
    notes: null,
    templateId: null,
    coopSessionId: 's2',
    setLogs: [
      {
        id: 'l1',
        exerciseId: 'x1',
        order: 0,
        setNumber: 1,
        weight: 135,
        reps: 8,
        completed: false,
        rpe: null,
        coopSetId: 'p1',
        exercise: { id: 'x1', name: 'Bench Press', restSeconds: 90 },
      },
      {
        id: 'l2',
        exerciseId: 'x1',
        order: 0,
        setNumber: 2,
        weight: 135,
        reps: 8,
        completed: false,
        rpe: null,
        coopSetId: null,
        exercise: { id: 'x1', name: 'Bench Press', restSeconds: 90 },
      },
    ],
    ...overrides,
  }
}

let serverSession: ReturnType<typeof makeSession>

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body }
}

function dispatcher() {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/sessions/s1' && (!init?.method || init.method === 'GET')) {
      return jsonResponse(serverSession)
    }
    if (url === '/api/sessions/s1/sets' && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body))
      serverSession = {
        ...serverSession,
        setLogs: serverSession.setLogs.map((s) => (s.id === body.setId ? { ...s, ...body } : s)),
      }
      return jsonResponse(serverSession.setLogs.find((s) => s.id === body.setId))
    }
    if (url === '/api/exercises') return jsonResponse([])
    return jsonResponse({})
  }
}

const sessionGets = () =>
  fetchMock.mock.calls.filter((call) => String(call[0]) === '/api/sessions/s1')

const callInit = (index: number) => fetchMock.mock.calls[index]?.[1] as RequestInit | undefined

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-06-03T17:00:00.000Z'))
  fetchMock.mockReset()
  push.mockReset()
  back.mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.success).mockReset()
  serverSession = makeSession()
  fetchMock.mockImplementation(dispatcher())
  vi.stubGlobal('fetch', fetchMock)
  scrollIntoView.mockReset()
  scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Element.prototype.scrollIntoView = scrollIntoView
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  if (scrollIntoViewDescriptor) {
    Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoViewDescriptor)
  } else {
    delete (Element.prototype as Partial<Element>).scrollIntoView
  }
})

describe('SessionView — poll cadence', () => {
  it('issues exactly one GET on mount and the first poll tick lands at 3000 ms', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(fetchMock.mock.calls).toHaveLength(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/sessions/s1')
  })

  it('issues no second request after 2999 ms', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()
    await flush(2999)

    expect(sessionGets()).toHaveLength(1)
  })

  it('issues a second request at 3000 ms and a third at 6000 ms', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()
    await flush(2999)
    await flush(1)

    expect(sessionGets()).toHaveLength(2)

    await flush(3000)
    expect(sessionGets()).toHaveLength(3)
  })
})

describe('SessionView — partner sets appear', () => {
  it('renders a set added by the partner on the next tick without a remount', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(screen.getAllByDisplayValue('135')).toHaveLength(2)
    const firstWeightInput = screen.getAllByDisplayValue('135')[0]

    serverSession = {
      ...serverSession,
      setLogs: [
        ...serverSession.setLogs,
        {
          id: 'l3',
          exerciseId: 'x1',
          order: 0,
          setNumber: 3,
          weight: 135,
          reps: 8,
          completed: false,
          rpe: null,
          coopSetId: 'p3',
          exercise: { id: 'x1', name: 'Bench Press', restSeconds: 90 },
        },
      ],
    }

    await flush(3000)

    expect(screen.getAllByDisplayValue('135')).toHaveLength(3)
    expect(screen.getByText('3')).toBeTruthy()
    expect(screen.getAllByDisplayValue('135')[0]).toBe(firstWeightInput)
  })
})

describe('SessionView — finished session', () => {
  it('polls a session that is already finished exactly once', async () => {
    serverSession = makeSession({ finishedAt: '2026-06-03T18:00:00.000Z' })
    render(<SessionView sessionId="s1" />)
    await flush()
    await flush(9000)

    expect(sessionGets()).toHaveLength(1)
  })

  it('stops polling once a tick reports a non-null finishedAt', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    serverSession = makeSession({ finishedAt: '2026-06-03T18:00:00.000Z' })
    await flush(3000)
    expect(sessionGets()).toHaveLength(2)

    await flush(9000)
    expect(sessionGets()).toHaveLength(2)
  })
})

describe('SessionView — overlap and unmount', () => {
  it('skips a tick while the previous request is still in flight', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fetchMock.mockImplementation(() => new Promise(() => {}))
    await flush(3000)
    await flush(3000)

    // The in-flight tick is left alone rather than aborted, so no third request starts.
    expect(sessionGets()).toHaveLength(2)
    expect(callInit(1)?.signal?.aborted).toBe(false)
  })

  it('aborts the in-flight request on unmount', async () => {
    const { unmount } = render(<SessionView sessionId="s1" />)
    await flush()

    fetchMock.mockImplementation(() => new Promise(() => {}))
    await flush(3000)

    expect(callInit(1)?.signal?.aborted).toBe(false)
    unmount()
    expect(callInit(1)?.signal?.aborted).toBe(true)
  })
})

describe('SessionView — error handling', () => {
  it('keeps the rendered session when a poll rejects, without a toast', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    await flush(3000)

    expect(sessionGets()).toHaveLength(2)
    expect(screen.getAllByText('Bench Press')).toHaveLength(2)
    expect(screen.getAllByDisplayValue('135')).toHaveLength(2)
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('keeps the rendered session when a poll answers 500, without a toast', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fetchMock.mockImplementation(async () => jsonResponse({ error: 'boom' }, false, 500))
    await flush(3000)

    expect(sessionGets()).toHaveLength(2)
    expect(screen.getAllByText('Bench Press')).toHaveLength(2)
    expect(screen.getAllByDisplayValue('135')).toHaveLength(2)
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('keeps the rendered session when a poll answers 401, without falling back to Loading', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fetchMock.mockImplementation(async () => jsonResponse({ error: 'Unauthorized' }, false, 401))
    await flush(3000)

    expect(sessionGets()).toHaveLength(2)
    expect(screen.getAllByText('Bench Press')).toHaveLength(2)
    expect(screen.queryByText('Loading...')).toBeNull()
  })
})

describe('SessionView — local state preserved', () => {
  it('keeps the rest countdown running across a poll tick', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush(1000)
    expect(screen.getByText('01:29')).toBeTruthy()

    await flush(2000)
    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByText('Rest Timer')).toBeTruthy()
    expect(screen.getByText('01:27')).toBeTruthy()
  })

  it('keeps the exercise picker open across a poll tick', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Add Exercise'))
    await flush(3000)

    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByPlaceholderText('Search exercises...')).toBeTruthy()
  })

  it('keeps the selected rest preset across a poll tick', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('120s'))
    await flush(3000)

    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByText('120s').className).toContain('bg-primary')
  })

  it('keeps a typed weight across a poll tick', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    const weightInput = screen.getAllByDisplayValue('135')[0] as HTMLInputElement
    fireEvent.change(weightInput, { target: { value: '185' } })
    await flush()
    expect(weightInput.value).toBe('185')

    await flush(3000)
    expect(sessionGets()).toHaveLength(3)
    expect((screen.getAllByDisplayValue('185')[0] as HTMLInputElement).value).toBe('185')
  })
})

describe('SessionView — poll starvation', () => {
  it('does not abort an in-flight poll when the next tick fires', async () => {
    // A poll that takes longer than the interval must be allowed to finish.
    let resolveSlow: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/sessions/s1' && (!init?.method || init.method === 'GET')) {
        if (fetchMock.mock.calls.length === 1) return jsonResponse(serverSession)
        return new Promise((resolve) => {
          resolveSlow = resolve
        })
      }
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    render(<SessionView sessionId="s1" />)
    await flush()

    // Tick 1 starts a slow poll; ticks 2 and 3 must not abort it.
    await flush(3000)
    const slowSignal = callInit(1)?.signal as AbortSignal | undefined
    await flush(3000)
    await flush(3000)

    expect(slowSignal?.aborted).toBe(false)
    expect(sessionGets()).toHaveLength(2)

    await act(async () => {
      resolveSlow?.(jsonResponse(serverSession))
    })
  })

  it('stops polling when the session 404s', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/sessions/s1') return jsonResponse({ error: 'Not found' }, false, 404)
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    render(<SessionView sessionId="s1" />)
    await flush()
    await flush(9000)

    // The mount GET plus at most one retry, not one per tick.
    expect(sessionGets().length).toBeLessThanOrEqual(2)
  })
})

describe('SessionView — source', () => {
  it('keeps use client on line 1 and imports useRef on line 2', () => {
    const lines = sessionViewSource.split('\n')
    expect(lines[0]).toBe("'use client'")
    expect(lines[1]).toContain('useRef')
  })

  it('declares POLL_INTERVAL_MS at module scope above the component', () => {
    const pollIndex = sessionViewSource.indexOf('const POLL_INTERVAL_MS = 3000')
    const componentIndex = sessionViewSource.indexOf('export function SessionView')
    expect(pollIndex).toBeGreaterThan(-1)
    expect(componentIndex).toBeGreaterThan(-1)
    expect(pollIndex).toBeLessThan(componentIndex)
  })

  it('keeps weight and reps server-controlled with no local state for them', () => {
    expect(sessionViewSource).toContain('value={set?.weight ?? 0}')
    expect(sessionViewSource).toContain('value={set?.reps ?? 0}')

    const typedStateCalls = sessionViewSource.match(/useState<[^>]*>\s*\(/g) ?? []
    for (const call of typedStateCalls) {
      expect(call).not.toMatch(/weight|reps|activeExercise/i)
    }

    const stateNames = Array.from(sessionViewSource.matchAll(/const \[(\w+)[,\]]/g)).map((m) => m[1])
    expect(stateNames.length).toBeGreaterThan(0)
    expect(stateNames.filter((name) => /weight|reps|activeExercise/i.test(name))).toEqual([])
  })
})

describe('SessionView — keyboard occlusion', () => {
  it('caps the exercise picker with a dvh height, not a vh height', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByRole('button', { name: /Add Exercise/ }))
    await flush()

    const panel = document.querySelector('.fixed.inset-0')?.firstElementChild
    if (!(panel instanceof HTMLElement)) throw new Error('no exercise-picker panel')

    expect(panel.className).toContain('max-h-[80dvh]')
    expect(panel.className).not.toMatch(/max-h-\[\d+vh\]/)
    expect(sessionViewSource).not.toContain('80vh')
  })

  it('scrolls the exercise list to the top when the search field takes focus', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByRole('button', { name: /Add Exercise/ }))
    await flush()

    const input = screen.getByPlaceholderText('Search exercises...')
    const list = document.querySelector('.fixed.inset-0 .overflow-y-auto')
    if (!(list instanceof HTMLElement)) throw new Error('no exercise list')
    // The field sits in the picker header, outside the list, so the list must scroll, not the field.
    Object.defineProperty(list, 'scrollTop', { value: 400, writable: true, configurable: true })

    fireEvent.focus(input)

    expect(list.scrollTop).toBe(0)
  })
})
