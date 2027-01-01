// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }))

import { localDateStr } from '@/lib/utils'
import { toast } from 'sonner'
import { FoodsView } from './foods-view'

const foodsViewSource = readFileSync(
  path.resolve(process.cwd(), 'app/(app)/foods/_components/foods-view.tsx'),
  'utf8',
)

const fetchMock = vi.fn()

// jsdom does not implement scrollIntoView (spec section 7), so the suite installs its own and
// removes it again after each test.
const scrollIntoView = vi.fn()
// The descriptor is saved before the stub lands, so afterEach can put the prototype back.
let scrollIntoViewDescriptor: PropertyDescriptor | undefined

function food(overrides: Record<string, unknown> = {}) {
  return {
    id: 'f1',
    name: 'Greek Yogurt',
    amountG: 100,
    cal: 59,
    fatG: 0.4,
    carbG: 3.6,
    proteinG: 10,
    typicalG: 170,
    isCustom: false,
    userId: null,
    presets: '[0.5, 1, 2]',
    owner: 'starter',
    ...overrides,
  }
}

function partnership(overrides: Record<string, unknown> = {}) {
  return {
    partnerId: 'u2',
    partnerName: 'Wife',
    status: 'accepted',
    direction: 'outgoing',
    canWritePartnerLibrary: false,
    partnerCanWriteMyLibrary: false,
    ...overrides,
  }
}

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => body }
}

/** Routes by URL so the list and the partnership answer cannot be confused for each other. */
function stubFetch(partnershipBody: unknown, suggested: unknown = []) {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (url === '/api/partner') return ok({ partnership: partnershipBody })
    if (url === '/api/foods/suggested') return ok(suggested)
    if (url === '/api/foods') {
      return ok([
        food(),
        food({ id: 'f2', name: 'My Oats', isCustom: true, userId: 'u1', owner: 'mine' }),
        food({ id: 'f3', name: "Wife's Pancakes", isCustom: true, userId: 'u2', owner: 'partner' }),
      ])
    }
    return { ok: false, status: 404, json: async () => ({}) }
  })
}

/** The partnership request fails at the transport layer; the food list still loads. */
function stubFetchWithFailingPartnership() {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (url === '/api/partner') throw new TypeError('Failed to fetch')
    if (url === '/api/foods') {
      return ok([
        food(),
        food({ id: 'f2', name: 'My Oats', isCustom: true, userId: 'u1', owner: 'mine' }),
        food({ id: 'f3', name: "Wife's Pancakes", isCustom: true, userId: 'u2', owner: 'partner' }),
      ])
    }
    return { ok: false, status: 404, json: async () => ({}) }
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.mocked(toast.error).mockClear()
  stubFetch(partnership())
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

describe('FoodsView — owner badges', () => {
  it('badges a partner row as Partner and hides its Edit and Delete controls', async () => {
    render(<FoodsView />)

    expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
    expect(screen.getByText('Partner')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })

  it('keeps both controls on the caller own row', async () => {
    render(<FoodsView />)

    expect(await screen.findByText('My Oats')).toBeInTheDocument()
    expect(screen.getByText('Custom')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })

  it('badges a starter row as Database and shows both controls', async () => {
    render(<FoodsView />)

    expect(await screen.findByText('Greek Yogurt')).toBeInTheDocument()
    expect(screen.getByText('Database')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })
})

describe('FoodsView — partner rows are editable when the flag permits', () => {
  it('shows Edit and Delete on the partner row when the flag is true', async () => {
    stubFetch(partnership({ canWritePartnerLibrary: true }))

    render(<FoodsView />)

    expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByTitle('Edit')).toHaveLength(3))
    expect(screen.getAllByTitle('Delete')).toHaveLength(3)
  })

  it('hides both on the partner row when the flag is false', async () => {
    stubFetch(partnership({ canWritePartnerLibrary: false }))

    const { container } = render(<FoodsView />)

    expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
    await waitFor(() =>
      expect(container.querySelector('[data-partnership-loaded="true"]')).not.toBeNull()
    )
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })

  it('hides both on the partner row when there is no partnership', async () => {
    stubFetch(null)

    const { container } = render(<FoodsView />)

    expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
    await waitFor(() =>
      expect(container.querySelector('[data-partnership-loaded="true"]')).not.toBeNull()
    )
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })
})

describe('FoodsView — suggested strip', () => {
  const suggested = [
    { id: 'f4', name: 'Greek Yogurt', typicalG: 170, count: 5, lastLoggedAt: '2026-12-28' },
    { id: 'f5', name: 'Oats', typicalG: 40, count: 3, lastLoggedAt: '2026-12-27' },
  ]

  function strip() {
    const el = document.querySelector('[data-suggested-strip]')
    if (!(el instanceof HTMLElement)) throw new Error('no suggested strip')
    return el
  }

  it('renders and hides the suggested strip', async () => {
    stubFetch(partnership(), suggested)
    render(<FoodsView />)

    const el = await waitFor(strip)
    expect(within(el).getAllByRole('button')).toHaveLength(2)
    expect(within(el).getByText('Greek Yogurt')).toBeInTheDocument()

    const searchBox = screen.getByPlaceholderText('Search foods...')
    expect(el.compareDocumentPosition(searchBox) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    cleanup()
    fetchMock.mockClear()
    stubFetch(partnership(), [])

    render(<FoodsView />)

    await screen.findByText('My Oats')
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([input]) => String(input) === '/api/foods/suggested'),
      ).toHaveLength(1),
    )
    expect(document.querySelector('[data-suggested-strip]')).toBeNull()
  })

  it('quick-add uses today from localDateStr', async () => {
    stubFetch(partnership(), suggested)
    render(<FoodsView />)

    const el = await waitFor(strip)
    fireEvent.click(within(el).getByText('Greek Yogurt'))

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([input, init]) =>
          String(input) === '/api/daily-log' && (init as RequestInit | undefined)?.method === 'POST',
      )
      expect(call).toBeTruthy()
    })
    const call = fetchMock.mock.calls.find(
      ([input, init]) =>
        String(input) === '/api/daily-log' && (init as RequestInit | undefined)?.method === 'POST',
    )
    const body = JSON.parse(String((call?.[1] as RequestInit).body))

    expect(body).toEqual({
      date: localDateStr(),
      foodId: 'f4',
      multiplier: 1,
      amountG: null,
    })
  })
})

