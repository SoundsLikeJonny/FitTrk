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

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { TodayView } from './today-view'
import { toast } from 'sonner'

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

const suggestedFoods = [
  {
    id: 'f4',
    name: 'Greek Yogurt',
    amountG: 100,
    cal: 59,
    fatG: 0.4,
    carbG: 3.6,
    proteinG: 10,
    typicalG: 170,
    presets: null,
    owner: 'starter',
    count: 5,
    lastLoggedAt: '2026-12-28',
  },
  {
    id: 'f5',
    name: 'Oats',
    amountG: 100,
    cal: 380,
    fatG: 7,
    carbG: 60,
    proteinG: 13,
    typicalG: 40,
    presets: null,
    owner: 'mine',
    count: 3,
    lastLoggedAt: '2026-12-27',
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

// The partner's own targets, as GET /api/daily-log/partner projects them from the partner's
// UserSettings: 140 lb, bulk, female. The caller's own row answers 1730 calories, so a card that
// leaked the caller targets cannot print 1812.
const partnerTargets = {
  maintenance: 1512,
  calorieMax: 1812,
  proteinTarget: 119,
  proteinMin: 83.3,
  fatMin: 42,
  carbTarget: 239.5,
  cutDeficit: 250,
}

const partnerDay = {
  partnerName: 'Wife',
  targets: partnerTargets,
  entries: [
    {
      id: 'pe1',
      foodId: 'pf1',
      multiplier: 1,
      amountG: 100,
      order: 0,
      coopGroupId: null,
      food: {
        id: 'pf1',
        name: 'Partner Rice',
        amountG: 100,
        cal: 512,
        fatG: 19,
        carbG: 63,
        proteinG: 27,
        typicalG: 100,
        presets: null,
      },
    },
  ],
}

function dispatcher(
  partnership: unknown,
  log: typeof dailyLog = dailyLog,
  suggested: unknown = [],
  partner: unknown = partnerDay,
) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    // The partner delete comes before the partner day read: the `/api/daily-log/partner` prefix
    // match would swallow the delete and answer with the day body.
    if (url.startsWith('/api/daily-log/partner/') && init?.method === 'DELETE') {
      return jsonResponse({ success: true })
    }
    // The partner branch comes first: the `/api/daily-log` prefix match would swallow it.
    if (url.startsWith('/api/daily-log/partner')) return jsonResponse(partner)
    if (url.startsWith('/api/daily-log')) {
      // POST /api/daily-log answers with a single FoodEntry (app/api/daily-log/route.ts:96), not the
      // whole log, so the mock must not hand the component a log-shaped body for a write.
      if (init?.method === 'POST') return jsonResponse(log.entries[0])
      return jsonResponse(log)
    }
    if (url === '/api/settings') return jsonResponse(settings)
    if (url === '/api/foods/suggested') return jsonResponse(suggested)
    if (url === '/api/foods') return jsonResponse(foods)
    if (url === '/api/partner') return jsonResponse({ partnership })
    return jsonResponse({})
  }
}

function mockPartner(partnership: unknown) {
  fetchMock.mockImplementation(dispatcher(partnership))
}

function mockSuggested(suggested: unknown) {
  fetchMock.mockImplementation(dispatcher(null, dailyLog, suggested))
}

function suggestedStrip() {
  const el = document.querySelector('[data-suggested-strip]')
  if (!(el instanceof HTMLElement)) throw new Error('no suggested strip')
  return el
}

// The entry list container holds no text when the log is empty, so the empty-log case anchors on
// the container itself rather than on a row.
function entryList() {
  const el = document.querySelector('[data-entry-list]')
  if (!(el instanceof HTMLElement)) throw new Error('no entry list container')
  return el
}

