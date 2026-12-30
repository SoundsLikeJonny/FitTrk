import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/auth', () => ({ auth: vi.fn() }))

import { auth } from '@/auth'
import { POST } from './route'

const authMock = vi.mocked(auth)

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

function postRequest(formData: FormData): NextRequest {
  return new NextRequest('http://localhost/api/scan-label', { method: 'POST', body: formData })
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
})
