// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const push = vi.fn()
const back = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, back }) }))

import { DescribeView } from './describe-view'

const fetchMock = vi.fn()

const COMPLETED = {
  name: 'Chicken breast',
  servingSizeG: 150,
  cal: 248,
  fatG: 5.4,
  carbG: 0,
  proteinG: 46.5,
  typicalG: 150,
}

function sseResponse(lines: string[]): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(line))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => body }
}

function failed(status: number, body: unknown) {
  return { ok: false, status, json: async () => body }
}

/** The analyse call answers with a completed event; the accept call answers with `accept`. */
function stubFetch(accept: unknown = ok({ id: 'f1' })) {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (url === '/api/analyse-description') {
      return sseResponse([
        'data: {"status":"processing","message":"Analyzing description..."}\n\n',
        `data: ${JSON.stringify({ status: 'completed', result: COMPLETED })}\n\n`,
      ])
    }
    if (url === '/api/foods') return accept
    return failed(404, {})
  })
}

function analyseCall() {
  return fetchMock.mock.calls.find(([input]) => String(input) === '/api/analyse-description')
}

function acceptCalls() {
  return fetchMock.mock.calls.filter(([input]) => String(input) === '/api/foods')
}

async function analyse(description = 'grilled chicken breast, 150 g') {
  render(<DescribeView />)
  fireEvent.change(screen.getByLabelText('Food description'), { target: { value: description } })
  fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))
  await screen.findByRole('button', { name: /Add to Food Database/ })
}

beforeEach(() => {
  fetchMock.mockReset()
  push.mockReset()
  back.mockReset()
  stubFetch()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DescribeView — empty state', () => {
  it('renders the description field and the Analyse control', () => {
    render(<DescribeView />)

    expect(screen.getByLabelText('Food description')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Analyse/ })).toBeInTheDocument()
  })

  it('cuts a 400-character description to 300', () => {
    render(<DescribeView />)

    const field = screen.getByLabelText('Food description')
    fireEvent.change(field, { target: { value: 'x'.repeat(400) } })

    expect((field as HTMLTextAreaElement).value).toHaveLength(300)
  })

  it('posts the trimmed description to the analyse route', async () => {
    await analyse('  grilled chicken breast  ')

    const body = JSON.parse(String((analyseCall()?.[1] as RequestInit).body))

    expect(body).toEqual({ description: 'grilled chicken breast' })
  })
})

describe('DescribeView — review state', () => {
  it('renders the review form after a completed event', async () => {
    await analyse()

    expect(screen.getByText('Review before you add')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Chicken breast')).toBeInTheDocument()
    expect(screen.getAllByRole('textbox')).toHaveLength(7)
    expect(screen.getByRole('button', { name: /Add to Food Database/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Describe another' })).toBeInTheDocument()
  })

  it('posts the accepted food to /api/foods with force false', async () => {
    await analyse()

    fireEvent.click(screen.getByRole('button', { name: /Add to Food Database/ }))

    await waitFor(() => expect(acceptCalls()).toHaveLength(1))
    const body = JSON.parse(String((acceptCalls()[0][1] as RequestInit).body))

    expect(body).toEqual({
      name: 'Chicken breast',
      amountG: 150,
      cal: 248,
      proteinG: 46.5,
      fatG: 5.4,
      carbG: 0,
      typicalG: 150,
      force: false,
    })
    await waitFor(() => expect(back).toHaveBeenCalled())
  })

  it('shows the duplicate block on a 409 and retries with force true', async () => {
    stubFetch(failed(409, { error: 'duplicate', foods: [{ id: 'f9', name: 'Chicken breast' }] }))
    await analyse()

    fireEvent.click(screen.getByRole('button', { name: /Add to Food Database/ }))

    expect(await screen.findByText('A food with this name already exists.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Add anyway' }))

    await waitFor(() => expect(acceptCalls()).toHaveLength(2))
    const body = JSON.parse(String((acceptCalls()[1][1] as RequestInit).body))

    expect(body.force).toBe(true)
  })

  it('returns to the empty state through Describe another', async () => {
    await analyse()

    fireEvent.click(screen.getByRole('button', { name: 'Describe another' }))

    expect(screen.queryByRole('button', { name: /Add to Food Database/ })).toBeNull()
    expect(screen.getByLabelText('Food description')).toBeInTheDocument()
  })
})

describe('DescribeView — review form edits', () => {
  it('writes a typed name and a typed macro back into the form', async () => {
    await analyse()

    const name = screen.getByDisplayValue('Chicken breast')
    fireEvent.change(name, { target: { value: 'Chicken thigh' } })
    expect(screen.getByDisplayValue('Chicken thigh')).toBeInTheDocument()

    const cal = screen.getByDisplayValue('248')
    fireEvent.change(cal, { target: { value: '300' } })
    expect(screen.getByDisplayValue('300')).toBeInTheDocument()
  })

  it('shows the field messages when the form cannot be saved', async () => {
    await analyse()

    fireEvent.change(screen.getByDisplayValue('Chicken breast'), { target: { value: '' } })
    fireEvent.change(screen.getByDisplayValue('248'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /Add to Food Database/ }))

    expect(await screen.findByText('Enter a name')).toBeInTheDocument()
    expect(screen.getByText('Enter a number')).toBeInTheDocument()
    expect(acceptCalls()).toHaveLength(0)
  })

  it('rejects a negative macro', async () => {
    await analyse()

    fireEvent.change(screen.getByDisplayValue('248'), { target: { value: '-1' } })
    fireEvent.click(screen.getByRole('button', { name: /Add to Food Database/ }))

    expect(await screen.findByText('Must be zero or more')).toBeInTheDocument()
    expect(acceptCalls()).toHaveLength(0)
  })

  it('fills the documented defaults for a result with no fields', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') {
        return sseResponse(['data: {"status":"completed","result":{}}\n\n'])
      }
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    await screen.findByRole('button', { name: /Add to Food Database/ })
    expect(screen.getAllByDisplayValue('100')).toHaveLength(2)
    expect(screen.getAllByDisplayValue('0')).toHaveLength(4)
  })
})