function logReads() {
  return fetchMock.mock.calls.filter(([input]) =>
    String(input).startsWith('/api/daily-log?date='),
  )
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

function recipientGroup() {
  return screen.getByRole('radiogroup', { name: 'Who is this for?' })
}

function recipientRadio(name: string) {
  return within(recipientGroup()).getByRole('radio', { name })
}

function checkedRadios() {
  return within(recipientGroup())
    .getAllByRole('radio')
    .filter((radio) => radio.getAttribute('aria-checked') === 'true')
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

describe('TodayView — recipient control', () => {
  it('renders one radiogroup with Just me, Both and Wife only for an accepted partnership', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    const group = recipientGroup()
    expect(within(group).getAllByRole('radio')).toHaveLength(3)
    expect(within(group).getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
      'Just me',
      'Both',
      'Wife only',
    ])
  })

  it('falls back to Partner only when the partner name is null', async () => {
    mockPartner({ ...accepted, partnerName: null })
    render(<TodayView />)
    await openAddSheet()

    expect(recipientRadio('Partner only')).toBeInTheDocument()
    expect(within(recipientGroup()).queryByRole('radio', { name: 'Wife only' })).toBeNull()
  })

  it('names the radiogroup explicitly with aria-labelledby', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    const group = recipientGroup()
    expect(group).toHaveAttribute('aria-labelledby', 'coop-recipient-label')
    expect(document.getElementById('coop-recipient-label')?.textContent).toBe('Who is this for?')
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
    const group = recipientGroup()

    expect(weight.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(group.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('starts on Just me and sends no coop key and no coopFor key', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    expect(recipientRadio('Just me')).toBeChecked()
    expect(recipientRadio('Both')).not.toBeChecked()
    expect(recipientRadio('Wife only')).not.toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect(postBody()).toBeTruthy())
    expect('coop' in postBody()).toBe(false)
    expect('coopFor' in postBody()).toBe(false)
  })

  it('marks exactly one radio as checked', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    expect(checkedRadios()).toHaveLength(1)
    expect(checkedRadios()[0].textContent).toBe('Just me')

    fireEvent.click(recipientRadio('Both'))

    expect(checkedRadios()).toHaveLength(1)
    expect(checkedRadios()[0].textContent).toBe('Both')
  })

  it('keeps one tab stop in the radiogroup and moves it with the selection', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    expect(recipientRadio('Just me')).toHaveAttribute('tabindex', '0')
    expect(recipientRadio('Both')).toHaveAttribute('tabindex', '-1')
    expect(recipientRadio('Wife only')).toHaveAttribute('tabindex', '-1')

    fireEvent.click(recipientRadio('Wife only'))

    expect(recipientRadio('Just me')).toHaveAttribute('tabindex', '-1')
    expect(recipientRadio('Both')).toHaveAttribute('tabindex', '-1')
    expect(recipientRadio('Wife only')).toHaveAttribute('tabindex', '0')
  })

  it('moves the selection and the focus with the arrow keys', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    recipientRadio('Just me').focus()

    // fireEvent answers false when the handler called preventDefault, so the arrow must not scroll.
    expect(fireEvent.keyDown(recipientRadio('Just me'), { key: 'ArrowRight' })).toBe(false)
    expect(recipientRadio('Both')).toBeChecked()
    expect(recipientRadio('Both')).toHaveFocus()
    expect(recipientRadio('Both')).toHaveAttribute('tabindex', '0')

    fireEvent.keyDown(recipientRadio('Both'), { key: 'ArrowDown' })
    expect(recipientRadio('Wife only')).toBeChecked()
    expect(recipientRadio('Wife only')).toHaveFocus()

    fireEvent.keyDown(recipientRadio('Wife only'), { key: 'ArrowRight' })
    expect(recipientRadio('Just me')).toBeChecked()
    expect(recipientRadio('Just me')).toHaveFocus()

    fireEvent.keyDown(recipientRadio('Just me'), { key: 'ArrowLeft' })
    expect(recipientRadio('Wife only')).toBeChecked()
    expect(recipientRadio('Wife only')).toHaveFocus()

    fireEvent.keyDown(recipientRadio('Wife only'), { key: 'ArrowUp' })
    expect(recipientRadio('Both')).toBeChecked()
    expect(recipientRadio('Both')).toHaveFocus()

    // A key that is not an arrow must leave the selection and the focus where they are.
    fireEvent.keyDown(recipientRadio('Both'), { key: 'Tab' })
    fireEvent.keyDown(recipientRadio('Both'), { key: 'a' })
    fireEvent.keyDown(recipientRadio('Both'), { key: 'Enter' })

    expect(recipientRadio('Both')).toBeChecked()
    expect(recipientRadio('Both')).toHaveFocus()
  })

  it('sends coop true and no coopFor key on Both', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(recipientRadio('Both'))
    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect(postBody().coop).toBe(true))
    expect('coopFor' in postBody()).toBe(false)
  })

  it('sends coop true and coopFor partner on Wife only', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(recipientRadio('Wife only'))
    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect(postBody().coop).toBe(true))
    expect(postBody().coopFor).toBe('partner')
  })

  it('returns to Just me after the sheet is closed and reopened', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(recipientRadio('Both'))
    expect(recipientRadio('Both')).toBeChecked()

    const backdrop = recipientGroup().closest('.fixed')
    if (!(backdrop instanceof HTMLElement)) throw new Error('no sheet backdrop')
    fireEvent.click(backdrop)

    await openAddSheet()
    expect(recipientRadio('Just me')).toBeChecked()
  })

  it('resets the recipient when the sheet is closed by any of its close controls', async () => {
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
      fireEvent.click(recipientRadio('Wife only'))
      expect(recipientRadio('Wife only'), name).toBeChecked()

      close()
      await waitFor(() => expect(screen.queryByRole('radiogroup'), name).toBeNull())

      await openAddSheet()
      expect(recipientRadio('Just me'), name).toBeChecked()

      fireEvent.click(addSheet())
      await waitFor(() => expect(screen.queryByRole('radiogroup'), name).toBeNull())
    }
  })

  it('resets the recipient to Just me after a successful add', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(recipientRadio('Wife only'))
    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect(screen.queryByRole('button', { name: /Add to Log/ })).toBeNull())

    await openAddSheet()
    expect(recipientRadio('Just me')).toBeChecked()
  })

  it('renders no radiogroup without a partnership', async () => {
    mockPartner(null)
    render(<TodayView />)
    await openAddSheet()

    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('renders no radiogroup while the partnership is pending', async () => {
    mockPartner({ ...accepted, status: 'pending' })
    render(<TodayView />)
    await openAddSheet()

    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('renders no radiogroup when the partnership is declined', async () => {
    mockPartner({ ...accepted, status: 'declined' })
    render(<TodayView />)
    await openAddSheet()

    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('renders no radiogroup and no crash when the partner fetch rejects', async () => {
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

    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.getByRole('button', { name: /Add to Log/ })).toBeInTheDocument()
  })

  it('renders no radiogroup in edit mode', async () => {
    mockPartner(accepted)
    render(<TodayView />)

    fireEvent.click(await screen.findByText('Chicken'))
    fireEvent.click(await screen.findByRole('button', { name: /Edit/ }))

    expect(screen.getByText('Save Changes')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).toBeNull()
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

describe('TodayView — recipient body parity with mobile', () => {
  const mobilePickerSource = readFileSync(
    path.resolve(process.cwd(), 'mobile/app/food-picker.tsx'),
    'utf8',
  )

  // The two surfaces cannot share a module: mobile/ is a separate package with no test runner, so
  // the pin is on the extracted expression. A drift in either copy fails this test.
  function recipientBodyOf(source: string, file: string) {
    const match = source.match(/const recipientBody =[\s\S]*?=>\s*([^\n;]+)/)
    if (!match) throw new Error(`no recipientBody in ${file}`)
    return new Function('recipient', `return (${match[1]})`) as (recipient: string) => unknown
  }

  function expectBodies(build: (recipient: string) => unknown) {
    const keys = (recipient: string) => Object.keys(build(recipient) as Record<string, unknown>)

    expect(build('me')).toEqual({})
    expect(keys('me')).toEqual([])
    expect(build('both')).toEqual({ coop: true })
    expect(keys('both')).toEqual(['coop'])
    expect(build('partner')).toEqual({ coop: true, coopFor: 'partner' })
    expect(keys('partner')).toEqual(['coop', 'coopFor'])
  }

  it('builds the same three bodies on both surfaces', () => {
    const web = recipientBodyOf(todayViewSource, 'today-view.tsx')
    const mobile = recipientBodyOf(mobilePickerSource, 'food-picker.tsx')

    for (const build of [web, mobile]) expectBodies(build)
  })

  // toEqual ignores an undefined-valued property, so the key list is asserted too. A copy that
  // answers `{ coop: true, coopFor: undefined }` for 'both' drifts past toEqual alone.
  it('rejects a copy that carries an undefined-valued key', () => {
    const drifting = (recipient: string) =>
      recipient === 'me'
        ? {}
        : recipient === 'both'
          ? { coop: true, coopFor: undefined }
          : { coop: true, coopFor: 'partner' }

    expect(() => expectBodies(drifting)).toThrow()
  })
})

describe('TodayView — coop request shape', () => {
  it('sends coop: true when Both is selected', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    fireEvent.click(recipientRadio('Both'))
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

    fireEvent.click(recipientRadio('Both'))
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

    fireEvent.click(recipientRadio('Both'))
    fireEvent.click(screen.getByRole('button', { name: /Add to Log/ }))

    await waitFor(() => expect(postBody().coop).toBe(true))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Add to Log/ })).toBeNull())
    expect(screen.queryByText('Shared')).toBeNull()
    expect(screen.queryByText(/failed|error/i)).toBeNull()
  })
})

describe('TodayView — suggested strip', () => {
  it('renders the suggested strip below the entry list and above Add Food', async () => {
    mockSuggested(suggestedFoods)
    render(<TodayView />)

    const strip = await waitFor(suggestedStrip)
    expect(within(strip).getAllByRole('button')).toHaveLength(2)
    expect(within(strip).getByText('Greek Yogurt')).toBeInTheDocument()
    expect(within(strip).getByText('Oats')).toBeInTheDocument()

    const loggedRow = screen.getByText('Chicken')
    expect(
      strip.compareDocumentPosition(loggedRow) & Node.DOCUMENT_POSITION_PRECEDING
    ).toBeTruthy()

    const addFood = screen.getByRole('button', { name: /Add Food/ })
    expect(
      strip.compareDocumentPosition(addFood) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('renders the strip after an empty entry list', async () => {
    fetchMock.mockImplementation(dispatcher(null, { ...dailyLog, entries: [] }, suggestedFoods))
    render(<TodayView />)

    const strip = await waitFor(suggestedStrip)
    const list = entryList()
    expect(list.textContent).toBe('')
    expect(
      strip.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_PRECEDING
    ).toBeTruthy()
  })

  it('hides the strip when the list is empty', async () => {
    mockSuggested([])
    render(<TodayView />)

    await screen.findByText('165/1730')
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([input]) => String(input) === '/api/foods/suggested'),
      ).toHaveLength(1),
    )
    expect(document.querySelector('[data-suggested-strip]')).toBeNull()
  })

  it('separates the count from the grams with the multiplication sign', async () => {
    mockSuggested(suggestedFoods)
    render(<TodayView />)

    const strip = await waitFor(suggestedStrip)
    expect(within(strip).getByText('5× · 170g')).toBeInTheDocument()
    expect(within(strip).getByText('3× · 40g')).toBeInTheDocument()
  })

  it('quick-add posts multiplier 1 and refetches', async () => {
    mockSuggested(suggestedFoods)
    render(<TodayView />)

    const strip = await waitFor(suggestedStrip)
    const readsBefore = logReads().length
    fireEvent.click(within(strip).getByText('Greek Yogurt'))

    await waitFor(() => expect(postBody()).toBeTruthy())
    const body = postBody()
    expect(body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      foodId: 'f4',
      multiplier: 1,
      amountG: null,
    })
    expect('coop' in body).toBe(false)
    await waitFor(() => expect(logReads().length).toBeGreaterThan(readsBefore))
  })
})

describe('TodayView — a failing suggested read stays off the page', () => {
  it('keeps the entries and the macro card, and leaks no unhandled rejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    try {
      fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.startsWith('/api/daily-log')) return jsonResponse(dailyLog)
        if (url === '/api/settings') return jsonResponse(settings)
        if (url === '/api/foods') return jsonResponse(foods)
        if (url === '/api/foods/suggested') throw new TypeError('Failed to fetch')
        if (url === '/api/partner') return jsonResponse({ partnership: null })
        return jsonResponse({})
      })

      render(<TodayView />)

      expect(await screen.findByText('165/1730')).toBeInTheDocument()
      expect(screen.getByText('Chicken')).toBeInTheDocument()
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/foods/suggested'))
      // Let the rejected promise settle before asking whether it escaped.
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(unhandled).toHaveLength(0)
      expect(document.querySelector('[data-suggested-strip]')).toBeNull()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})

