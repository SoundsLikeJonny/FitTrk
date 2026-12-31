import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/scan-rate-limit', () => ({ checkScanRateLimit: vi.fn() }))

import { auth } from '@/auth'
import { checkScanRateLimit } from '@/lib/scan-rate-limit'
import { DESCRIBE_FOOD_PROMPT } from '@/lib/food-approximation'
import { POST } from './route'

const authMock = vi.mocked(auth)
const limiterMock = vi.mocked(checkScanRateLimit)

const ALLOWED = { allowed: true, count: 1, windowStart: 0 } as const
const DENIED = {
  allowed: false,
  count: 31,
  windowStart: 0,
  retryAfterSeconds: 3540,
  message: 'Too many description scans. Try again in 59 minutes.',
} as const

const ROUTE_SOURCE = readFileSync(new URL('./route.ts', import.meta.url), 'utf8')

type ContentPart = { type: string; text?: string; image_url?: { url: string } }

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

function failingSseResponse(): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new Error('stream broke'))
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

type SseEvent = { status: string; message?: string; result?: Record<string, unknown> }

async function readEvents(res: Response): Promise<SseEvent[]> {
  const text = await res.text()
  return text
    .split('\n\n')
    .filter((chunk) => chunk.startsWith('data: '))
    .map((chunk) => JSON.parse(chunk.slice(6)) as SseEvent)
}

// A real HTTP request carries a declared length, and the route refuses a body it cannot bound
// before json() buffers it. The helper sets the header the client would send.
function postRequest(body: unknown): NextRequest {
  const payload = JSON.stringify(body)
  return new NextRequest('http://localhost/api/analyse-description', {
    method: 'POST',
    body: payload,
    headers: { 'Content-Type': 'application/json', 'content-length': String(payload.length) },
  })
}

function sentBody(fetchMock: ReturnType<typeof vi.fn>): {
  model: string
  stream: boolean
  max_tokens: number
  response_format: { type: string }
  messages: { role: string; content: ContentPart[] }[]
} {
  const init = fetchMock.mock.calls[0][1] as RequestInit
  return JSON.parse(String(init.body))
}

const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubEnv('ABACUSAI_API_KEY', 'test-key')
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(sseResponse(['data: [DONE]\n\n']))
  authMock.mockResolvedValue({ user: { id: 'u1' } } as never)
  limiterMock.mockReset()
  limiterMock.mockResolvedValue(ALLOWED as never)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('POST /api/analyse-description module shape', () => {
  it('exports an async POST handler', () => {
    expect(typeof POST).toBe('function')
  })

  it('starts with the force-dynamic export before the imports', () => {
    expect(ROUTE_SOURCE.split('\n')[0]).toBe("export const dynamic = 'force-dynamic'")
  })
})

describe('POST /api/analyse-description auth', () => {
  it('returns 401 and calls neither the limiter nor the provider when there is no session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(limiterMock).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('POST /api/analyse-description provider key', () => {
  it('returns 500 and calls neither the limiter nor the provider when the key is missing', async () => {
    vi.stubEnv('ABACUSAI_API_KEY', '')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'AI service not configured. Set ABACUSAI_API_KEY.' })
    expect(limiterMock).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(consoleError.mock.calls.flat().map(String).join(' ')).not.toContain('test-key')
    consoleError.mockRestore()
  })
})

