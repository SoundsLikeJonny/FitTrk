// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: ReactNode } & Omit<
    AnchorHTMLAttributes<HTMLAnchorElement>,
    'href'
  >) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import { TodayView } from './today-view'

const todayViewSource = readFileSync(
  path.resolve(process.cwd(), 'app/(app)/today/_components/today-view.tsx'),
  'utf8',
)

const fetchMock = vi.fn()

// jsdom does not implement scrollIntoView (spec section 7), so the suite installs its own and
// removes it again after each test.
const scrollIntoView = vi.fn()
// The descriptor is saved before the stub lands, so afterEach can put the prototype back.
let scrollIntoViewDescriptor: PropertyDescriptor | undefined

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body }
}

const dailyLog = {
  id: 'l1',
  entries: [
    {
      id: 'e1',
      foodId: 'f1',
      multiplier: 1,
      amountG: 100,
      order: 0,
      food: {
        id: 'f1',
        name: 'Chicken',
        amountG: 100,
        cal: 165,
        fatG: 3.6,
        carbG: 0,
        proteinG: 31,
        typicalG: 100,
        presets: null,
      },
    },
  ],
}

const settings = {
  weightLb: 165,
  mode: 'cut',
  cutDeficit: 250,
  bulkSurplus: 250,
  calMultiplier: 12,
  proteinMultiplier: 1,
  proteinMinMultiplier: 0.7,
  fatMinMultiplier: 0.3,
  sex: 'male',
}

const foods = [dailyLog.entries[0].food]

const suggested = [
  {
    id: 'f1',
    name: 'Chicken',
    amountG: 100,
    cal: 165,
    fatG: 3.6,
    carbG: 0,
    proteinG: 31,
    typicalG: 150,
    presets: null,
    owner: 'starter',
  },
  {
    id: 'f3',
    name: 'Greek Yogurt',
    amountG: 170,
    cal: 100,
    fatG: 0,
    carbG: 6,
    proteinG: 17,
    typicalG: 170,
    presets: null,
    owner: 'mine',
  },
]

const accepted = {
  partnerId: 'u2',
  partnerName: 'Wife',
  status: 'accepted',
  direction: 'incoming',
  canWritePartnerLibrary: true,
  partnerCanWriteMyLibrary: true,
}

function dispatcher(
  partnership: unknown,
  log: typeof dailyLog = dailyLog,
  suggestedFoods: unknown = [],
) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/daily-log')) {
      // POST /api/daily-log answers with a single FoodEntry (app/api/daily-log/route.ts:96), not the
      // whole log, so the mock must not hand the component a log-shaped body for a write.
      if (init?.method === 'POST') return jsonResponse(log.entries[0])
      return jsonResponse(log)
    }
    if (url.startsWith('/api/foods/suggested')) return jsonResponse(suggestedFoods)
    if (url === '/api/settings') return jsonResponse(settings)
    if (url === '/api/foods') return jsonResponse(foods)
    if (url === '/api/partner') return jsonResponse({ partnership })
    return jsonResponse({})
  }
}

function mockPartner(partnership: unknown) {
  fetchMock.mockImplementation(dispatcher(partnership))
}

function logWith(coopGroupId: string | null) {
  return { ...dailyLog, entries: [{ ...dailyLog.entries[0], coopGroupId }] }
}

function mockLog(coopGroupId: string | null) {
  fetchMock.mockImplementation(dispatcher(null, logWith(coopGroupId)))
}

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(dispatcher(null))
  vi.stubGlobal('fetch', fetchMock)
  scrollIntoView.mockReset()
  scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Element.prototype.scrollIntoView = scrollIntoView
})

afterEach(() => {
  vi.unstubAllGlobals()
  if (scrollIntoViewDescriptor) {
    Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoViewDescriptor)
  } else {
    delete (Element.prototype as Partial<Element>).scrollIntoView
  }
})

function barRow(label: string) {
  const row = screen.getByText(label).closest('[data-state]')
  if (!(row instanceof HTMLElement)) throw new Error(`no bar row for ${label}`)
  return row
}