describe('TodayView — a failed quick-add is reported', () => {
  function strip() {
    const el = document.querySelector('[data-suggested-strip]')
    if (!(el instanceof HTMLElement)) throw new Error('no suggested strip')
    return el
  }

  function stubPostFailure(response: { ok: boolean; status: number; json: () => Promise<unknown> }) {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/daily-log' && init?.method === 'POST') return response
      if (url.startsWith('/api/daily-log')) return jsonResponse(dailyLog)
      if (url === '/api/settings') return jsonResponse(settings)
      if (url === '/api/foods/suggested') return jsonResponse(suggestedFoods)
      if (url === '/api/foods') return jsonResponse(foods)
      if (url === '/api/partner') return jsonResponse({ partnership: null })
      return jsonResponse({})
    })
  }

  it('calls toast.error with the route error when the daily-log post fails', async () => {
    stubPostFailure({ ok: false, status: 500, json: async () => ({ error: 'Unavailable' }) })
    render(<TodayView />)

    fireEvent.click(within(await waitFor(strip)).getByText('Greek Yogurt'))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unavailable'))
    expect(within(strip()).getAllByRole('button')).toHaveLength(2)
  })

  it('falls back to a fixed message when the failure body carries no error', async () => {
    stubPostFailure({
      ok: false,
      status: 404,
      json: async () => {
        throw new SyntaxError('Unexpected token')
      },
    })
    render(<TodayView />)

    fireEvent.click(within(await waitFor(strip)).getByText('Greek Yogurt'))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to add food'))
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
    expect(todayViewSource).toContain("const [recipient, setRecipient] = useState<Recipient>('me')")
  })

  it('imports no Switch and renders no switch role', async () => {
    mockPartner(accepted)
    render(<TodayView />)
    await openAddSheet()

    expect(todayViewSource).not.toContain("from '@/components/ui/switch'")
    expect(todayViewSource).not.toContain('<Switch')
    // The sheet is mounted, so the absence of a switch role is a fact about the render.
    expect(recipientGroup()).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('resets the recipient inside the shared close helper', () => {
    const helper = todayViewSource.match(/const closeAddSheet = \(\) => \{[\s\S]*?\n  \}/)?.[0] ?? ''
    expect(helper).toContain('setShowAdd(false)')
    expect(helper).toContain("setRecipient('me')")
    // one definition plus four close controls: backdrop, header X, back chevron, list X
    expect(todayViewSource.match(/closeAddSheet/g) ?? []).toHaveLength(5)
  })
})

