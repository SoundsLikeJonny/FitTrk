// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { name: 'Jon' } } }),
  signOut: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('./partner-section', () => ({ PartnerSection: () => null }))
vi.mock('./food-database-section', () => ({ FoodDatabaseSection: () => null }))
vi.mock('./exercise-database-section', () => ({ ExerciseDatabaseSection: () => null }))

import { SettingsView } from './settings-view'
import { signOut } from 'next-auth/react'
import { toast } from 'sonner'

const fetchMock = vi.fn()
const signOutMock = vi.mocked(signOut)
const toastError = vi.mocked(toast.error)
const toastSuccess = vi.mocked(toast.success)

function settings(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    userId: 'u1',
    weightLb: 165,
    mode: 'cut',
    cutDeficit: 250,
    bulkSurplus: 250,
    calMultiplier: 12,
    proteinMultiplier: 1,
    proteinMinMultiplier: 0.7,
    fatMinMultiplier: 0.3,
    weightUnit: 'lb',
    restTimerDefault: 90,
    sex: 'male',
    ...overrides,
  }
}

function mockFetch(row: Record<string, unknown>) {
  fetchMock.mockImplementation(async (_url: string, init?: { method?: string }) => {
    if (init?.method === 'PUT') return { ok: true, status: 200, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => row }
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  signOutMock.mockReset()
  toastError.mockReset()
  toastSuccess.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Sex control', () => {
  it('renders a Sex group with Male and Female reflecting the loaded sex', async () => {
    mockFetch(settings({ sex: 'female' }))

    render(<SettingsView />)

    const group = await screen.findByRole('group', { name: 'Sex' })
    const male = screen.getByRole('button', { name: 'Male' })
    const female = screen.getByRole('button', { name: 'Female' })

    expect(group).toContainElement(male)
    expect(group).toContainElement(female)
    expect(male).toHaveAttribute('aria-pressed', 'false')
    expect(female).toHaveAttribute('aria-pressed', 'true')
  })

  it('uses design tokens only on both Sex buttons', async () => {
    mockFetch(settings({ sex: 'male' }))

    render(<SettingsView />)

    const male = await screen.findByRole('button', { name: 'Male' })
    const female = screen.getByRole('button', { name: 'Female' })

    expect(male.className).toContain('bg-primary')
    expect(female.className).toContain('bg-muted')
    for (const button of [male, female]) {
      expect(button.className).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
    }
  })
})

describe('Sex control — focus', () => {
  it('keeps focus on the Female button when another field changes', async () => {
    mockFetch(settings({ sex: 'male' }))

    render(<SettingsView />)

    const female = await screen.findByRole('button', { name: 'Female' })
    female.focus()
    expect(female).toHaveFocus()

    const weight = (await screen.findAllByRole('spinbutton'))[0]
    fireEvent.change(weight, { target: { value: '170' } })

    // A component declared inside the render body gets a new identity every render, so React
    // unmounts and remounts the group and the focused button is destroyed.
    expect(screen.getByRole('button', { name: 'Female' })).toHaveFocus()
  })

  it('keeps focus in a numeric field while typing', async () => {
    mockFetch(settings({ sex: 'male' }))

    render(<SettingsView />)

    const weight = (await screen.findAllByRole('spinbutton'))[0]
    weight.focus()
    fireEvent.change(weight, { target: { value: '170' } })

    expect(screen.getAllByRole('spinbutton')[0]).toHaveFocus()
  })
})

describe('Sex control — save', () => {  it('sends sex female in the PUT body after clicking Female and Save', async () => {
    mockFetch(settings({ sex: 'male' }))

    render(<SettingsView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Female' }))
    fireEvent.click(screen.getByRole('button', { name: /save settings/i }))

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
      expect(put).toBeDefined()
      expect(JSON.parse(put![1].body as string)).toMatchObject({ sex: 'female' })
    })
  })
})

describe('SettingsView — save and shell', () => {
  it('toasts an error when the save fails', async () => {
    mockFetch(settings())
    fetchMock.mockImplementation(async (_url: string, init?: { method?: string }) => {
      if (init?.method === 'PUT') return { ok: false, status: 500, json: async () => ({}) }
      return { ok: true, status: 200, json: async () => settings() }
    })

    render(<SettingsView />)

    fireEvent.click(await screen.findByRole('button', { name: /save settings/i }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to save'))
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it('sends an edited numeric field in the PUT body', async () => {
    mockFetch(settings())

    render(<SettingsView />)

    const weight = (await screen.findAllByRole('spinbutton'))[0]
    fireEvent.change(weight, { target: { value: '170' } })
    fireEvent.click(screen.getByRole('button', { name: /save settings/i }))

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
      expect(JSON.parse(put![1].body as string)).toMatchObject({ weightLb: 170 })
    })
    expect(toastSuccess).toHaveBeenCalledWith('Settings saved')
  })

  it('stays on the loading line when the first fetch is not ok', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) })

    render(<SettingsView />)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.getByText('Loading...')).toBeInTheDocument()
  })

  it('signs out from the shell button', async () => {
    mockFetch(settings())

    render(<SettingsView />)

    fireEvent.click(await screen.findByRole('button', { name: /sign out/i }))

    expect(signOutMock).toHaveBeenCalledWith({ redirectTo: '/login' })
  })
})
