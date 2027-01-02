// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'

const { push, back } = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, back }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { toast } from 'sonner'
import { SessionView } from './session-view'

const sessionViewSource = readFileSync(
  path.resolve(process.cwd(), 'app/session/[id]/_components/session-view.tsx'),
  'utf8',
)

const coopSpecSource = readFileSync(path.resolve(process.cwd(), 'e2e/coop.spec.ts'), 'utf8')

const mobileSessionSource = readFileSync(
  path.resolve(process.cwd(), 'mobile/app/session/[id]/index.tsx'),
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
    // The twin payload is null until a case supplies makePartner(), so the fixture leaves the
    // field open rather than pinning it to null and forcing a cast at every read.
    partner: null as any,
    ...overrides,
  }
}

// The twin payload that slice A added to GET /api/sessions/{id}: seven keys, no notes.
function makePartner(overrides: Record<string, unknown> = {}) {
  return {
    id: 's2',
    userId: 'u2',
    name: 'Partner Session',
    finishedAt: null,
    restStartedAt: null,
    restDurationSec: null,
    setLogs: [
      {
        id: 'pl1',
        exerciseId: 'x1',
        order: 0,
        setNumber: 1,
        weight: 155,
        reps: 6,
        completed: true,
        rpe: null,
        coopSetId: 'l1',
        createdByUserId: 'u2',
        exercise: { id: 'x1', name: 'Bench Press', restSeconds: 90 },
      },
    ],
    ...overrides,
  }
}

let serverSession: ReturnType<typeof makeSession>

// The preset save answers 201 unless a case asks for a failure, and every request body is kept so
// a case can assert the exact payload.
let presetStatus = 201
const presetPosts: unknown[] = []

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body }
}

function dispatcher() {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/coop-presets' && init?.method === 'POST') {
      presetPosts.push(JSON.parse(String(init.body)))
      return presetStatus === 201
        ? jsonResponse({ id: 'cp1' }, true, 201)
        : jsonResponse({ error: 'boom' }, false, presetStatus)
    }
    if (url === '/api/sessions/s1' && (!init?.method || init.method === 'GET')) {
      return jsonResponse(serverSession)
    }
    if (url === '/api/sessions/s1' && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body))
      serverSession = { ...serverSession, ...body }
      return jsonResponse(serverSession)
    }
    if (url === '/api/sessions/s1/sets' && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body))
      if (body.partnerSetId) {
        serverSession = {
          ...serverSession,
          partner: {
            ...serverSession.partner,
            setLogs: serverSession.partner.setLogs.map((s: any) =>
              s.id === body.partnerSetId ? { ...s, ...body } : s
            ),
          },
        }
        return jsonResponse(
          serverSession.partner.setLogs.find((s: any) => s.id === body.partnerSetId)
        )
      }
      serverSession = {
        ...serverSession,
        setLogs: serverSession.setLogs.map((s) => (s.id === body.setId ? { ...s, ...body } : s)),
      }
      return jsonResponse(serverSession.setLogs.find((s) => s.id === body.setId))
    }
    if (url === '/api/sessions/s1/partner/sets' && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body))
      return jsonResponse({ id: body.setId })
    }
    if (url === '/api/exercises') return jsonResponse([])
    return jsonResponse({})
  }
}

const sessionGets = () =>
  fetchMock.mock.calls.filter(
    (call) =>
      String(call[0]) === '/api/sessions/s1' &&
      (!call[1] || (call[1] as RequestInit).method === undefined || (call[1] as RequestInit).method === 'GET'),
  )

const sessionPuts = () =>
  fetchMock.mock.calls.filter(
    (call) =>
      String(call[0]) === '/api/sessions/s1' &&
      (call[1] as RequestInit | undefined)?.method === 'PUT',
  )

const putBody = (index: number) =>
  JSON.parse(String((sessionPuts()[index]?.[1] as RequestInit).body))