describe('FoodsView — a failing suggested read stays off the food list', () => {
  it('keeps the foods list and leaks no unhandled rejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)

    try {
      fetchMock.mockImplementation(async (input: unknown) => {
        const url = String(input)
        if (url === '/api/partner') return ok({ partnership: partnership() })
        if (url === '/api/foods/suggested') throw new TypeError('Failed to fetch')
        if (url === '/api/foods') {
          return ok([food({ id: 'f2', name: 'My Oats', isCustom: true, userId: 'u1', owner: 'mine' })])
        }
        return { ok: false, status: 404, json: async () => ({}) }
      })

      render(<FoodsView />)

      expect(await screen.findByText('My Oats')).toBeInTheDocument()
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/foods/suggested'))
      // Let the rejected promise settle before asking whether it escaped.
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(unhandled).toHaveLength(0)
      expect(document.querySelector('[data-suggested-strip]')).toBeNull()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})

describe('FoodsView — a failed quick-add is reported', () => {
  const suggested = [
    { id: 'f4', name: 'Greek Yogurt', typicalG: 170, count: 5, lastLoggedAt: '2026-12-28' },
  ]

  function strip() {
    const el = document.querySelector('[data-suggested-strip]')
    if (!(el instanceof HTMLElement)) throw new Error('no suggested strip')
    return el
  }

  it('calls toast.error with the route error when the daily-log post fails', async () => {
    fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/partner') return ok({ partnership: partnership() })
      if (url === '/api/foods/suggested') return ok(suggested)
      if (url === '/api/foods') {
        return ok([food({ id: 'f2', name: 'My Oats', isCustom: true, userId: 'u1', owner: 'mine' })])
      }
      if (url === '/api/daily-log' && init?.method === 'POST') {
        return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) }
      }
      return { ok: false, status: 404, json: async () => ({}) }
    })

    render(<FoodsView />)

    const el = await waitFor(strip)
    fireEvent.click(within(el).getByText('Greek Yogurt'))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unauthorized'))
    expect(within(el).getAllByRole('button')).toHaveLength(1)
  })
})