function postBody() {
  const call = fetchMock.mock.calls.find(
    ([input, init]) =>
      String(input) === '/api/daily-log' && (init as RequestInit | undefined)?.method === 'POST',
  )
  if (!call) throw new Error('no POST /api/daily-log')
  return JSON.parse(String((call[1] as RequestInit).body))
}

async function openAddSheet() {
  fireEvent.click(await screen.findByRole('button', { name: /Add Food/ }))
  // 'Chicken' names both the logged row and the food-list row, so pick the list row: it is the
  // one wrapped in the sheet's clickable `cursor-pointer` div.
  const matches = await screen.findAllByText('Chicken')
  const row = matches.find((el) => el.closest('.cursor-pointer'))
  if (!row) throw new Error('no Chicken row in the food list')
  fireEvent.click(row)
}

function shareSwitch() {
  return screen.getByRole('switch', { name: 'Share with partner' })
}

function partnerCalls() {
  return fetchMock.mock.calls.filter(([input]) => String(input) === '/api/partner')
}

function addSheet() {
  const el = document.querySelector('.fixed.inset-0')
  if (!(el instanceof HTMLElement)) throw new Error('no add-sheet backdrop')
  return el
}

// The sheet's scroll container is the sibling below the search header, not the header itself.
function searchList() {
  const el = addSheet().querySelector('.overflow-y-auto')
  if (!(el instanceof HTMLElement)) throw new Error('no search list')
  return el
}

function iconButton(icon: string) {
  const svg = addSheet().querySelector(`.lucide-${icon}`)
  const btn = svg?.closest('button')
  if (!(btn instanceof HTMLElement)) throw new Error(`no ${icon} button in the add sheet`)
  return btn
}

// The sheet holds two number inputs: the multiplier field first, the weight field second.
function weightSpinbutton() {
  const input = within(addSheet()).getAllByRole('spinbutton').at(-1)
  if (!(input instanceof HTMLInputElement)) throw new Error('no weight spinbutton')
  return input
}

// The header's next-day control precedes the entry list in document order, so it is the first
// chevron-right in the tree.
function nextDayButton() {
  const btn = document.querySelector('.lucide-chevron-right')?.closest('button')
  if (!(btn instanceof HTMLElement)) throw new Error('no next-day button')
  return btn
}

describe('TodayView — protein minimum', () => {
  it('imports MacroBar and no longer declares a local Bar', () => {
    expect(todayViewSource).toContain("import { MacroBar } from './macro-bar'")
    expect(todayViewSource).not.toContain('const Bar =')
  })

  it('renders the protein value with its minimum and the marker at 70%', async () => {
    render(<TodayView />)

    // calcTargets computes proteinMin as 165 * 0.7 = 115.49999999999999, so Math.round gives 115.
    expect(await screen.findByText('31 / 165 g (min 115)')).toBeInTheDocument()

    const track = screen.getByRole('progressbar', { name: 'Protein' })
    const row = track.closest('[data-state]')
    const marker = row?.querySelector<HTMLElement>('[data-min-marker]')

    expect(marker?.style.left).toBe('70%')
  })

  it('treats the printed minimum as reachable', async () => {
    // 115 is the number the bar prints for proteinMin 115.49999999999999, so it must clear the
    // threshold the state ladder applies.
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/daily-log')) {
        return jsonResponse({
          ...dailyLog,
          entries: [
            { ...dailyLog.entries[0], food: { ...dailyLog.entries[0].food, proteinG: 115 } },
          ],
        })
      }
      if (url === '/api/settings') return jsonResponse(settings)
      if (url === '/api/foods') return jsonResponse([])
      return jsonResponse({})
    })

    render(<TodayView />)

    expect(await screen.findByText('115 / 165 g (min 115)')).toBeInTheDocument()
    expect(barRow('Protein').getAttribute('data-state')).toBe('at-min')
  })
})