const mobileTodaySource = readFileSync(
  path.resolve(process.cwd(), 'mobile/app/tabs/index.tsx'),
  'utf8',
)

function mockPartnerDay(partnership: unknown = accepted, partner: unknown = partnerDay) {
  fetchMock.mockImplementation(dispatcher(partnership, dailyLog, [], partner))
}

function segment(name: 'Mine' | 'Partner') {
  return screen.getByRole('button', { name })
}

function partnerDayCalls() {
  return fetchMock.mock.calls.filter(([input]) =>
    String(input).startsWith('/api/daily-log/partner'),
  )
}

function partnerTotals() {
  const el = document.querySelector('[data-partner-totals]')
  if (!(el instanceof HTMLElement)) throw new Error('no partner totals card')
  return el
}

describe('TodayView — Mine | Partner control', () => {
  it('renders the Mine and Partner segments for an accepted partnership', async () => {
    mockPartnerDay()
    render(<TodayView />)

    expect(await screen.findByRole('button', { name: 'Mine' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(segment('Partner')).toHaveAttribute('aria-pressed', 'false')
  })

  it('renders no segment without a partnership', async () => {
    mockPartner(null)
    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(screen.queryByRole('button', { name: 'Partner' })).toBeNull()
  })

  it('renders no segment while the partnership is pending', async () => {
    mockPartner({ ...accepted, status: 'pending' })
    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(screen.queryByRole('button', { name: 'Partner' })).toBeNull()
  })

  it('renders no segment when the partnership is declined', async () => {
    mockPartner({ ...accepted, status: 'declined' })
    render(<TodayView />)

    await screen.findByText('165/1730')
    expect(screen.queryByRole('button', { name: 'Partner' })).toBeNull()
  })

  it('keeps the macro card on Mine', async () => {
    mockPartnerDay()
    render(<TodayView />)

    expect(await screen.findByRole('progressbar', { name: 'Calories' })).toBeInTheDocument()
    expect(screen.getByText('165/1730')).toBeInTheDocument()
  })

  it('shows four plain numbers on Partner when the partner has no targets', async () => {
    mockPartnerDay(accepted, { ...partnerDay, targets: null })
    render(<TodayView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))

    await waitFor(() => expect(within(partnerTotals()).getByText('512')).toBeInTheDocument())
    const totals = partnerTotals()
    expect(within(totals).getByText('27g')).toBeInTheDocument()
    expect(within(totals).getByText('63g')).toBeInTheDocument()
    expect(within(totals).getByText('19g')).toBeInTheDocument()
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0)
  })

  it('shows a Remove control and no edit control on Partner', async () => {
    mockPartnerDay()
    render(<TodayView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))
    await screen.findByText('Partner Rice')

    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Remove Partner Rice' })).toBeInTheDocument()
  })

  it('opens no detail sheet when a partner row is pressed', async () => {
    mockPartnerDay()
    render(<TodayView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))
    fireEvent.click(await screen.findByText('Partner Rice'))

    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull()
    expect(screen.queryByText(/g serving/)).toBeNull()
  })

  it('fetches the partner day with the current date', async () => {
    mockPartnerDay()
    render(<TodayView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))

    await waitFor(() => expect(partnerDayCalls()).toHaveLength(1))
    const url = String(partnerDayCalls()[0][0])
    expect(url).toMatch(/^\/api\/daily-log\/partner\?date=\d{4}-\d{2}-\d{2}$/)
    expect(url.slice(-10)).toBe(String(logReads()[0][0]).slice(-10))
  })

  it('returns to Mine when the segment is pressed again', async () => {
    mockPartnerDay()
    render(<TodayView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))
    await screen.findByText('Partner Rice')

    fireEvent.click(segment('Mine'))

    expect(segment('Mine')).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('Chicken')).toBeInTheDocument()
    expect(screen.queryByText('Partner Rice')).toBeNull()
    expect(screen.getByRole('progressbar', { name: 'Calories' })).toBeInTheDocument()
  })

  it('clears the partner day when the date changes', async () => {
    mockPartnerDay()
    render(<TodayView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))
    await screen.findByText('Partner Rice')

    // The next day's partner read never resolves, so a card that is not cleared stays on screen.
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('/api/daily-log/partner')) return new Promise(() => {})
      return dispatcher(accepted)(input, init)
    })

    fireEvent.click(nextDayButton())

    await waitFor(() => expect(screen.queryByText('Partner Rice')).toBeNull())
    expect(within(partnerTotals()).getByText('0')).toBeInTheDocument()
  })

  it('hides the add controls on Partner', async () => {
    fetchMock.mockImplementation(dispatcher(accepted, dailyLog, suggestedFoods, partnerDay))
    render(<TodayView />)

    expect(await screen.findByText('Suggested')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add Food/ })).toBeInTheDocument()

    fireEvent.click(segment('Partner'))
    await screen.findByText('Partner Rice')

    expect(screen.queryByRole('button', { name: /Add Food/ })).toBeNull()
    expect(document.querySelector('[data-suggested-strip]')).toBeNull()
    expect(document.querySelector('a[href="/scan"]')).toBeNull()
  })

  it('carries the control and the hook in the mobile source', () => {
    expect(mobileTodaySource).toContain('useGetPartner')
    expect(mobileTodaySource).toContain('useGetPartnerDailyLog')
    expect(mobileTodaySource).toContain('Mine')
    expect(mobileTodaySource).toContain('Partner')
  })

  it('refetches the partner day on pull-to-refresh and on focus', () => {
    expect(mobileTodaySource).toContain('refetch: refetchPartnerDay')

    const onRefresh = mobileTodaySource.match(/const onRefresh = async \(\) => \{[\s\S]*?\n  \};/)?.[0] ?? ''
    expect(onRefresh).toContain('refetchPartnerDay()')

    const focus = mobileTodaySource.match(/useFocusEffect\([\s\S]*?\n  \);/)?.[0] ?? ''
    expect(focus).toContain('refetchPartnerDay()')
  })

  it('guards the partner refetch on the accepted partner segment', () => {
    const onRefresh = mobileTodaySource.match(/const onRefresh = async \(\) => \{[\s\S]*?\n  \};/)?.[0] ?? ''
    const focus = mobileTodaySource.match(/useFocusEffect\([\s\S]*?\n  \);/)?.[0] ?? ''

    // refetch() bypasses enabled: false, so an unguarded call reads the partner day on every
    // focus and every refresh while the mine segment is selected.
    expect(focus).toContain('if (partnerViewActiveRef.current) refetchPartnerDay()')
    expect(onRefresh).toContain(
      'partnerViewActiveRef.current ? refetchPartnerDay() : Promise.resolve()',
    )
    expect(mobileTodaySource).not.toContain('costs one query and never two')
  })

  it('gives the mobile segment a button role and a selected state', () => {
    expect(mobileTodaySource).not.toContain('accessibilityRole="tab"')

    const block =
      mobileTodaySource.match(
        /key=\{v\}[\s\S]*?accessibilityLabel=\{v === 'mine' \? 'Mine' : 'Partner'\}/,
      )?.[0] ?? ''
    expect(block).toContain('accessibilityRole="button"')
    expect(block).toContain('accessibilityState={{ selected: view === v }}')
  })

  it('resets the mobile segment to mine when the partnership stops being accepted', () => {
    expect(mobileTodaySource).toMatch(
      /useEffect\(\(\) => \{\n\s*if \(!partnerAccepted\) setView\('mine'\)\n\s*\}, \[partnerAccepted\]\)/,
    )
  })
})