describe('FoodsView — a quick-add refreshes the strip', () => {
  function strip() {
    const el = document.querySelector('[data-suggested-strip]')
    if (!(el instanceof HTMLElement)) throw new Error('no suggested strip')
    return el
  }

  it('refetches the suggested strip after a successful post', async () => {
    let suggestedCalls = 0
    fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/partner') return ok({ partnership: partnership() })
      if (url === '/api/foods/suggested') {
        suggestedCalls += 1
        return ok([
          {
            id: 'f4',
            name: 'Greek Yogurt',
            typicalG: 170,
            count: suggestedCalls === 1 ? 5 : 6,
            lastLoggedAt: '2026-12-28',
          },
        ])
      }
      if (url === '/api/foods') {
        return ok([food({ id: 'f2', name: 'My Oats', isCustom: true, userId: 'u1', owner: 'mine' })])
      }
      if (url === '/api/daily-log' && init?.method === 'POST') return ok({})
      return { ok: false, status: 404, json: async () => ({}) }
    })

    render(<FoodsView />)

    const el = await waitFor(strip)
    expect(within(el).getByText('5× · 170g')).toBeInTheDocument()

    fireEvent.click(within(el).getByText('Greek Yogurt'))

    await waitFor(() => expect(within(strip()).getByText('6× · 170g')).toBeInTheDocument())
    expect(suggestedCalls).toBe(2)
  })
})

describe('FoodsView — a failing partnership request stays fail-closed', () => {
  it('leaks no unhandled rejection and renders the partner row without controls', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)

    try {
      stubFetchWithFailingPartnership()

      render(<FoodsView />)

      expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/partner'))
      // Let the rejected promise settle before asking whether it escaped.
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(unhandled).toHaveLength(0)
      expect(screen.getAllByTitle('Edit')).toHaveLength(2)
      expect(screen.getAllByTitle('Delete')).toHaveLength(2)
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})

describe('FoodsView — keyboard occlusion', () => {
  it('caps the add-food sheet with a dvh height, not a vh height', async () => {
    render(<FoodsView />)
    await screen.findByText('My Oats')

    fireEvent.click(screen.getByRole('button', { name: /Add/ }))

    const panel = document.querySelector('.fixed.inset-0')?.firstElementChild
    if (!(panel instanceof HTMLElement)) throw new Error('no add-food panel')

    expect(panel.className).toContain('max-h-[85dvh]')
    expect(panel.className).not.toMatch(/max-h-\[\d+vh\]/)
    expect(foodsViewSource).not.toContain('85vh')
  })

  it('scrolls the focused search field into view with block nearest', async () => {
    render(<FoodsView />)
    await screen.findByText('My Oats')

    const input = screen.getByPlaceholderText('Search foods...')
    fireEvent.focus(input)

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scrollIntoView.mock.instances[0]).toBe(input)
  })

  it('scrolls a focused field inside the sheet into view with block nearest', async () => {
    render(<FoodsView />)
    await screen.findByText('My Oats')

    fireEvent.click(screen.getByRole('button', { name: /Add/ }))

    // The sheet's last number field is "Typical (g)", the one nearest the sheet bottom.
    const field = screen.getAllByRole('spinbutton').at(-1)
    if (!(field instanceof HTMLInputElement)) throw new Error('no Typical (g) field')
    scrollIntoView.mockClear()

    fireEvent.focus(field)

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scrollIntoView.mock.instances[0]).toBe(field)
  })

  it('returns without a throw when the field has no scrollIntoView', async () => {
    render(<FoodsView />)
    await screen.findByText('My Oats')

    const input = screen.getByPlaceholderText('Search foods...')
    fireEvent.focus(input)
    expect(scrollIntoView).toHaveBeenCalledTimes(1)

    Object.defineProperty(input, 'scrollIntoView', { value: undefined, configurable: true })

    expect(() => fireEvent.focus(input)).not.toThrow()
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })
})

describe('FoodsView — imports', () => {
  it('imports react once', () => {
    expect(foodsViewSource.match(/from 'react'/g)).toHaveLength(1)
  })
})

describe('FoodsView — describe control', () => {
  it('shows the describe control in the header next to the Add button', async () => {
    render(<FoodsView />)
    await screen.findByText('My Oats')

    const add = screen.getByRole('button', { name: /Add$/ })
    const describe = screen.getByRole('button', { name: /Describe/ })

    expect(add.parentElement).toBe(describe.parentElement)
    expect(describe.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('routes to /describe on a click', async () => {
    render(<FoodsView />)
    await screen.findByText('My Oats')

    fireEvent.click(screen.getByRole('button', { name: /Describe/ }))

    expect(pushMock).toHaveBeenCalledWith('/describe')
  })
})
