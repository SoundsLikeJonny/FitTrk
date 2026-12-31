import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/scan-rate-limit', () => ({ checkScanRateLimit: vi.fn() }))

import { auth } from '@/auth'
import { checkScanRateLimit } from '@/lib/scan-rate-limit'
import { POST } from './route'

const authMock = vi.mocked(auth)
const limiterMock = vi.mocked(checkScanRateLimit)

const ALLOWED = { allowed: true, count: 1, windowStart: 0 } as const
const DENIED = {
  allowed: false,
  count: 31,
  windowStart: 0,
  retryAfterSeconds: 3540,
  message: 'Too many label scans. Try again in 59 minutes.',
} as const

const LABEL_ONLY_PROMPT = `Analyze this nutrition label image. Extract the following information and respond in JSON format only:\n{\n  "name": "Product name if visible, otherwise describe the product",\n  "servingSizeG": serving size in grams (number),\n  "cal": calories per serving (number),\n  "fatG": total fat in grams per serving (number),\n  "carbG": total carbohydrates in grams per serving (number),\n  "proteinG": protein in grams per serving (number),\n  "typicalG": typical eaten amount in grams (same as serving size unless you can infer otherwise) (number)\n}\nRespond with raw JSON only. Do not include code blocks, markdown, or any other formatting.`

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

function postRequest(formData: FormData, headers?: Record<string, string>): NextRequest {
  return new NextRequest('http://localhost/api/scan-label', { method: 'POST', body: formData, headers })
}

function labelForm(): FormData {
  const formData = new FormData()
  formData.append('image', new File(['label-bytes'], 'label.jpg', { type: 'image/jpeg' }))
  return formData
}