function partnerDayReads() {
  return fetchMock.mock.calls.filter(([input]) =>
    String(input).startsWith('/api/daily-log/partner?'),
  )
}

function partnerDeleteCalls() {
  return fetchMock.mock.calls.filter(
    ([input, init]) =>
      String(input).startsWith('/api/daily-log/partner/') &&
      (init as RequestInit | undefined)?.method === 'DELETE',
  )
}

async function openPartnerSegment() {
  fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))
  await screen.findByText('Partner Rice')
}

function confirmDialog() {
  return screen.getByRole('alertdialog')
}

describe('TodayView — removing a partner entry', () => {
  it('renders a Remove control on each partner row', async () => {
    const twoEntries = {
      partnerName: 'Wife',
      entries: [
        partnerDay.entries[0],
        {
          ...partnerDay.entries[0],
          id: 'pe2',
          foodId: 'pf2',
          food: { ...partnerDay.entries[0].food, id: 'pf2', name: 'Partner Oats' },
        },
      ],
    }
    mockPartnerDay(accepted, twoEntries)
    render(<TodayView />)

    await openPartnerSegment()

    const removes = screen.getAllByRole('button', { name: /^Remove / })
    expect(removes).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Remove Partner Rice' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Partner Oats' })).toBeInTheDocument()
  })

  it('sends no request before the confirm', async () => {
    mockPartnerDay()
    render(<TodayView />)

    await openPartnerSegment()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Partner Rice' }))

    expect(confirmDialog()).toBeInTheDocument()
    expect(partnerDeleteCalls()).toHaveLength(0)
  })

  it('sends DELETE /api/daily-log/partner/<id> after the confirm', async () => {
    mockPartnerDay()
    render(<TodayView />)

    await openPartnerSegment()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Partner Rice' }))
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Remove' }))

    await waitFor(() => expect(partnerDeleteCalls()).toHaveLength(1))
    expect(String(partnerDeleteCalls()[0][0])).toBe('/api/daily-log/partner/pe1')
  })

  it('refetches the partner day after a 200', async () => {
    mockPartnerDay()
    render(<TodayView />)

    await openPartnerSegment()
    const before = partnerDayReads().length
    fireEvent.click(screen.getByRole('button', { name: 'Remove Partner Rice' }))
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Remove' }))

    await waitFor(() => expect(partnerDayReads()).toHaveLength(before + 1))
    expect(String(partnerDayReads().at(-1)?.[0])).toMatch(
      /^\/api\/daily-log\/partner\?date=\d{4}-\d{2}-\d{2}$/,
    )
  })

  it('reports the error and keeps the list on a non-200', async () => {
    mockPartnerDay()
    render(<TodayView />)

    await openPartnerSegment()
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/daily-log/partner/') && init?.method === 'DELETE') {
        return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) }
      }
      return dispatcher(accepted)(input, init)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Remove Partner Rice' }))
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Remove' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not found'))
    expect(screen.getByText('Partner Rice')).toBeInTheDocument()
  })

  it('reports the error when the delete request rejects', async () => {
    vi.mocked(toast.error).mockClear()
    mockPartnerDay()
    render(<TodayView />)

    await openPartnerSegment()
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/daily-log/partner/') && init?.method === 'DELETE') {
        throw new TypeError('Failed to fetch')
      }
      return dispatcher(accepted)(input, init)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Remove Partner Rice' }))
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Remove' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to remove entry'))
    expect(screen.getByText('Partner Rice')).toBeInTheDocument()
  })

  it('cancels without a request', async () => {
    mockPartnerDay()
    render(<TodayView />)

    await openPartnerSegment()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Partner Rice' }))
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(partnerDeleteCalls()).toHaveLength(0)
    expect(screen.getByText('Partner Rice')).toBeInTheDocument()
  })

  it('keeps the own-entry Remove free of a confirm', async () => {
    render(<TodayView />)

    fireEvent.click(await screen.findByRole('button', { name: /Chicken/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))

    expect(screen.queryByRole('alertdialog')).toBeNull()
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([input, init]) =>
            String(input) === '/api/daily-log/e1' &&
            (init as RequestInit | undefined)?.method === 'DELETE',
        ),
      ).toBe(true),
    )
  })

  it('carries the mobile hook and the confirm in the mobile source', () => {
    expect(mobileTodaySource).toContain('useDeletePartnerDailyLogEntry')
    expect(mobileTodaySource).toContain('trash-outline')
    expect(mobileTodaySource).toContain('refetchPartnerDay()')
    expect(mobileTodaySource).toContain("style: 'destructive'")
  })

  it('shares one confirm helper between the own-entry and partner deletes', () => {
    const helper = mobileTodaySource.match(
      /const confirmDelete = \(doDelete: \(\) => void\) => \{[\s\S]*?\n  \};/,
    )?.[0] ?? ''
    expect(helper).toContain("Platform.OS === 'web'")
    expect(helper).toContain("confirm('Remove this entry?')")
    expect(helper).toContain("style: 'destructive'")
    expect(mobileTodaySource.match(/Remove this food entry\?/g)).toHaveLength(1)

    const handleDelete =
      mobileTodaySource.match(/const handleDelete = \(id: string\) => \{[\s\S]*?\n  \};/)?.[0] ?? ''
    const handlePartnerDelete =
      mobileTodaySource.match(/const handlePartnerDelete = \(id: string\) => \{[\s\S]*?\n  \};/)?.[0] ?? ''
    expect(handleDelete).toContain('confirmDelete(')
    expect(handlePartnerDelete).toContain('confirmDelete(')
  })
})