describe('DescribeView — stream teardown', () => {
  it('cancels the reader once the completed event arrives', async () => {
    const cancel = vi.fn()
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') {
        const encoder = new TextEncoder()
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ status: 'completed', result: COMPLETED })}\n\n`),
            )
          },
          cancel,
        })
        return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      }
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    await screen.findByRole('button', { name: /Add to Food Database/ })
    await waitFor(() => expect(cancel).toHaveBeenCalled())
  })
})

describe('DescribeView — stop control', () => {
  it('carries a Stop control that aborts the analyse request', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      // The analyse request never settles, so the streaming state stays on screen.
      if (url === '/api/analyse-description') return new Promise<Response>(() => {})
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    const stop = await screen.findByRole('button', { name: 'Stop' })
    const signal = (analyseCall()?.[1] as RequestInit).signal as AbortSignal

    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal.aborted).toBe(false)

    fireEvent.click(stop)

    expect(signal.aborted).toBe(true)
    await waitFor(() => expect(screen.getByRole('button', { name: /Analyse/ })).toBeInTheDocument())
  })
})

describe('DescribeView — error state', () => {
  it('shows the limiter message and a retry control on a 429', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') {
        return failed(429, { error: 'Too many description scans. Try again in 59 minutes.' })
      }
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    expect(
      await screen.findByText('Too many description scans. Try again in 59 minutes.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('shows the too-long message on a 413', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') {
        return failed(413, { error: 'Request body must be 8 KB or smaller' })
      }
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    expect(await screen.findByText('That description is too long. Shorten it and try again.')).toBeInTheDocument()
  })

  it('shows the session line on a 401', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') return failed(401, { error: 'Unauthorized' })
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    expect(await screen.findByText('Your session expired. Sign in again.')).toBeInTheDocument()
  })

  it('shows the fallback line when the analyse body carries no error field', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') return failed(500, { message: 'nope' })
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    expect(await screen.findByText('The analysis failed. Try again.')).toBeInTheDocument()
  })

  it('shows the fallback line when the stream reports an error event', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') {
        return sseResponse(['data: {"status":"error","message":"Stream error"}\n\n'])
      }
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    expect(await screen.findByText('Stream error')).toBeInTheDocument()
  })

  it('shows the network line when the analyse request throws', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') throw new TypeError('Failed to fetch')
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    expect(
      await screen.findByText('Could not reach the server. Check your connection and try again.'),
    ).toBeInTheDocument()
  })

  it('shows the fallback line when the response carries no stream', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input)
      if (url === '/api/analyse-description') return { ok: true, status: 200, body: null, json: async () => ({}) }
      return failed(404, {})
    })

    render(<DescribeView />)
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'oats' } })
    fireEvent.click(screen.getByRole('button', { name: /Analyse/ }))

    expect(await screen.findByText('The analysis failed. Try again.')).toBeInTheDocument()
  })

  it('retries the save, not the analyse, after a save failure', async () => {
    stubFetch(failed(500, { error: 'Failed to add' }))
    await analyse()

    fireEvent.click(screen.getByRole('button', { name: /Add to Food Database/ }))
    expect(await screen.findByText('Failed to add')).toBeInTheDocument()

    const analyseCallsBefore = fetchMock.mock.calls.filter(
      ([input]) => String(input) === '/api/analyse-description',
    ).length

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => expect(acceptCalls()).toHaveLength(2))
    expect(
      fetchMock.mock.calls.filter(([input]) => String(input) === '/api/analyse-description'),
    ).toHaveLength(analyseCallsBefore)
  })
})