function sentContent(fetchMock: ReturnType<typeof vi.fn>): ContentPart[] {
  const init = fetchMock.mock.calls[0][1] as RequestInit
  const body = JSON.parse(String(init.body)) as { messages: { content: ContentPart[] }[] }
  return body.messages[0].content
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

describe('POST /api/scan-label', () => {
  it('sends one image part for a label-only request and rejects a request with no image', async () => {
    const empty = await POST(postRequest(new FormData()))

    expect(empty.status).toBe(400)
    expect(await empty.json()).toEqual({ error: 'No image provided' })
    expect(fetchMock).not.toHaveBeenCalled()

    const res = await POST(postRequest(labelForm()))

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://routellm.abacus.ai/v1/chat/completions')

    const content = sentContent(fetchMock)
    expect(content).toHaveLength(2)
    expect(content[0].type).toBe('text')
    expect(content[1].type).toBe('image_url')
    expect(content[0].text).toBe(LABEL_ONLY_PROMPT)
  })

  it('sends two image parts, label first, when a front photo is present', async () => {
    const formData = labelForm()
    formData.append('frontImage', new File(['front-bytes'], 'front.jpg', { type: 'image/jpeg' }))

    const res = await POST(postRequest(formData))

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const content = sentContent(fetchMock)
    expect(content).toHaveLength(3)
    expect(content[0].type).toBe('text')
    expect(content[1].type).toBe('image_url')
    expect(content[2].type).toBe('image_url')
    expect(content[1].image_url?.url).toContain(Buffer.from('label-bytes').toString('base64'))
    expect(content[2].image_url?.url).toContain(Buffer.from('front-bytes').toString('base64'))
    expect(content[0].text).toMatch(/brand/i)
    expect(content[0].text).toMatch(/front/i)
  })

  it('keeps the seven result keys in the completed event', async () => {
    const payload = '{"name":"Oats","servingSizeG":40,"cal":150,"fatG":3,"carbG":27,"proteinG":5,"typicalG":40}'
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: payload } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )

    const res = await POST(postRequest(labelForm()))
    const text = await res.text()
    const events = text
      .split('\n\n')
      .filter(line => line.startsWith('data: '))
      .map(line => JSON.parse(line.slice(6)) as { status: string; result?: Record<string, unknown> })
    const completed = events.find(event => event.status === 'completed')

    expect(completed).toBeDefined()
    expect(Object.keys(completed?.result ?? {}).sort()).toEqual([
      'cal',
      'carbG',
      'fatG',
      'name',
      'proteinG',
      'servingSizeG',
      'typicalG',
    ])
    expect(completed?.result).toEqual({
      name: 'Oats',
      servingSizeG: 40,
      cal: 150,
      fatG: 3,
      carbG: 27,
      proteinG: 5,
      typicalG: 40,
    })
  })

  it('rejects a request whose Content-Length exceeds the body cap with 413 before the body is parsed', async () => {
    const request = postRequest(labelForm(), { 'content-length': String(16 * 1024 * 1024 + 64 * 1024 + 1) })
    const formDataSpy = vi.spyOn(request, 'formData')

    const res = await POST(request)

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Image must be 8 MB or smaller' })
    expect(formDataSpy).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts a request whose Content-Length is above 8 MB but below the body cap', async () => {
    const formData = new FormData()
    formData.append(
      'image',
      new File([new Uint8Array(8 * 1024 * 1024)], 'limit.jpg', { type: 'image/jpeg' }),
    )
    const request = postRequest(formData, { 'content-length': String(8 * 1024 * 1024 + 4096) })

    const res = await POST(request)

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentContent(fetchMock)[1].image_url?.url).toContain('data:image/jpeg;base64,')
  })

  it('rejects an image part over 8 MB with 413 and sends no request', async () => {
    const formData = new FormData()
    formData.append(
      'image',
      new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'huge.jpg', { type: 'image/jpeg' }),
    )

    const res = await POST(postRequest(formData))

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Image must be 8 MB or smaller' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects a frontImage part over 8 MB with 413 and sends no request', async () => {
    const formData = labelForm()
    formData.append(
      'frontImage',
      new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'huge-front.jpg', { type: 'image/jpeg' }),
    )

    const res = await POST(postRequest(formData))

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Image must be 8 MB or smaller' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts an image at the 8 MB limit and reaches the provider stub', async () => {
    const formData = new FormData()
    formData.append(
      'image',
      new File([new Uint8Array(8 * 1024 * 1024)], 'limit.jpg', { type: 'image/jpeg' }),
    )

    const res = await POST(postRequest(formData))

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('rejects an image part whose type is not an allowed image type with 415', async () => {
    const formData = new FormData()
    formData.append('image', new File(['<html></html>'], 'label.html', { type: 'text/html' }))

    const res = await POST(postRequest(formData))

    expect(res.status).toBe(415)
    expect(await res.json()).toEqual({ error: 'Image must be a JPEG, PNG, WebP, HEIC or HEIF file' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects a frontImage part whose type is not an allowed image type with 415', async () => {
    const formData = labelForm()
    formData.append('frontImage', new File(['<html></html>'], 'front.html', { type: 'text/html' }))

    const res = await POST(postRequest(formData))

    expect(res.status).toBe(415)
    expect(await res.json()).toEqual({ error: 'Image must be a JPEG, PNG, WebP, HEIC or HEIF file' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts image/jpeg, image/png and image/webp parts', async () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      fetchMock.mockResolvedValueOnce(sseResponse(['data: [DONE]\n\n']))
      const formData = new FormData()
      formData.append('image', new File(['label-bytes'], 'label', { type }))

      const res = await POST(postRequest(formData))

      expect(res.status).toBe(200)
    }

    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('accepts image/heic and image/heif parts', async () => {
    for (const type of ['image/heic', 'image/heif']) {
      fetchMock.mockResolvedValueOnce(sseResponse(['data: [DONE]\n\n']))
      const formData = new FormData()
      formData.append('image', new File(['label-bytes'], 'label', { type }))

      const res = await POST(postRequest(formData))

      expect(res.status).toBe(200)
    }

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('POST /api/scan-label rate limit', () => {
  it('calls the limiter once with the session user id', async () => {
    const res = await POST(postRequest(labelForm()))

    expect(res.status).toBe(200)
    expect(limiterMock).toHaveBeenCalledTimes(1)
    expect(limiterMock.mock.calls[0][0]).toBe('u1')
  })

  it('returns 401 and never calls the limiter when there is no session', async () => {
    authMock.mockResolvedValue(null as never)

    const res = await POST(postRequest(labelForm()))

    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(limiterMock).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 500 and never calls the limiter when the key is missing', async () => {
    vi.stubEnv('ABACUSAI_API_KEY', '')

    const res = await POST(postRequest(labelForm()))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'AI service not configured. Set ABACUSAI_API_KEY.' })
    expect(limiterMock).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 429 before the body is parsed when the limiter denies', async () => {
    limiterMock.mockResolvedValue(DENIED as never)
    const request = postRequest(labelForm())
    const formDataSpy = vi.spyOn(request, 'formData')

    const res = await POST(request)

    expect(res.status).toBe(429)
    expect(formDataSpy).not.toHaveBeenCalled()
  })

  it('returns the limiter message in the 429 body', async () => {
    limiterMock.mockResolvedValue(DENIED as never)

    const res = await POST(postRequest(labelForm()))
    const body = (await res.json()) as { error: string }

    expect(body).toEqual({ error: 'Too many label scans. Try again in 59 minutes.' })
    expect(body.error).not.toContain('\n    at ')
    expect(body.error).not.toContain('/home/')
  })

  it('returns the retry seconds in the Retry-After header', async () => {
    limiterMock.mockResolvedValue(DENIED as never)

    const res = await POST(postRequest(labelForm()))
    const header = res.headers.get('retry-after')

    expect(header).toBe('3540')
    expect(header).toMatch(/^\d+$/)
  })

  it('spends no provider credit on a 429', async () => {
    limiterMock.mockResolvedValue(DENIED as never)

    const res = await POST(postRequest(labelForm()))

    expect(res.status).toBe(429)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('spends one count on a 413 from the Content-Length cap', async () => {
    const request = postRequest(labelForm(), { 'content-length': String(16 * 1024 * 1024 + 64 * 1024 + 1) })

    const res = await POST(request)

    expect(res.status).toBe(413)
    expect(limiterMock).toHaveBeenCalledTimes(1)
  })

  it('spends one count on a 415 from an unlisted part type', async () => {
    const formData = new FormData()
    formData.append('image', new File(['<html></html>'], 'label.html', { type: 'text/html' }))

    const res = await POST(postRequest(formData))

    expect(res.status).toBe(415)
    expect(limiterMock).toHaveBeenCalledTimes(1)
  })

  it('reaches the provider once when the limiter allows', async () => {
    const res = await POST(postRequest(labelForm()))

    expect(res.status).toBe(200)
    expect(limiterMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