describe('TodayView — other bars unchanged', () => {
  it('keeps the calories, fat and carbs rows free of a minimum', async () => {
    render(<TodayView />)

    expect(await screen.findByText('165/1730')).toBeInTheDocument()
    for (const label of ['Calories', 'Fat (g) min', 'Carbs (g)']) {
      expect(barRow(label).textContent).not.toContain('(min')
    }
  })
})

describe('TodayView — share toggle', () => {
  it('renders one Share with partner switch for an accepted partnership', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    expect(screen.getAllByRole('switch', { name: 'Share with partner' })).toHaveLength(1)
  })

  it('names the switch explicitly with aria-labelledby', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    const sw = screen.getByRole('switch', { name: 'Share with partner' })
    expect(sw).toHaveAttribute('aria-labelledby', 'coop-share-label')
    expect(document.getElementById('coop-share-label')?.textContent).toBe('Share with partner')
  })

  it('sits after the Weight (g) input and before the nutrition preview', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    // Anchored on the input itself, not on its label, so a control wedged between the two fails.
    const weight = weightSpinbutton()
    expect(weight).toHaveValue(100)
    const preview = screen.getByText('cal').closest('.grid')
    if (!(preview instanceof HTMLElement)) throw new Error('no nutrition preview grid')
    const sw = shareSwitch()

    expect(weight.compareDocumentPosition(sw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sw.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is unchecked on first render', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    expect(shareSwitch()).not.toBeChecked()
  })

  it('returns to unchecked after the sheet is closed and reopened', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    const sw = shareSwitch()
    fireEvent.click(sw)
    expect(sw).toBeChecked()

    const backdrop = sw.closest('.fixed')
    if (!(backdrop instanceof HTMLElement)) throw new Error('no sheet backdrop')
    fireEvent.click(backdrop)

    await openAddSheet()
    expect(shareSwitch()).not.toBeChecked()
  })

  it('resets the toggle when the sheet is closed by any of its close controls', async () => {
    mockPartner(accepted)
    render(<TodayView />)

    const closePaths: Array<[string, () => void]> = [
      ['backdrop', () => fireEvent.click(addSheet())],
      ['header X', () => fireEvent.click(iconButton('x'))],
      ['back chevron', () => fireEvent.click(iconButton('chevron-left'))],
      [
        'list X',
        () => {
          fireEvent.click(iconButton('chevron-left'))
          fireEvent.click(iconButton('x'))
        },
      ],
    ]

    for (const [name, close] of closePaths) {
      await openAddSheet()
      fireEvent.click(shareSwitch())
      expect(shareSwitch(), name).toBeChecked()

      close()
      await waitFor(() => expect(screen.queryByRole('switch'), name).toBeNull())

      await openAddSheet()
      expect(shareSwitch(), name).not.toBeChecked()

      fireEvent.click(addSheet())
      await waitFor(() => expect(screen.queryByRole('switch'), name).toBeNull())
    }
  })

  it('renders no switch without a partnership', async () => {
    mockPartner(null)
    render(<TodayView />)
    await openAddSheet()

    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('renders no switch while the partnership is pending', async () => {
    mockPartner({ ...accepted, status: 'pending' })
    render(<TodayView />)
    await openAddSheet()

    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('renders no switch when the partnership is declined', async () => {
    mockPartner({ ...accepted, status: 'declined' })
    render(<TodayView />)
    await openAddSheet()

    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('renders no switch and no crash when the partner fetch rejects', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/daily-log')) return jsonResponse(dailyLog)
      if (url === '/api/settings') return jsonResponse(settings)
      if (url === '/api/foods') return jsonResponse(foods)
      if (url === '/api/partner') throw new TypeError('Failed to fetch')
      return jsonResponse({})
    })

    render(<TodayView />)
    await openAddSheet()

    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.getByRole('button', { name: /Add to Log/ })).toBeInTheDocument()
  })

  it('renders no switch in edit mode', async () => {
    mockPartner(accepted)
    render(<TodayView />)

    fireEvent.click(await screen.findByText('Chicken'))
    fireEvent.click(await screen.findByRole('button', { name: /Edit/ }))

    expect(screen.getByText('Save Changes')).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('reads the partnership exactly once per mount', async () => {
    mockPartner(accepted)
    render(<TodayView />)

    await screen.findByText('165/1730')
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([input]) => String(input) === '/api/partner'),
      ).toHaveLength(1),
    )
  })

  it('does not refetch the partnership when the date changes', async () => {
    mockPartner(accepted)
    render(<TodayView />)

    await screen.findByText('165/1730')
    await waitFor(() => expect(partnerCalls()).toHaveLength(1))

    const before = screen.getByRole('heading', { level: 1 }).textContent
    fireEvent.click(nextDayButton())
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).not.toBe(before),
    )
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([input]) =>
          String(input).startsWith('/api/daily-log?date='),
        ).length,
      ).toBeGreaterThan(1),
    )

    expect(partnerCalls()).toHaveLength(1)
  })
})