async function openPartner() {
  fireEvent.click(await screen.findByRole('button', { name: 'Partner' }))
  await waitFor(() => expect(partnerTotals()).toBeInTheDocument())
}

function partnerBarRow(label: string) {
  const row = within(partnerTotals()).getByText(label).closest('[data-state]')
  if (!(row instanceof HTMLElement)) throw new Error(`no partner bar row for ${label}`)
  return row
}

describe('TodayView — partner macro bars', () => {
  it('draws the same four rows in the same order as the mine card', async () => {
    mockPartnerDay()
    render(<TodayView />)

    await screen.findByRole('progressbar', { name: 'Calories' })
    const mineOrder = screen
      .getAllByRole('progressbar')
      .map((el) => el.getAttribute('aria-label'))

    await openPartner()
    await waitFor(() => expect(within(partnerTotals()).getByText('512/1812')).toBeInTheDocument())
    const partnerOrder = screen
      .getAllByRole('progressbar')
      .map((el) => el.getAttribute('aria-label'))

    expect(partnerOrder).toEqual(mineOrder)
    expect(partnerOrder).toEqual(['Calories', 'Protein', 'Fat (g) min', 'Carbs (g)'])
  })

  it('draws the partner bars against the partner own targets', async () => {
    mockPartnerDay()
    render(<TodayView />)
    await openPartner()

    await waitFor(() => expect(within(partnerTotals()).getByText('512/1812')).toBeInTheDocument())
    expect(within(partnerTotals()).getByText('27 / 119 g (min 83)')).toBeInTheDocument()
    expect(within(partnerTotals()).getByText('19/42')).toBeInTheDocument()
    expect(within(partnerTotals()).getByText('63/240')).toBeInTheDocument()
    // The caller's own calorie target is 1730. It must not reach the partner card.
    expect(within(partnerTotals()).queryByText(/1730/)).toBeNull()
  })

  it('places the partner protein minimum marker at the partner own ratio', async () => {
    mockPartnerDay()
    render(<TodayView />)
    await openPartner()

    await waitFor(() => expect(within(partnerTotals()).getByText('27 / 119 g (min 83)')).toBeInTheDocument())
    const marker = partnerBarRow('Protein').querySelector<HTMLElement>('[data-min-marker]')

    expect(marker?.style.left).toBe('70%')
  })

  it('reports the same state ladder as the mine card', async () => {
    mockPartnerDay()
    render(<TodayView />)
    await openPartner()

    await waitFor(() => expect(within(partnerTotals()).getByText('512/1812')).toBeInTheDocument())
    expect(partnerBarRow('Protein').getAttribute('data-state')).toBe('below-min')
    expect(partnerBarRow('Calories').getAttribute('data-state')).toBe('below-target')
    expect(partnerBarRow('Fat (g) min').getAttribute('data-state')).toBe('below-target')
    expect(partnerBarRow('Carbs (g)').getAttribute('data-state')).toBe('below-target')
  })

  it('keeps the four-number grid and draws no bar when the partner has no targets', async () => {
    mockPartnerDay(accepted, { ...partnerDay, targets: null })
    render(<TodayView />)
    await openPartner()

    await waitFor(() => expect(within(partnerTotals()).getByText('512')).toBeInTheDocument())
    expect(within(partnerTotals()).getByText('27g')).toBeInTheDocument()
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0)
    expect(partnerTotals().querySelector('[data-min-marker]')).toBeNull()
  })
})