const setPuts = () =>
  fetchMock.mock.calls.filter(
    (call) =>
      String(call[0]) === '/api/sessions/s1/sets' &&
      (call[1] as RequestInit | undefined)?.method === 'PUT',
  )

const setPutBody = (index: number) =>
  JSON.parse(String((setPuts()[index]?.[1] as RequestInit).body))

const partnerSetPuts = () =>
  fetchMock.mock.calls.filter(
    (call) =>
      String(call[0]) === '/api/sessions/s1/partner/sets' &&
      (call[1] as RequestInit | undefined)?.method === 'PUT',
  )

const partnerPutBody = (index: number) =>
  JSON.parse(String((partnerSetPuts()[index]?.[1] as RequestInit).body))

const callInit = (index: number) => fetchMock.mock.calls[index]?.[1] as RequestInit | undefined

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

// jsdom ships no Notification, so the suite installs a recorder and afterEach removes it.
function stubNotification(permission: 'granted' | 'default' | 'denied') {
  const titles: string[] = []
  class FakeNotification {
    static permission = permission
    static requestPermission = vi.fn(async () => permission)
    constructor(title: string) {
      titles.push(title)
    }
  }
  vi.stubGlobal('Notification', FakeNotification)
  return titles
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-06-03T17:00:00.000Z'))
  fetchMock.mockReset()
  push.mockReset()
  back.mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.success).mockReset()
  presetStatus = 201
  presetPosts.length = 0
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