describe('TodayView — coop request shape', () => {
  it('sends coop: true when the toggle is on', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(shareSwitch())
    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect(postBody().coop).toBe(true))
  })

  it('omits the coop key when the toggle is untouched', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect('coop' in postBody()).toBe(false))
  })

  it('still sends date, foodId, multiplier and amountG in both cases', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))
    await waitFor(() => expect(postBody()).toBeTruthy())

    const off = postBody()
    expect(off.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(off.foodId).toBe('f1')
    expect(off.multiplier).toBe(1)
    expect(off.amountG).toBe(100)

    cleanup()
    fetchMock.mockClear()

    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(shareSwitch())
    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))
    await waitFor(() => expect(postBody()).toBeTruthy())

    const on = postBody()
    expect(on.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(on.foodId).toBe('f1')
    expect(on.multiplier).toBe(1)
    expect(on.amountG).toBe(100)
  })
})

describe('TodayView — shared badge', () => {
  it('renders a Shared badge for an entry with a coopGroupId', async () => {
    mockLog('g1')
    render(<TodayView />)

    expect((await screen.findByText('Shared')).textContent).toBe('Shared')
  })

  it('renders no Shared badge for an entry without a coopGroupId', async () => {
    mockLog(null)
    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(screen.queryByText('Shared')).toBeNull()
  })

  it('builds the badge from design tokens only', async () => {
    mockLog('g1')
    render(<TodayView />)

    const className = (await screen.findByText('Shared')).className
    expect(className).toContain('border-border')
    expect(className).toContain('text-muted-foreground')
    expect(className).not.toContain('bg-card')
    expect(className).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(className).not.toMatch(/rgba?\(/i)
  })

  it('hides the badge icon from assistive tech', async () => {
    mockLog('g1')
    render(<TodayView />)

    const badge = await screen.findByText('Shared')
    expect(badge.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(badge.textContent).toBe('Shared')
  })
})

describe('TodayView — no-partner degrade', () => {
  it('shows no badge and no error when the route degrades to a single row', async () => {
    fetchMock.mockImplementation(dispatcher(accepted, logWith(null)))

    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(shareSwitch())
    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect(postBody().coop).toBe(true))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Add to Log/ })).toBeNull())
    expect(screen.queryByText('Shared')).toBeNull()
    expect(screen.queryByText(/failed|error/i)).toBeNull()
  })
})

describe('TodayView — keyboard occlusion', () => {
  it('caps the add-food sheet with a dvh height, not a vh height', async () => {
    render(<TodayView />)
    fireEvent.click(await screen.findByRole('button', { name: /Add Food/ }))

    const panel = addSheet().firstElementChild
    if (!(panel instanceof HTMLElement)) throw new Error('no add-food panel')

    expect(panel.className).toContain('max-h-[80dvh]')
    expect(panel.className).not.toMatch(/max-h-\[\d+vh\]/)
    expect(todayViewSource).not.toContain('80vh')
  })

  it('scrolls the search list to the top when the search field takes focus', async () => {
    render(<TodayView />)
    fireEvent.click(await screen.findByRole('button', { name: /Add Food/ }))

    const input = screen.getByPlaceholderText('Search foods...')
    const list = searchList()
    // The field sits in the sheet header, outside the list, so the list must scroll, not the field.
    Object.defineProperty(list, 'scrollTop', { value: 400, writable: true, configurable: true })

    fireEvent.focus(input)

    expect(list.scrollTop).toBe(0)
  })

  it('keeps the searchListRef reset that the focus handler must not replace', () => {
    expect(todayViewSource).toContain('const searchListRef = useRef<HTMLDivElement>(null)')
    expect(todayViewSource).toContain('searchListRef.current.scrollTop = 0')
  })
})