// AGENTS.md rule 11: design tokens only, never a hardcoded color. A Tailwind palette utility is a
// hardcoded color with a class name, so it fails the same rule.
const PALETTE_UTILITY =
  /\bbg-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

const tailwindSource = readFileSync(path.resolve(process.cwd(), 'tailwind.config.ts'), 'utf8')
const globalsSource = readFileSync(path.resolve(process.cwd(), 'app/globals.css'), 'utf8')

function macroFills() {
  return screen
    .getAllByRole('progressbar')
    .map((el) => el.firstElementChild?.className ?? '')
}

describe('TodayView — macro bar colors use design tokens', () => {
  it('gives the caller card four threshold tone fills and no palette utility', async () => {
    render(<TodayView />)

    await screen.findByRole('progressbar', { name: 'Calories' })
    const fills = macroFills()

    expect(fills).toHaveLength(4)
    expect(fills[0]).toContain('bg-success')
    expect(fills[1]).toContain('bg-destructive')
    expect(fills[2]).toContain('bg-warning')
    expect(fills[3]).toContain('bg-warning')
    for (const fill of fills) expect(fill).not.toMatch(PALETTE_UTILITY)
  })

  it('gives the partner card the same four threshold tone fills', async () => {
    mockPartnerDay()
    render(<TodayView />)
    await openPartner()

    await waitFor(() => expect(within(partnerTotals()).getByText('512/1812')).toBeInTheDocument())
    const fills = macroFills()

    expect(fills).toHaveLength(4)
    expect(fills[0]).toContain('bg-success')
    expect(fills[1]).toContain('bg-destructive')
    expect(fills[2]).toContain('bg-warning')
    expect(fills[3]).toContain('bg-warning')
    for (const fill of fills) expect(fill).not.toMatch(PALETTE_UTILITY)
  })

  it('passes a kind on every MacroBar and an ideal on both calorie bars in the source', () => {
    const kinds = [...todayViewSource.matchAll(/kind="([^"]+)"/g)].map((m) => m[1])

    expect(kinds).toEqual(['cal', 'protein', 'fat', 'carbs', 'cal', 'protein', 'fat', 'carbs'])

    const ideals = [...todayViewSource.matchAll(/ideal=\{([^}]+)\}/g)].map((m) => m[1])

    expect(ideals).toEqual([
      'partnerTargets.calorieMax - partnerTargets.cutDeficit',
      'targets.calorieMax - targets.cutDeficit',
    ])
  })

  it('passes cutDeficit on both calorie bars in the source', () => {
    // Without the prop the bar reads the deficit as 0 and the warning band is empty, so the web
    // card never shows the amber tone that the mobile card shows.
    const deficits = [...todayViewSource.matchAll(/cutDeficit=\{([^}]+)\}/g)].map((m) => m[1])

    expect(deficits).toEqual(['partnerTargets.cutDeficit', 'targets.cutDeficit'])
  })

  it('passes only token classes on every MacroBar color prop in the source', () => {
    const colors = [...todayViewSource.matchAll(/color="([^"]+)"/g)].map((m) => m[1])

    // Four rows on each of the two cards.
    expect(colors).toHaveLength(8)
    expect(colors).toEqual([
      'bg-primary',
      'bg-macro-protein',
      'bg-macro-fat',
      'bg-macro-carb',
      'bg-primary',
      'bg-macro-protein',
      'bg-macro-fat',
      'bg-macro-carb',
    ])
    for (const color of colors) expect(color).not.toMatch(PALETTE_UTILITY)
  })

  it('defines the three macro tokens in the Tailwind theme', () => {
    expect(tailwindSource).toContain("protein: 'hsl(var(--macro-protein))'")
    expect(tailwindSource).toContain("fat: 'hsl(var(--macro-fat))'")
    expect(tailwindSource).toContain("carb: 'hsl(var(--macro-carb))'")
  })

  it('declares the three macro tokens in both color schemes', () => {
    const darkStart = globalsSource.indexOf('  .dark {')
    expect(darkStart).toBeGreaterThan(-1)
    const lightBlock = globalsSource.slice(0, darkStart)
    const darkBlock = globalsSource.slice(darkStart)

    for (const token of ['--macro-protein', '--macro-fat', '--macro-carb']) {
      expect(lightBlock).toContain(`${token}:`)
      expect(darkBlock).toContain(`${token}:`)
    }
  })
})

