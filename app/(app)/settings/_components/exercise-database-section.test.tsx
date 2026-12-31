// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { ExerciseDatabaseSection } from './exercise-database-section'

const fetchMock = vi.fn()

function exercise(overrides: Record<string, unknown> = {}) {
  return {
    id: 'e1',
    name: 'Bench Press',
    bodyPart: 'chest',
    category: 'compound',
    weightType: 'barbell',
    restSeconds: 90,
    defaultSets: 3,
    defaultReps: 10,
    isCustom: false,
    userId: null,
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
function stubFetch(partnershipBody: unknown) {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (url === '/api/partner') return ok({ partnership: partnershipBody })
    if (url === '/api/exercises') {
      return ok([
        exercise(),
        exercise({ id: 'e2', name: 'My Curl', isCustom: true, userId: 'u1', owner: 'mine' }),
        exercise({ id: 'e3', name: "Wife's Row", isCustom: true, userId: 'u2', owner: 'partner' }),
      ])
    }
    return { ok: false, status: 404, json: async () => ({}) }
  })
}

/** The partnership request fails at the transport layer; the exercise list still loads. */
function stubFetchWithFailingPartnership() {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (url === '/api/partner') throw new TypeError('Failed to fetch')
    if (url === '/api/exercises') {
      return ok([
        exercise(),
        exercise({ id: 'e2', name: 'My Curl', isCustom: true, userId: 'u1', owner: 'mine' }),
        exercise({ id: 'e3', name: "Wife's Row", isCustom: true, userId: 'u2', owner: 'partner' }),
      ])
    }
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

describe('ExerciseDatabaseSection — owner badges', () => {
  it('badges a partner row as Partner and hides its Edit and Delete controls', async () => {
    render(<ExerciseDatabaseSection />)

    expect(await screen.findByText("Wife's Row")).toBeInTheDocument()
    expect(screen.getByText('Partner')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })

  it('keeps both controls on the caller own row', async () => {
    render(<ExerciseDatabaseSection />)

    expect(await screen.findByText('My Curl')).toBeInTheDocument()
    expect(screen.getByText('Custom')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })

  it('badges a starter row as DB and shows both controls', async () => {
    render(<ExerciseDatabaseSection />)

    expect(await screen.findByText('Bench Press')).toBeInTheDocument()
    expect(screen.getByText('DB')).toBeInTheDocument()
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })
})

describe('ExerciseDatabaseSection — partner rows are editable when the flag permits', () => {
  it('shows Edit and Delete on the partner row when the flag is true', async () => {
    stubFetch(partnership({ canWritePartnerLibrary: true }))

    render(<ExerciseDatabaseSection />)

    expect(await screen.findByText("Wife's Row")).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByTitle('Edit')).toHaveLength(3))
    expect(screen.getAllByTitle('Delete')).toHaveLength(3)
  })

  it('hides both on the partner row when the flag is false', async () => {
    stubFetch(partnership({ canWritePartnerLibrary: false }))

    const { container } = render(<ExerciseDatabaseSection />)

    expect(await screen.findByText("Wife's Row")).toBeInTheDocument()
    await waitFor(() =>
      expect(container.querySelector('[data-partnership-loaded="true"]')).not.toBeNull()
    )
    expect(screen.getAllByTitle('Edit')).toHaveLength(2)
    expect(screen.getAllByTitle('Delete')).toHaveLength(2)
  })
})

describe('ExerciseDatabaseSection — a failing partnership request stays fail-closed', () => {
  it('leaks no unhandled rejection and renders the partner row without controls', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)

    try {
      stubFetchWithFailingPartnership()

      render(<ExerciseDatabaseSection />)

      expect(await screen.findByText("Wife's Row")).toBeInTheDocument()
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