describe('TodayView — source', () => {
  it('declares coopGroupId on Entry alongside the existing fields', () => {
    expect(todayViewSource).toContain('coopGroupId: string | null')
    for (const field of [
      'id: string',
      'foodId: string',
      'multiplier: number',
      'amountG: number | null',
      'order: number',
      'food: FoodItem',
    ]) {
      expect(todayViewSource).toContain(field)
    }
  })

  it('keeps the new state deterministic and free of browser globals', () => {
    expect(todayViewSource).not.toContain('Date.now(')
    expect(todayViewSource).not.toContain('Math.random(')
    expect(todayViewSource).not.toContain('window.')
    expect(todayViewSource).not.toContain('localStorage')
    expect(todayViewSource).toContain('useState<PartnerState | null>(null)')
    expect(todayViewSource).toContain('const [coop, setCoop] = useState(false)')
  })

  it('resets the coop toggle inside the shared close helper', () => {
    const helper = todayViewSource.match(/const closeAddSheet = \(\) => \{[\s\S]*?\n  \}/)?.[0] ?? ''
    expect(helper).toContain('setShowAdd(false)')
    expect(helper).toContain('setCoop(false)')
    // one definition plus four close controls: backdrop, header X, back chevron, list X
    expect(todayViewSource.match(/closeAddSheet/g) ?? []).toHaveLength(5)
  })
})

function mockSuggested(list: unknown) {
  fetchMock.mockImplementation(dispatcher(null, dailyLog, list))
}

describe('TodayView — suggested foods fetch', () => {
  it('requests the suggested foods in the same batch as the daily log', async () => {
    render(<TodayView />)

    await screen.findByText('165/1730')

    const urls = fetchMock.mock.calls.map(([input]) => String(input))
    expect(urls).toContain('/api/foods/suggested?limit=6')
    expect(urls.indexOf('/api/foods/suggested?limit=6')).toBe(urls.indexOf('/api/foods') + 1)
  })
})

function suggestedRow() {
  return document.querySelector('[data-testid="suggested-row"]')
}

function entryList() {
  return document.querySelector('[data-testid="entry-list"]')
}