describe('POST /api/analyse-description rate limit', () => {
  it('calls the limiter once with the session user id and the description noun', async () => {
    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(200)
    expect(limiterMock).toHaveBeenCalledTimes(1)
    expect(limiterMock.mock.calls[0]).toEqual(['u1', undefined, 'description'])
  })

  it('returns 429 with the limiter message and whole retry seconds when the limiter denies', async () => {
    limiterMock.mockResolvedValue(DENIED as never)

    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({
      error: 'Too many description scans. Try again in 59 minutes.',
    })
    expect(res.headers.get('retry-after')).toBe('3540')
    expect(res.headers.get('retry-after')).toMatch(/^\d+$/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('POST /api/analyse-description description bounds', () => {
  it.each([
    ['an absent description', {}],
    ['a non-string description', { description: 42 }],
    ['a blank description', { description: '   ' }],
    ['an empty description', { description: '' }],
  ])('returns 400 with Description required for %s', async (_label, body) => {
    const res = await POST(postRequest(body))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Description required' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 400 with Description required for a body that is not JSON', async () => {
    const request = new NextRequest('http://localhost/api/analyse-description', {
      method: 'POST',
      body: 'not json',
      headers: { 'Content-Type': 'application/json', 'content-length': '8' },
    })

    const res = await POST(request)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Description required' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 413 without calling the provider when the declared body is above the bound', async () => {
    const payload = JSON.stringify({ description: 'a'.repeat(4 * 1024 * 1024) })
    const request = new NextRequest('http://localhost/api/analyse-description', {
      method: 'POST',
      body: payload,
      headers: {
        'Content-Type': 'application/json',
        'content-length': String(payload.length),
      },
    })

    const res = await POST(request)

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Request body must be 8 KB or smaller' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 413 when the content-length header is absent', async () => {
    // Number('') is 0, so a guard that only compares the parsed value lets an unbounded body
    // reach json(), which buffers all of it.
    const request = new NextRequest('http://localhost/api/analyse-description', {
      method: 'POST',
      body: JSON.stringify({ description: 'a bowl of oats' }),
      headers: { 'Content-Type': 'application/json' },
    })

    const res = await POST(request)

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Request body must be 8 KB or smaller' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['a non-numeric length', 'abc'],
    ['a zero length', '0'],
    ['a negative length', '-12'],
    ['an empty length', ''],
  ])('returns 413 for %s', async (_label, value) => {
    const request = new NextRequest('http://localhost/api/analyse-description', {
      method: 'POST',
      body: JSON.stringify({ description: 'a bowl of oats' }),
      headers: { 'Content-Type': 'application/json', 'content-length': value },
    })

    const res = await POST(request)

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Request body must be 8 KB or smaller' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 400 with the length message for a 301-character description', async () => {
    const res = await POST(postRequest({ description: 'a'.repeat(301) }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Description must be 300 characters or fewer' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts a 300-character description', async () => {
    const res = await POST(postRequest({ description: 'a'.repeat(300) }))

    expect(res.status).toBe(200)
  })
})

describe('POST /api/analyse-description provider request', () => {
  it('sends the model id, stream, max_tokens and the json_object response format', async () => {
    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://routellm.abacus.ai/v1/chat/completions')

    const body = sentBody(fetchMock)
    expect(body.model).toBe('gemma-4-31b-it')
    expect(body.stream).toBe(true)
    expect(body.max_tokens).toBe(1000)
    expect(body.response_format).toEqual({ type: 'json_object' })
  })

  it('sends one text part holding the prompt and the trimmed description, and no image part', async () => {
    await POST(postRequest({ description: '  a bowl of oats  ' }))

    const content = sentBody(fetchMock).messages[0].content

    expect(content).toHaveLength(1)
    expect(content[0].type).toBe('text')
    expect(content[0].text).toContain(DESCRIBE_FOOD_PROMPT)
    expect(content[0].text).toContain('a bowl of oats')
    expect(content[0].text).not.toContain('  a bowl of oats  ')
    expect(content.filter((part) => part.type === 'image_url')).toEqual([])
    expect(JSON.stringify(content)).not.toContain('image_url')
  })
})

describe('POST /api/analyse-description stream response', () => {
  it('sets the three SSE headers on the 200 response', async () => {
    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/event-stream')
    expect(res.headers.get('cache-control')).toBe('no-cache')
    expect(res.headers.get('connection')).toBe('keep-alive')
  })

  it('emits a processing event with a string message', async () => {
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: '{"name":"Oats"}' } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const events = await readEvents(res)

    const processing = events.filter((event) => event.status === 'processing')
    expect(processing.length).toBeGreaterThanOrEqual(1)
    expect(typeof processing[0].message).toBe('string')
    expect(processing[0].message).toBe('Analyzing description...')
  })

  it('emits one completed event whose result carries exactly the seven keys', async () => {
    const payload =
      '{"name":"Oats","servingSizeG":40,"cal":150,"fatG":3,"carbG":27,"proteinG":5,"typicalG":40}'
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: payload } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const events = await readEvents(res)
    const completed = events.filter((event) => event.status === 'completed')

    expect(completed).toHaveLength(1)
    expect(Object.keys(completed[0].result ?? {}).sort()).toEqual([
      'cal',
      'carbG',
      'fatG',
      'name',
      'proteinG',
      'servingSizeG',
      'typicalG',
    ])
    expect(completed[0].result).toEqual({
      name: 'Oats',
      servingSizeG: 40,
      cal: 150,
      fatG: 3,
      carbG: 27,
      proteinG: 5,
      typicalG: 40,
    })
  })

  it('emits one error event with a string message when the stream fails', async () => {
    fetchMock.mockResolvedValue(failingSseResponse())

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const events = await readEvents(res)
    const errors = events.filter((event) => event.status === 'error')

    expect(errors).toHaveLength(1)
    expect(typeof errors[0].message).toBe('string')
    expect(errors[0].message).not.toContain('\n    at ')
    expect(errors[0].message).not.toContain('/home/')
  })
})

describe('POST /api/analyse-description stream close', () => {
  it('guards the close so a failed enqueue cannot reject the stream start', () => {
    // A client that disconnects mid-stream makes controller.enqueue throw, and the catch block
    // enqueues again. The close in finally then throws on the errored stream and start() rejects.
    const finallyBlock = ROUTE_SOURCE.match(/finally \{([\s\S]*?)\n        \}/)

    expect(finallyBlock).not.toBeNull()
    expect(finallyBlock?.[1]).toContain('try {')
    expect(finallyBlock?.[1]).toContain('controller.close()')
    expect(finallyBlock?.[1]).toContain('catch {')
  })
})

describe('POST /api/analyse-description provider failure', () => {
  it('returns 500 with the failure message when the provider connection rejects', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(500)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'Failed to analyze description' })
    const logged = consoleError.mock.calls.flat().map(String).join(' ')
    expect(logged).not.toContain('test-key')
    expect(logged).not.toContain('\n    at ')
    consoleError.mockRestore()
  })

  it('returns 500 with the error and the provider status and no stack frame', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'quota exhausted' } }), {
        status: 402,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const body = (await res.json()) as { error: string; status: number }

    expect(res.status).toBe(500)
    expect(body.status).toBe(402)
    expect(typeof body.error).toBe('string')
    expect(body.error).not.toContain('\n    at ')
    expect(body.error).not.toContain('/home/')
    expect(body.error).not.toContain('test-key')
    consoleError.mockRestore()
  })

  it.each([
    [403, 'Invalid or expired API key. Check ABACUSAI_API_KEY.'],
    [429, 'Rate limit exceeded. Try again in a moment.'],
    [400, 'The AI could not process this description. Try a shorter description.'],
    [404, 'Model not found. The configured model id may be incorrect.'],
  ])('maps the provider status %s to its message', async (status, message) => {
    fetchMock.mockResolvedValue(new Response('', { status }))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const body = (await res.json()) as { error: string; status: number }

    expect(res.status).toBe(500)
    expect(body).toEqual({ error: message, status })
    consoleError.mockRestore()
  })
})

describe('POST /api/analyse-description stream edge cases', () => {
  it('emits one completed event with the seven defaults when the provider stream is empty', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 200 }))

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const events = await readEvents(res)
    const completed = events.filter((event) => event.status === 'completed')

    expect(completed).toHaveLength(1)
    expect(completed[0].result).toEqual({
      name: '',
      servingSizeG: 1,
      cal: 0,
      fatG: 0,
      carbG: 0,
      proteinG: 0,
      typicalG: 1,
    })
  })

  it('emits one completed event when the last line is DONE without a trailing newline', async () => {
    fetchMock.mockResolvedValue(sseResponse(['data: [DONE]']))

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const events = await readEvents(res)
    const completed = events.filter((event) => event.status === 'completed')

    expect(completed).toHaveLength(1)
    expect(completed[0].result).toEqual({
      name: '',
      servingSizeG: 1,
      cal: 0,
      fatG: 0,
      carbG: 0,
      proteinG: 0,
      typicalG: 1,
    })
  })

  it('emits the completed event when the stream ends without a DONE marker', async () => {
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: '{"name":"Oats","cal":150}' } }] })}\n\n`,
      ]),
    )

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const events = await readEvents(res)
    const completed = events.filter((event) => event.status === 'completed')

    expect(completed).toHaveLength(1)
    expect(completed[0].result).toEqual({
      name: 'Oats',
      servingSizeG: 1,
      cal: 150,
      fatG: 0,
      carbG: 0,
      proteinG: 0,
      typicalG: 1,
    })
  })

  it('returns 500 with No response stream when the provider body is absent', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }))

    const res = await POST(postRequest({ description: 'a bowl of oats' }))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'No response stream' })
  })

  it('emits the Stream error message when the stream rejects with a non-Error value', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.error('boom')
          },
        }),
        { status: 200 },
      ),
    )

    const res = await POST(postRequest({ description: 'a bowl of oats' }))
    const events = await readEvents(res)

    expect(events.filter((event) => event.status === 'error')).toEqual([
      { status: 'error', message: 'Stream error' },
    ])
  })
})