describe('TodayView — calorie ideal marker', () => {
  it('places the caller calorie ideal marker at 85.5491%', async () => {
    render(<TodayView />)

    await screen.findByRole('progressbar', { name: 'Calories' })
    const marker = barRow('Calories').querySelector<HTMLElement>('[data-ideal-marker]')

    // calorieMax 1730 minus cutDeficit 250 is 1480, and 1480 / 1730 * 100 rounds to 85.5491.
    expect(marker?.style.left).toBe('85.5491%')
  })

  it('places the partner calorie ideal marker at 86.2031%', async () => {
    mockPartnerDay()
    render(<TodayView />)
    await openPartner()

    await waitFor(() => expect(within(partnerTotals()).getByText('512/1812')).toBeInTheDocument())
    const marker = partnerBarRow('Calories').querySelector<HTMLElement>('[data-ideal-marker]')

    // calorieMax 1812 minus cutDeficit 250 is 1562, and 1562 / 1812 * 100 rounds to 86.2031.
    expect(marker?.style.left).toBe('86.2031%')
  })

  it('draws no ideal marker on the protein, fat or carbs bars', async () => {
    render(<TodayView />)

    await screen.findByRole('progressbar', { name: 'Calories' })
    for (const label of ['Protein', 'Fat (g) min', 'Carbs (g)']) {
      expect(barRow(label).querySelector('[data-ideal-marker]')).toBeNull()
    }
  })
})

// The caller's settings give calorieMax 1730 (165 lb * 12 - 250) and cutDeficit 250, so the
// warning band is 1730 < cal <= 1980 and the destructive band starts above 1980.
function logWithCalories(cal: number) {
  return {
    ...dailyLog,
    entries: [{ ...dailyLog.entries[0], food: { ...dailyLog.entries[0].food, cal } }],
  }
}

function calorieFill() {
  const bar = within(barRow('Calories')).getByRole('progressbar')
  return bar.firstElementChild?.className ?? ''
}

describe('TodayView — calorie bar threshold tone', () => {
  it('paints the caller calorie fill bg-warning inside the deficit band', async () => {
    fetchMock.mockImplementation(dispatcher(null, logWithCalories(1800)))
    render(<TodayView />)

    await screen.findByRole('progressbar', { name: 'Calories' })
    expect(calorieFill()).toContain('bg-warning')
  })

  it('paints the caller calorie fill bg-destructive above calorieMax plus cutDeficit', async () => {
    fetchMock.mockImplementation(dispatcher(null, logWithCalories(1980.01)))
    render(<TodayView />)

    await screen.findByRole('progressbar', { name: 'Calories' })
    expect(calorieFill()).toContain('bg-destructive')
  })

  it('paints the caller calorie fill bg-success at calorieMax', async () => {
    fetchMock.mockImplementation(dispatcher(null, logWithCalories(1730)))
    render(<TodayView />)

    await screen.findByRole('progressbar', { name: 'Calories' })
    expect(calorieFill()).toContain('bg-success')
  })
})

function addFoodBar() {
  const el = document.querySelector('[data-add-food-bar]')
  if (!(el instanceof HTMLElement)) throw new Error('no Add Food bar')
  return el
}

describe('TodayView — Add Food bar', () => {
  it('pins the Add Food button in a sticky bar', async () => {
    fetchMock.mockImplementation(dispatcher(accepted, dailyLog, suggestedFoods, partnerDay))
    render(<TodayView />)

    const button = await screen.findByRole('button', { name: /Add Food/ })
    const bar = addFoodBar()

    expect(bar.contains(button)).toBe(true)
    expect(bar.className).toContain('sticky-above-nav')
  })

  it('keeps the scan link in the same row as the Add Food button', async () => {
    fetchMock.mockImplementation(dispatcher(accepted, dailyLog, suggestedFoods, partnerDay))
    render(<TodayView />)

    const button = await screen.findByRole('button', { name: /Add Food/ })
    const scan = document.querySelector('a[href="/scan"]')
    if (!(scan instanceof HTMLElement)) throw new Error('no scan link')

    expect(scan.parentElement).toBe(button.parentElement)
    expect(addFoodBar().contains(scan)).toBe(true)
  })

  it('renders no bar on the Partner view', async () => {
    fetchMock.mockImplementation(dispatcher(accepted, dailyLog, suggestedFoods, partnerDay))
    render(<TodayView />)

    expect(await screen.findByRole('button', { name: /Add Food/ })).toBeInTheDocument()
    expect(addFoodBar()).toBeInTheDocument()

    fireEvent.click(segment('Partner'))
    await screen.findByText('Partner Rice')

    expect(document.querySelector('[data-add-food-bar]')).toBeNull()
    expect(screen.queryByRole('button', { name: /Add Food/ })).toBeNull()
    expect(document.querySelector('a[href="/scan"]')).toBeNull()
  })

  it('paints the bar with the background token and no palette utility', async () => {
    fetchMock.mockImplementation(dispatcher(accepted, dailyLog, suggestedFoods, partnerDay))
    render(<TodayView />)

    await screen.findByRole('button', { name: /Add Food/ })
    const bar = addFoodBar()

    expect(bar.className).toContain('bg-background')
    expect(bar.className).not.toMatch(PALETTE_UTILITY)
  })
})