describe('TodayView — suggested row placement', () => {
  it('sits after the macro card and before the entry list', async () => {
    mockSuggested(suggested)
    render(<TodayView />)

    await screen.findByText('165/1730')
    const row = suggestedRow()
    const list = entryList()
    if (!(row instanceof HTMLElement)) throw new Error('no suggested row')
    if (!(list instanceof HTMLElement)) throw new Error('no entry list')

    const macroCard = barRow('Calories')
    expect(macroCard.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

function chips() {
  const row = suggestedRow()
  if (!(row instanceof HTMLElement)) throw new Error('no suggested row')
  return within(row).getAllByRole('button')
}

describe('TodayView — suggested chips', () => {
  it('shows each food name and its typical calories', async () => {
    mockSuggested(suggested)
    render(<TodayView />)

    await screen.findByText('165/1730')
    const labels = chips().map((chip) => chip.textContent)

    // Chicken: 165 cal per 100 g at a 150 g typical serving -> 247.5 -> 248.
    expect(labels[0]).toContain('Chicken')
    expect(labels[0]).toContain('248 cal')
    // Greek Yogurt: 100 cal per 170 g at a 170 g typical serving -> 100.
    expect(labels[1]).toContain('Greek Yogurt')
    expect(labels[1]).toContain('100 cal')
  })
})

describe('TodayView — suggested chip tap', () => {
  it('logs one typical serving through POST /api/daily-log', async () => {
    mockSuggested(suggested)
    render(<TodayView />)

    await screen.findByText('165/1730')
    fireEvent.click(chips()[0])

    await waitFor(() => expect(postBody()).toBeTruthy())
    const body = postBody()
    expect(body.foodId).toBe('f1')
    expect(body.multiplier).toBe(1)
    expect(body.amountG).toBe(150)
    expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('TodayView — suggested empty state', () => {
  it('renders no suggested row for an empty list', async () => {
    mockSuggested([])
    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(suggestedRow()).toBeNull()
  })
})

function mockSuggestedRejects() {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith('/api/foods/suggested')) throw new Error('network down')
    return dispatcher(null)(input, init)
  })
}

describe('TodayView — suggested fetch failure', () => {
  it('renders no row and keeps the page when the suggested fetch rejects', async () => {
    mockSuggestedRejects()
    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(suggestedRow()).toBeNull()
    expect(entryList()).not.toBeNull()
  })

  it('renders no row when the suggested body is not an array', async () => {
    mockSuggested({ error: 'Unauthorized' })
    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(suggestedRow()).toBeNull()
    expect(entryList()).not.toBeNull()
  })

  it('clears the row when a later suggested fetch answers non-ok', async () => {
    let suggestedCalls = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('/api/foods/suggested')) {
        suggestedCalls += 1
        if (suggestedCalls > 1) {
          return { ok: false, status: 500, json: async () => ({ error: 'Server error' }) }
        }
        return jsonResponse(suggested)
      }
      return dispatcher(null)(input, init)
    })

    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(suggestedRow()).not.toBeNull()

    fireEvent.click(nextDayButton())

    await waitFor(() => expect(suggestedRow()).toBeNull())
    expect(entryList()).not.toBeNull()
  })

  it('clears the row and keeps the page when a later suggested body is not JSON', async () => {
    let suggestedCalls = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('/api/foods/suggested')) {
        suggestedCalls += 1
        if (suggestedCalls > 1) {
          return {
            ok: true,
            status: 200,
            json: async () => {
              throw new SyntaxError('Unexpected token < in JSON at position 0')
            },
          }
        }
        return jsonResponse(suggested)
      }
      return dispatcher(null)(input, init)
    })

    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(suggestedRow()).not.toBeNull()

    fireEvent.click(nextDayButton())

    await waitFor(() => expect(suggestedRow()).toBeNull())
    expect(entryList()).not.toBeNull()
  })
  it('clears the row and keeps the page when a later daily-log body is not JSON', async () => {
    let logCalls = 0
    let suggestedCalls = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('/api/daily-log')) {
        logCalls += 1
        if (logCalls > 1) {
          return {
            ok: true,
            status: 200,
            json: async () => {
              throw new SyntaxError('Unexpected token < in JSON at position 0')
            },
          }
        }
      }
      if (String(input).startsWith('/api/foods/suggested')) {
        suggestedCalls += 1
        // The new day ranks nothing, so the row must go. A parse that throws before setSuggested
        // runs would leave the previous day's list on screen.
        if (suggestedCalls > 1) return jsonResponse([])
      }
      return dispatcher(null, dailyLog, suggested)(input, init)
    })

    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(suggestedRow()).not.toBeNull()

    fireEvent.click(nextDayButton())

    await waitFor(() => expect(suggestedRow()).toBeNull())
    expect(entryList()).not.toBeNull()
  })
})

describe('TodayView — suggested row tokens', () => {
  it('builds the suggested row from design tokens only', async () => {
    mockSuggested(suggested)
    render(<TodayView />)

    await screen.findByText('165/1730')
    const row = suggestedRow()
    if (!(row instanceof HTMLElement)) throw new Error('no suggested row')

    expect(row.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(row.innerHTML).not.toMatch(/rgba?\(/i)
  })
})
