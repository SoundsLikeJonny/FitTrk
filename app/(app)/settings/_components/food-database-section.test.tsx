// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { FoodDatabaseSection } from './food-database-section'

const fetchMock = vi.fn()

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

const ownAndPartnerRows = [
  food({ id: 'f1', name: 'Greek Yogurt', isCustom: false, userId: null, owner: 'starter' }),
  food({ id: 'f2', name: 'My Oats', isCustom: true, userId: 'u1', owner: 'mine' }),
  food({ id: 'f3', name: "Wife's Pancakes", isCustom: true, userId: 'u2', owner: 'partner' }),
]

const starterAndOwnRows = [
  food({ id: 'f1', name: 'Greek Yogurt', isCustom: false, userId: null, owner: 'starter' }),
  food({ id: 'f2', name: 'My Oats', isCustom: true, userId: 'u1', owner: 'mine' }),
]

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => body }
}

/** Routes by URL so the list and the partnership answer cannot be confused for each other. */
function stubFetch(partnershipBody: unknown, rows: unknown[] = ownAndPartnerRows) {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (url === '/api/partner') return ok({ partnership: partnershipBody })
    if (url === '/api/foods') return ok(rows)
    return { ok: false, status: 404, json: async () => ({}) }
  })
}

/** The partnership request fails at the transport layer; the food list still loads. */
function stubFetchWithFailingPartnership() {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (url === '/api/partner') throw new TypeError('Failed to fetch')
    if (url === '/api/foods') return ok(ownAndPartnerRows)
    return { ok: false, status: 404, json: async () => ({}) }
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  stubFetch(partnership())
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FoodDatabaseSection — owner badges', () => {
  it('badges a partner row as Partner and hides its Edit and Delete controls', async () => {
    render(<FoodDatabaseSection />)

    expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
    expect(screen.getByText('Partner')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })

  it('keeps both controls on the caller own row', async () => {
    render(<FoodDatabaseSection />)

    expect(await screen.findByText('My Oats')).toBeInTheDocument()
    expect(screen.getByText('Custom')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })
})

describe('FoodDatabaseSection — starter rows are editable', () => {
  it('shows Edit and Delete on a shared starter row', async () => {
    render(<FoodDatabaseSection />)

    expect(await screen.findByText('Greek Yogurt')).toBeInTheDocument()
    expect(screen.getByText('DB')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })
})

describe('FoodDatabaseSection — partner rows are editable when the flag permits', () => {
  it('shows Edit and Delete on the partner row when the flag is true', async () => {
    stubFetch(partnership({ canWritePartnerLibrary: true }))

    render(<FoodDatabaseSection />)

    expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByTitle('Edit')).toHaveLength(3))
    expect(screen.getAllByTitle('Delete')).toHaveLength(3)
  })

  it('hides both on the partner row when the flag is false', async () => {
    stubFetch(partnership({ canWritePartnerLibrary: false }))

    const { container } = render(<FoodDatabaseSection />)

    expect(await screen.findByText("Wife's Pancakes")).toBeInTheDocument()
    await waitFor(() =>
      expect(container.querySelector('[data-partnership-loaded="true"]')).not.toBeNull()
    )
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })
})

describe('FoodDatabaseSection — a failing partnership request stays fail-closed', () => {
  it('leaks no unhandled rejection and renders the partner row without controls', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)

    try {
      stubFetchWithFailingPartnership()

      render(<FoodDatabaseSection />)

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

describe('FoodDatabaseSection — database count', () => {
  it('does not count a partner row as part of the caller database', async () => {
    render(<FoodDatabaseSection />)

    expect(await screen.findByText('My Oats')).toBeInTheDocument()
    expect(screen.getByText('3 foods available.')).toBeInTheDocument()
    expect(screen.queryByText(/in your database/)).toBeNull()
  })

  it('counts only the caller own rows when no partner row is present', async () => {
    stubFetch(partnership(), starterAndOwnRows)

    render(<FoodDatabaseSection />)

    expect(await screen.findByText('My Oats')).toBeInTheDocument()
    expect(screen.getByText('1 foods in your database.')).toBeInTheDocument()
  })
})
