// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'

import { PartnerSection } from './partner-section'

const fetchMock = vi.fn()
const toastError = vi.mocked(toast.error)

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body }
}

function state(overrides: Record<string, unknown> = {}) {
  return {
    partnerId: 'u2',
    partnerName: 'Wife',
    status: 'accepted',
    direction: 'incoming',
    canWritePartnerLibrary: true,
    partnerCanWriteMyLibrary: true,
    ...overrides,
  }
}

function mockState(partnership: unknown) {
  fetchMock.mockImplementation(async () => jsonResponse({ partnership }))
}

beforeEach(() => {
  fetchMock.mockReset()
  toastError.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PartnerSection', () => {
  it('renders the loading line before the first fetch resolves', () => {
    fetchMock.mockImplementation(() => new Promise(() => {}))

    render(<PartnerSection />)

    expect(screen.getByText('Loading...')).toBeInTheDocument()
  })

  it('stops loading and shows an error toast when the first fetch rejects', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))

    render(<PartnerSection />)

    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    expect(toastError).toHaveBeenCalled()
    // The section falls back to the invite form, which is the retry path.
    expect(screen.getByRole('textbox')).toBeInTheDocument()
  })

  it('renders the invite form when there is no partner', async () => {
    mockState(null)

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByRole('textbox')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /accept/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /decline/i })).toBeNull()
  })

  it('renders an outgoing invite with no accept or decline button', async () => {
    mockState(state({ status: 'pending', direction: 'outgoing' }))

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Invite sent to Wife/)).toBeInTheDocument())
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /accept/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /decline/i })).toBeNull()
  })

  it('accepts an incoming invite', async () => {
    mockState(state({ status: 'pending', direction: 'incoming' }))

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Wife invited you/)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /accept/i }))

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/partner/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: 'u2' }),
      })
    )
  })

  it('declines an incoming invite', async () => {
    mockState(state({ status: 'pending', direction: 'incoming' }))

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Wife invited you/)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /decline/i }))

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/partner/decline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: 'u2' }),
      })
    )
  })

  it('renders two switches and only the partner-side one is editable', async () => {
    mockState(state())

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    const [callerSide, partnerSide] = screen.getAllByRole('switch')
    expect(callerSide).toBeDisabled()
    expect(partnerSide).toBeEnabled()

    fireEvent.click(partnerSide)

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/partner/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: 'u2', partnerCanWriteMyLibrary: false }),
      })
    )
  })

  it('re-enables accept and decline when the transition fetch rejects', async () => {
    mockState(state({ status: 'pending', direction: 'incoming' }))

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Wife invited you/)).toBeInTheDocument())
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    fireEvent.click(screen.getByRole('button', { name: /accept/i }))

    await waitFor(() => expect(screen.getByRole('button', { name: /accept/i })).toBeEnabled())
    expect(screen.getByRole('button', { name: /decline/i })).toBeEnabled()
    expect(toastError).toHaveBeenCalled()
  })

  it('re-enables accept and decline when the decline fetch rejects', async () => {
    mockState(state({ status: 'pending', direction: 'incoming' }))

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Wife invited you/)).toBeInTheDocument())
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    fireEvent.click(screen.getByRole('button', { name: /decline/i }))

    await waitFor(() => expect(screen.getByRole('button', { name: /decline/i })).toBeEnabled())
    expect(screen.getByRole('button', { name: /accept/i })).toBeEnabled()
    expect(toastError).toHaveBeenCalled()
  })

  it('re-enables the permission switch when the permissions fetch rejects', async () => {
    mockState(state())

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    const [, partnerSide] = screen.getAllByRole('switch')
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    fireEvent.click(partnerSide)

    await waitFor(() => expect(screen.getAllByRole('switch')[1]).toBeEnabled())
    expect(toastError).toHaveBeenCalled()
  })

  it('renders a declined invite with the invite form', async () => {
    mockState(state({ status: 'declined' }))

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Invite declined/)).toBeInTheDocument())
    expect(screen.getByRole('textbox')).toBeInTheDocument()
  })

  it('sends an invite from the form', async () => {
    mockState(null)

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByRole('textbox')).toBeInTheDocument())
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'wife@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: /send invite/i }))

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/partner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'wife@example.com' }),
      })
    )
  })

  it('removes an accepted partner only after the confirm action', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/partner/remove'
        ? jsonResponse({ partnership: null })
        : jsonResponse({ partnership: state() })
    )

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Remove partner' }))

    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    // The dialog is open and no request has been sent yet.
    expect(fetchMock).not.toHaveBeenCalledWith('/api/partner/remove', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/partner/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: 'u2' }),
      })
    )
    await waitFor(() => expect(screen.getByRole('textbox')).toBeInTheDocument())
    expect(screen.queryByText('Wife')).toBeNull()
  })

  it('cancels an outgoing invite only after the confirm action', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/partner/remove'
        ? jsonResponse({ partnership: null })
        : jsonResponse({ partnership: state({ status: 'pending', direction: 'outgoing' }) })
    )

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Invite sent to Wife/)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }))

    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    expect(fetchMock).not.toHaveBeenCalledWith('/api/partner/remove', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Cancel invite' }))

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/partner/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: 'u2' }),
      })
    )
    await waitFor(() => expect(screen.getByRole('textbox')).toBeInTheDocument())
    expect(screen.queryByText(/Invite sent to Wife/)).toBeNull()
  })

  it('keeps the accepted state and toasts the body error when the remove fails', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/partner/remove'
        ? { ok: false, status: 403, json: async () => ({ error: 'Use Decline to answer this invite' }) }
        : jsonResponse({ partnership: state() })
    )

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Remove partner' }))
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Use Decline to answer this invite')
    )
    expect(screen.getAllByRole('switch')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Remove partner' })).toBeEnabled()
  })

  it('keeps the outgoing invite and toasts the body error when the cancel fails', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/partner/remove'
        ? { ok: false, status: 409, json: async () => ({ error: 'Nothing to remove' }) }
        : jsonResponse({ partnership: state({ status: 'pending', direction: 'outgoing' }) })
    )

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Invite sent to Wife/)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }))
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel invite' }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Nothing to remove'))
    expect(screen.getByText(/Invite sent to Wife/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeEnabled()
  })

  it('toasts a load error and falls back to the invite form when the read is not ok', async () => {
    fetchMock.mockImplementation(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: 'boom' }),
    }))

    render(<PartnerSection />)

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to load partner'))
    expect(screen.getByRole('textbox')).toBeInTheDocument()
  })

  it('toasts the body error when the accept is refused', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/partner/accept'
        ? { ok: false, status: 409, json: async () => ({ error: 'Nothing to accept' }) }
        : jsonResponse({ partnership: state({ status: 'pending', direction: 'incoming' }) })
    )

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getByText(/Wife invited you/)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /accept/i }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Nothing to accept'))
    expect(screen.getByRole('button', { name: /accept/i })).toBeEnabled()
  })

  it('toasts the body error when the permission update is refused', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/partner/permissions'
        ? { ok: false, status: 403, json: async () => ({ error: 'Not allowed' }) }
        : jsonResponse({ partnership: state() })
    )

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('switch')[1])

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Not allowed'))
    expect(screen.getAllByRole('switch')[1]).toBeEnabled()
  })

  it('toasts the failure message when the remove fetch rejects', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/partner/remove') throw new Error('network down')
      return jsonResponse({ partnership: state() })
    })

    render(<PartnerSection />)

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Remove partner' }))
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to remove partner'))
    expect(screen.getAllByRole('switch')).toHaveLength(2)
  })

  it('survives a body that is not JSON on every path', async () => {
    const badJson = { ok: true, status: 200, json: async () => { throw new Error('not json') } }
    const badJsonError = { ok: false, status: 502, json: async () => { throw new Error('not json') } }

    // A 200 with a non-JSON body still clears the section to the invite form.
    fetchMock.mockImplementation(async () => badJson)
    const first = render(<PartnerSection />)
    await waitFor(() => expect(screen.getByRole('textbox')).toBeInTheDocument())
    first.unmount()

    // A non-200 with a non-JSON body falls back to the generic message.
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/partner' ? jsonResponse({ partnership: state() }) : badJsonError
    )
    const second = render(<PartnerSection />)
    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('switch')[1])
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to update permission'))
    second.unmount()

    toastError.mockReset()
    const third = render(<PartnerSection />)
    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Remove partner' }))
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to remove partner'))
    third.unmount()
  })

  it('uses design tokens only and renders both toggles as switches', async () => {
    mockState(state())

    const { container } = render(<PartnerSection />)

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(2))
    const markup = container.innerHTML
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(markup).not.toMatch(/rgb\(|hsl\(/)
    expect(markup).not.toMatch(
      /\b(?:text|bg|border|ring|from|to|via)-(?:white|black|red|blue|green|yellow|orange|purple|pink|gray|grey|slate|zinc|neutral|stone|amber|lime|emerald|teal|cyan|sky|indigo|violet|fuchsia|rose)(?:-\d{2,3})?\b/
    )
  })
})