describe('SessionView — partner panel', () => {
  it('renders the partner name, each partner set and the completed progress', async () => {
    serverSession = makeSession({
      partner: makePartner({
        setLogs: [
          makePartner().setLogs[0],
          {
            id: 'pl2',
            exerciseId: 'x1',
            order: 0,
            setNumber: 2,
            weight: 155,
            reps: 5,
            completed: false,
            rpe: null,
            coopSetId: null,
            createdByUserId: 'u2',
            exercise: { id: 'x1', name: 'Bench Press', restSeconds: 90 },
          },
        ],
      }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    const panel = screen.getByTestId('partner-panel')
    expect(panel.textContent).toContain('Partner Session')
    const inputs = within(panel).getAllByRole('spinbutton') as HTMLInputElement[]
    expect(inputs[0].value).toBe('155')
    expect(inputs[1].value).toBe('6')

    // The Check icon renders for every set, so the marker around it is what separates a completed
    // set from an incomplete one.
    const markers = Array.from(panel.querySelectorAll('.lucide-check')).map((icon) => icon.parentElement)
    expect(markers).toHaveLength(2)
    expect(markers[0]?.className).toContain('bg-primary')
    expect(markers[1]?.className).not.toContain('bg-primary')
    expect(markers[1]?.className).toContain('bg-muted')

    expect(panel.textContent).toContain('1/2 sets')
  })

  it('renders no partner panel when partner is null', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(screen.queryByTestId('partner-panel')).toBeNull()
    expect(screen.queryByText('Partner Session')).toBeNull()
  })

  it('renders one toggle button and two inputs per partner set', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    const panel = screen.getByTestId('partner-panel')
    expect(panel.querySelectorAll('input')).toHaveLength(2 * makePartner().setLogs.length)
    expect(panel.querySelectorAll('button')).toHaveLength(
      serverSession.partner.setLogs.length
    )
  })

  it('renders the partner rest countdown from the persisted start', async () => {
    serverSession = makeSession({
      partner: makePartner({ restStartedAt: '2026-06-03T16:59:30.000Z', restDurationSec: 90 }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(screen.getByTestId('partner-panel').textContent).toContain('01:00')
  })

  it('renders Resting once the partner rest is over, clamped at 0', async () => {
    serverSession = makeSession({
      partner: makePartner({ restStartedAt: '2026-06-03T16:58:00.000Z', restDurationSec: 90 }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    const panel = screen.getByTestId('partner-panel')
    expect(panel.textContent).toContain('Resting')
    expect(panel.textContent).not.toContain('-')
  })

  it('renders no partner countdown when the partner has no rest start', async () => {
    serverSession = makeSession({ partner: makePartner() })
    const { unmount } = render(<SessionView sessionId="s1" />)
    await flush()

    const idle = screen.getByTestId('partner-panel')
    expect(idle.textContent).not.toContain('Resting')
    expect(idle.textContent).not.toMatch(/\d{2}:\d{2}/)
    unmount()

    // The same panel does carry a countdown once the partner starts a rest, so the absence above
    // is the null guard and not a missing feature.
    serverSession = makeSession({
      partner: makePartner({ restStartedAt: '2026-06-03T16:59:30.000Z', restDurationSec: 90 }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(screen.getByTestId('partner-panel').textContent).toMatch(/\d{2}:\d{2}/)
  })

  it('issues no request on a countdown tick', async () => {
    serverSession = makeSession({
      partner: makePartner({ restStartedAt: '2026-06-03T16:59:30.000Z', restDurationSec: 90 }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    await flush(1000)
    await flush(1000)
    await flush(1000)

    // The only calls are the mount GET and the 3000 ms poll; the three countdown ticks add none.
    const urls = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(urls.every((url) => url === '/api/sessions/s1')).toBe(true)
    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByTestId('partner-panel').textContent).toContain('00:57')
  })
})

describe('SessionView — partner set toggle', () => {
  const partnerPanel = () => screen.getByTestId('partner-panel')
  const partnerButtons = () =>
    Array.from(partnerPanel().querySelectorAll('button')) as HTMLButtonElement[]

  it('T51-20 renders the partner exercise name as a group heading', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(partnerPanel().textContent).toContain('Bench Press')
  })

  it('T51-20b renders one group heading per partner exercise', async () => {
    serverSession = makeSession({
      partner: makePartner({
        setLogs: [
          makePartner().setLogs[0],
          {
            id: 'pl2',
            exerciseId: 'x2',
            order: 1,
            setNumber: 1,
            weight: 225,
            reps: 5,
            completed: false,
            rpe: null,
            coopSetId: null,
            createdByUserId: 'u2',
            exercise: { id: 'x2', name: 'Squat', restSeconds: 120 },
          },
        ],
      }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(within(partnerPanel()).getByText('Bench Press')).toBeTruthy()
    expect(within(partnerPanel()).getByText('Squat')).toBeTruthy()
  })

  it('T51-21 sends partnerSetId and completed when a partner set is clicked', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(partnerButtons()[0])
    await flush()

    expect(setPuts()).toHaveLength(1)
    expect(setPutBody(0)).toEqual({ partnerSetId: 'pl1', completed: false })
  })

  it('T51-22 marks a completed partner set with aria-pressed true', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(partnerButtons()[0].getAttribute('aria-pressed')).toBe('true')
  })

  it('T51-22b marks an incomplete partner set with aria-pressed false', async () => {
    serverSession = makeSession({
      partner: makePartner({
        setLogs: [{ ...makePartner().setLogs[0], completed: false }],
      }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(partnerButtons()[0].getAttribute('aria-pressed')).toBe('false')
  })

  it('T51-23 starts no rest timer and writes no session row', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(partnerButtons()[0])
    await flush()

    expect(setPuts()).toHaveLength(1)
    expect(sessionPuts()).toHaveLength(0)
    expect(screen.getByTestId('rest-timer-card').textContent).not.toMatch(/\d{2}:\d{2}/)
  })

  it('T51-25 keeps the partner set button enabled on a finished session', async () => {
    serverSession = makeSession({
      partner: makePartner(),
      finishedAt: '2026-06-03T18:00:00.000Z',
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(partnerButtons()[0].disabled).toBe(false)
  })

  it('T51-25b ignores the partner set write on a finished session', async () => {
    serverSession = makeSession({
      partner: makePartner(),
      finishedAt: '2026-06-03T18:00:00.000Z',
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(partnerButtons()[0])
    await flush()

    expect(setPuts()).toHaveLength(0)
  })

  it('T51-30 keeps the partner name, the count and the rest countdown', async () => {
    serverSession = makeSession({
      partner: makePartner({
        restStartedAt: '2026-06-03T16:59:30.000Z',
        restDurationSec: 90,
      }),
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(partnerPanel().textContent).toContain('Partner Session')
    expect(partnerPanel().textContent).toContain('01:00')
    expect(partnerPanel().textContent).toContain('1/1 sets')
  })
})

describe('SessionView — partner set weight and reps', () => {
  const twoPartnerSets = () =>
    makePartner({
      setLogs: [
        makePartner().setLogs[0],
        {
          id: 'pl2',
          exerciseId: 'x1',
          order: 0,
          setNumber: 2,
          weight: 155,
          reps: 5,
          completed: false,
          rpe: null,
          coopSetId: null,
          createdByUserId: 'u2',
          exercise: { id: 'x1', name: 'Bench Press', restSeconds: 90 },
        },
      ],
    })

  it('renders a weight input and a reps input for each partner set', async () => {
    serverSession = makeSession({ partner: twoPartnerSets() })
    render(<SessionView sessionId="s1" />)
    await flush()

    const panel = screen.getByTestId('partner-panel')
    const inputs = within(panel).getAllByRole('spinbutton') as HTMLInputElement[]
    expect(inputs).toHaveLength(4)
    expect(inputs.map((input) => input.value)).toEqual(['155', '6', '155', '5'])
  })

  it('sends one PUT to the partner sets route on a weight change', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    const panel = screen.getByTestId('partner-panel')
    fireEvent.change(within(panel).getAllByRole('spinbutton')[0], { target: { value: '160' } })
    await flush()

    expect(partnerSetPuts()).toHaveLength(1)
    expect(partnerPutBody(0)).toEqual({ setId: 'pl1', weight: 160 })
  })

  it('sends one PUT to the partner sets route on a reps change', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    const panel = screen.getByTestId('partner-panel')
    fireEvent.change(within(panel).getAllByRole('spinbutton')[1], { target: { value: '7' } })
    await flush()

    expect(partnerSetPuts()).toHaveLength(1)
    expect(partnerPutBody(0)).toEqual({ setId: 'pl1', reps: 7 })
  })

  it('re-reads the session after the partner write', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()
    expect(sessionGets()).toHaveLength(1)

    const panel = screen.getByTestId('partner-panel')
    fireEvent.change(within(panel).getAllByRole('spinbutton')[0], { target: { value: '160' } })
    await flush()

    expect(partnerSetPuts()).toHaveLength(1)
    expect(sessionGets()).toHaveLength(2)
  })

  it('keeps the partner check on the toggle route and writes no weight or reps', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    const panel = screen.getByTestId('partner-panel')
    const check = panel.querySelector('.lucide-check')?.parentElement
    if (!(check instanceof HTMLElement)) throw new Error('no partner check element')

    // T51 makes the check a toggle button, so the click writes the completed flag only.
    expect(check.tagName).toBe('BUTTON')
    fireEvent.click(check)
    await flush()

    expect(partnerSetPuts()).toHaveLength(0)
    expect(setPuts()).toHaveLength(1)
    expect(setPutBody(0)).toEqual({ partnerSetId: 'pl1', completed: false })
    expect(sessionPuts()).toHaveLength(0)
  })

  it('keeps the caller set rows on the caller route', async () => {
    serverSession = makeSession({ partner: makePartner() })
    render(<SessionView sessionId="s1" />)
    await flush()

    const callerWeight = screen.getAllByDisplayValue('135')[0]
    fireEvent.change(callerWeight, { target: { value: '140' } })
    await flush()

    expect(setPuts()).toHaveLength(1)
    expect(setPutBody(0)).toEqual({ setId: 'l1', weight: 140 })
    expect(partnerSetPuts()).toHaveLength(0)
  })

  it('carries the mobile hook, the partner inputs and the partner toggle in the mobile source', () => {
    const panel = mobileSessionSource.match(/testID="partner-panel"([\s\S]*?)\{exerciseGroups\.map/)

    expect(mobileSessionSource).toContain('useUpdatePartnerSessionSet')
    expect(panel?.[1]).toContain('RNTextInput')
    expect(panel?.[1]).toContain('handleTogglePartnerSet')
  })

  it('sends an integer reps value from the mobile partner row', () => {
    const panel = mobileSessionSource.match(/testID="partner-panel"([\s\S]*?)\{exerciseGroups\.map/)

    // SetLog.reps is Int, so a float from the field makes Prisma throw and the twin mirror is lost.
    expect(panel?.[1]).toContain('parseInt(partnerDraftFor(s).reps, 10) || 0')
    expect(panel?.[1]).not.toContain('parseFloat(partnerDraftFor(s).reps)')
  })

  it('drops the mobile partner draft after the refetch resolves', () => {
    const handler = mobileSessionSource.match(/const handlePartnerSetUpdate = [\s\S]*?\n  \};/)

    // The draft outranks the server row, so a polled value from the partner stays hidden until the
    // draft entry is gone.
    expect(handler?.[0]).toMatch(/await refetch\(\)/)
    expect(handler?.[0]).toMatch(/setPartnerDraft\([\s\S]*delete next\[setId\]/)
  })
})

describe('SessionView — own rest timer persists', () => {
  it('writes restStartedAt and restDurationSec when the timer starts', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()

    expect(sessionPuts()).toHaveLength(1)
    expect(putBody(0)).toEqual({
      restStartedAt: '2026-06-03T17:00:00.000Z',
      restDurationSec: 90,
    })
  })

  it('writes null restStartedAt and restDurationSec when the timer is cancelled', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()
    fireEvent.click(within(screen.getByTestId('rest-timer-card')).getByText('Cancel'))
    await flush()

    expect(sessionPuts()).toHaveLength(2)
    expect(putBody(1)).toEqual({ restStartedAt: null, restDurationSec: null })
  })

  it('restores the countdown from the persisted start on a fresh mount', async () => {
    serverSession = makeSession({
      restStartedAt: '2026-06-03T16:59:30.000Z',
      restDurationSec: 90,
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(screen.getByText('Rest Timer')).toBeTruthy()
    expect(screen.getByText('01:00')).toBeTruthy()
  })

  it('keeps counting down from the persisted start across a poll tick', async () => {
    serverSession = makeSession({
      restStartedAt: '2026-06-03T16:59:30.000Z',
      restDurationSec: 90,
    })
    render(<SessionView sessionId="s1" />)
    await flush()

    expect(screen.getByText('01:00')).toBeTruthy()

    await flush(3000)

    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByText('00:57')).toBeTruthy()
  })
})

describe('SessionView — rest timer notification and failure', () => {
  it('does not notify when the running timer is cancelled', async () => {
    const titles = stubNotification('granted')
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()
    expect(screen.getByText('01:30')).toBeTruthy()

    fireEvent.click(within(screen.getByTestId('rest-timer-card')).getByText('Cancel'))
    await flush()

    expect(sessionPuts()).toHaveLength(2)
    expect(putBody(1)).toEqual({ restStartedAt: null, restDurationSec: null })
    expect(titles).toEqual([])
  })

  it('notifies when the running timer reaches zero', async () => {
    const titles = stubNotification('granted')
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()
    await flush(90_000)

    expect(titles).toEqual(['Rest timer done!'])
  })

  it('reverts the optimistic timer and reports the failure when the PUT rejects', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    try {
      render(<SessionView sessionId="s1" />)
      await flush()

      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url === '/api/sessions/s1' && init?.method === 'PUT') {
          throw new TypeError('Failed to fetch')
        }
        if (url === '/api/sessions/s1') return jsonResponse(serverSession)
        if (url === '/api/exercises') return jsonResponse([])
        return jsonResponse({})
      })

      fireEvent.click(screen.getByText('Start Timer'))
      await flush()
      await new Promise((resolve) => process.nextTick(resolve))

      expect(screen.queryByText('01:30')).toBeNull()
      expect(screen.getByTestId('rest-timer-card').textContent).toContain('Rest Timer')
      expect(toast.error).toHaveBeenCalledTimes(1)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('reverts the optimistic timer when the PUT answers 500', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/sessions/s1' && init?.method === 'PUT') {
        return jsonResponse({ error: 'boom' }, false, 500)
      }
      if (url === '/api/sessions/s1') return jsonResponse(serverSession)
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()

    expect(screen.queryByText('01:30')).toBeNull()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('restores the countdown when the cancel PUT rejects', async () => {
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()
    expect(screen.getByText('01:30')).toBeTruthy()

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/sessions/s1' && init?.method === 'PUT') {
        throw new TypeError('Failed to fetch')
      }
      if (url === '/api/sessions/s1') return jsonResponse(serverSession)
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    fireEvent.click(within(screen.getByTestId('rest-timer-card')).getByText('Cancel'))
    await flush()

    expect(screen.getByText('01:30')).toBeTruthy()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })
})

describe('SessionView — rest start ordering', () => {
  it('awaits the rest PUT before the poll GET so the timer survives', async () => {
    let resolvePut: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/sessions/s1' && init?.method === 'PUT') {
        return new Promise((resolve) => {
          resolvePut = resolve
        })
      }
      if (url === '/api/sessions/s1') return jsonResponse(serverSession)
      if (url === '/api/sessions/s1/sets' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return jsonResponse({ ...serverSession.setLogs[0], ...body })
      }
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    render(<SessionView sessionId="s1" />)
    await flush()

    const row = screen.getAllByDisplayValue('135')[0].closest('div')
    const check = row?.querySelector('button')
    if (!check) throw new Error('no set check button')

    fireEvent.click(check)
    await flush()

    // The GET must wait for the PUT: a GET that lands first returns the row the PUT has not
    // committed, and the timer disappears until the next poll.
    expect(sessionGets()).toHaveLength(1)

    await act(async () => {
      serverSession = makeSession({
        restStartedAt: '2026-06-03T17:00:00.000Z',
        restDurationSec: 90,
      })
      resolvePut?.(jsonResponse(serverSession))
    })
    await flush()

    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByText('01:30')).toBeTruthy()
  })

  it('keeps the countdown and stays silent when a poll lands mid-PUT with no rest start', async () => {
    const titles = stubNotification('granted')
    let resolvePut: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/sessions/s1' && init?.method === 'PUT') {
        return new Promise((resolve) => {
          resolvePut = resolve
        })
      }
      if (url === '/api/sessions/s1') return jsonResponse(serverSession)
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()
    expect(screen.getByText('01:30')).toBeTruthy()

    // The poll tick lands while the rest PUT is still open. A GET that answers now carries the row
    // the PUT has not committed, so it must not run: it would drop the countdown to 0 and fire a
    // false "Rest timer done!".
    await flush(3000)

    expect(sessionGets()).toHaveLength(1)
    expect(screen.getByText('01:27')).toBeTruthy()
    expect(titles).toEqual([])

    await act(async () => {
      serverSession = makeSession({
        restStartedAt: '2026-06-03T17:00:00.000Z',
        restDurationSec: 90,
      })
      resolvePut?.(jsonResponse(serverSession))
    })
    await flush()

    // The poll resumes once the PUT has committed.
    await flush(3000)
    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByText('01:24')).toBeTruthy()
    expect(titles).toEqual([])
  })

  it('keeps the countdown stopped when a poll lands mid-cancel', async () => {
    const titles = stubNotification('granted')
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(screen.getByText('Start Timer'))
    await flush()
    expect(screen.getByText('01:30')).toBeTruthy()

    let resolvePut: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/sessions/s1' && init?.method === 'PUT') {
        return new Promise((resolve) => {
          resolvePut = resolve
        })
      }
      if (url === '/api/sessions/s1') return jsonResponse(serverSession)
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    fireEvent.click(within(screen.getByTestId('rest-timer-card')).getByText('Cancel'))
    await flush()

    // The row still holds the start until the cancel commits, so a poll that lands now would put
    // the countdown back on screen for up to 3000 ms.
    await flush(3000)

    expect(sessionGets()).toHaveLength(1)
    expect(screen.getByTestId('rest-timer-card').textContent).not.toMatch(/\d{2}:\d{2}/)
    expect(titles).toEqual([])

    await act(async () => {
      serverSession = makeSession({ restStartedAt: null, restDurationSec: null })
      resolvePut?.(jsonResponse(serverSession))
    })
    await flush()

    await flush(3000)
    expect(sessionGets()).toHaveLength(2)
    expect(screen.getByTestId('rest-timer-card').textContent).not.toMatch(/\d{2}:\d{2}/)
    expect(titles).toEqual([])
  })

  it('resumes the poll when the poll GET settles before the rest PUT', async () => {
    let resolvePoll: ((value: unknown) => void) | null = null
    let resolvePut: ((value: unknown) => void) | null = null
    let gets = 0

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/sessions/s1' && init?.method === 'PUT') {
        return new Promise((resolve) => {
          resolvePut = resolve
        })
      }
      if (url === '/api/sessions/s1') {
        gets += 1
        if (gets === 1) return jsonResponse(serverSession)
        return new Promise((resolve) => {
          resolvePoll = resolve
        })
      }
      if (url === '/api/exercises') return jsonResponse([])
      return jsonResponse({})
    })

    render(<SessionView sessionId="s1" />)
    await flush()
    expect(sessionGets()).toHaveLength(1)

    // The 3000 ms tick opens a GET and leaves it open.
    await flush(3000)
    expect(sessionGets()).toHaveLength(2)

    // The user starts a rest while that GET is still open.
    fireEvent.click(screen.getByText('Start Timer'))
    await flush()
    expect(sessionPuts()).toHaveLength(1)
    expect(screen.getByText('01:30')).toBeTruthy()

    // The GET settles first, then the PUT. The PUT must not restore the flag the GET cleared.
    serverSession = makeSession({ restStartedAt: '2026-06-03T17:00:00.000Z', restDurationSec: 90 })
    await act(async () => {
      resolvePoll?.(jsonResponse(serverSession))
    })
    await flush()
    await act(async () => {
      resolvePut?.(jsonResponse(serverSession))
    })
    await flush()

    // Both requests are settled, so the next tick must poll again.
    await flush(3000)
    expect(sessionGets()).toHaveLength(3)
    expect(screen.getByText('01:24')).toBeTruthy()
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

  it('seeds the clock with useState(0) and never with Date.now()', () => {
    expect(sessionViewSource).toContain('const [nowMs, setNowMs] = useState(0)')
    expect(sessionViewSource).not.toContain('useState(Date.now())')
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

describe('SessionView — co-op E2E wait budget', () => {
  it('gives the partner-panel test a timeout larger than its wait budget', () => {
    const budget = Number(
      (coopSpecSource.match(/const COLD_ROUTE_TIMEOUT_MS = ([\d_]+)/) ?? [])[1]?.replace(/_/g, ''),
    )
    const timeout = Number(
      (coopSpecSource.match(/const E9_TEST_TIMEOUT_MS = ([\d_]+)/) ?? [])[1]?.replace(/_/g, ''),
    )

    expect(budget, 'COLD_ROUTE_TIMEOUT_MS is declared in e2e/coop.spec.ts').toBeGreaterThan(0)
    // A wait budget equal to the per-test timeout can never be spent: the test times out first.
    expect(timeout, 'E9_TEST_TIMEOUT_MS is declared in e2e/coop.spec.ts').toBeGreaterThan(budget)
    expect(coopSpecSource).toContain('test.setTimeout(E9_TEST_TIMEOUT_MS)')
  })
})

describe('SessionView — save shared preset', () => {
  const completedSession = (overrides: Record<string, unknown> = {}) =>
    makeSession({
      setLogs: makeSession().setLogs.map((set) => ({ ...set, completed: true })),
      ...overrides,
    })

  const finishButton = () => screen.getByRole('button', { name: /Finish Workout/ })
  const saveButton = () => screen.getByRole('button', { name: 'Save' })
  const nameField = () => screen.getByDisplayValue('Bench Press')

  it('opens the preset prompt on Finish for a co-op session', async () => {
    serverSession = completedSession()
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()

    expect(screen.getByText('Save shared preset')).toBeTruthy()
    expect(sessionPuts()).toHaveLength(0)
  })

  it('defaults the name field to the session name', async () => {
    serverSession = completedSession()
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()

    expect((nameField() as HTMLInputElement).value).toBe('Bench Press')
  })

  it('posts the preset and finishes on Save', async () => {
    serverSession = completedSession()
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()
    fireEvent.change(nameField(), { target: { value: 'Push Day' } })
    fireEvent.click(saveButton())
    await flush()

    expect(presetPosts).toEqual([{ sessionId: 's1', name: 'Push Day' }])
    expect(sessionPuts()).toHaveLength(1)
    expect(putBody(0)).toHaveProperty('finishedAt')
    expect(push).toHaveBeenCalledWith('/history')
  })

  it('keeps the prompt open when the preset save fails', async () => {
    presetStatus = 500
    serverSession = completedSession()
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()
    fireEvent.click(saveButton())
    await flush()

    expect(toast.error).toHaveBeenCalled()
    expect(screen.getByText('Save shared preset')).toBeTruthy()
    expect(sessionPuts()).toHaveLength(0)
    expect(push).not.toHaveBeenCalled()
  })

  it('finishes without saving on Skip', async () => {
    serverSession = completedSession()
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await flush()

    expect(presetPosts).toHaveLength(0)
    expect(sessionPuts()).toHaveLength(1)
    expect(push).toHaveBeenCalledWith('/history')
  })

  it('disables Save on an empty name', async () => {
    serverSession = completedSession()
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()
    fireEvent.change(nameField(), { target: { value: '' } })
    await flush()

    expect((saveButton() as HTMLButtonElement).disabled).toBe(true)
  })

  it('opens no prompt for a solo session', async () => {
    serverSession = completedSession({ coopSessionId: null })
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()

    expect(screen.queryByText('Save shared preset')).toBeNull()
    expect(presetPosts).toHaveLength(0)
    expect(sessionPuts()).toHaveLength(1)
    expect(push).toHaveBeenCalledWith('/history')
  })

  it('keeps the template prompt after the preset prompt', async () => {
    serverSession = completedSession({ templateId: 't1' })
    render(<SessionView sessionId="s1" />)
    await flush()

    fireEvent.click(finishButton())
    await flush()
    expect(screen.getByText('Save shared preset')).toBeTruthy()
    expect(screen.queryByText('Update Template?')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await flush()

    expect(screen.getByText('Update Template?')).toBeTruthy()
    expect(sessionPuts()).toHaveLength(0)
  })

  it('carries the mobile hook and the preset prompt in the mobile source', () => {
    expect(mobileSessionSource).toContain('useCreateCoopPreset')
    expect(mobileSessionSource).toContain('Save shared preset')
    expect(mobileSessionSource).toContain('Skip')
    expect(mobileSessionSource).toContain('coopSessionId')
  })
})
