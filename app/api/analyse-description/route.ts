export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { checkScanRateLimit } from '@/lib/scan-rate-limit'
import { DESCRIPTION_MAX_CHARS, DESCRIBE_FOOD_PROMPT, parseFoodApproximation } from '@/lib/food-approximation'

// A 300-character description fits in well under a kilobyte, so 8 KB leaves room for the JSON
// envelope and rejects a body that would be buffered before the length check runs.
const MAX_BODY_BYTES = 8 * 1024

// The provider reply is untrusted, so the parser owns the bounds and this line owns the framing.
function completedEvent(raw: string): string {
  return `data: ${JSON.stringify({ status: 'completed', result: parseFoodApproximation(raw) })}\n\n`
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  if (!process.env.ABACUSAI_API_KEY) {
    console.error('ABACUSAI_API_KEY environment variable is not set')
    return NextResponse.json({ error: 'AI service not configured. Set ABACUSAI_API_KEY.' }, { status: 500 })
  }

  const limit = await checkScanRateLimit(session.user.id, undefined, 'description')
  if (!limit.allowed) {
    return NextResponse.json(
      { error: limit.message },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    )
  }

  // The body is buffered by json() before the 300-character bound is known, so the declared length
  // is the only bound that runs before the first copy. A missing or malformed length cannot be
  // bounded at all, so it is refused rather than parsed.
  const declaredLength = request.headers.get('content-length')
  const contentLength = Number(declaredLength)
  const bounded = declaredLength !== null && /^\d+$/.test(declaredLength.trim()) && contentLength > 0
  if (!bounded || contentLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Request body must be 8 KB or smaller' }, { status: 413 })
  }

  const body = (await request.json().catch(() => null)) as { description?: unknown } | null
  const rawDescription = body?.description
  const description = typeof rawDescription === 'string' ? rawDescription.trim() : ''
  if (!description) return NextResponse.json({ error: 'Description required' }, { status: 400 })
  if (description.length > DESCRIPTION_MAX_CHARS) {
    return NextResponse.json(
      { error: `Description must be ${DESCRIPTION_MAX_CHARS} characters or fewer` },
      { status: 400 },
    )
  }

  // A refused connection rejects the fetch itself, so the handler needs this catch to answer with
  // JSON instead of an unhandled rejection.
  try {
    const response = await fetch('https://routellm.abacus.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.ABACUSAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'gemma-4-31b-it',
        messages: [
          {
            role: 'user',
            content: [{ type: 'text', text: `${DESCRIBE_FOOD_PROMPT}\n\nFood description: ${description}` }],
          },
        ],
        stream: true,
        max_tokens: 1000,
        response_format: { type: 'json_object' },
      }),
    })

    if (!response.ok) {
      const errText = await response.text()
      console.error('LLM API error:', response.status, errText)
      let message = 'Failed to analyze description'
      if (response.status === 403) message = 'Invalid or expired API key. Check ABACUSAI_API_KEY.'
      else if (response.status === 429) message = 'Rate limit exceeded. Try again in a moment.'
      else if (response.status === 400) message = 'The AI could not process this description. Try a shorter description.'
      else if (response.status === 404) message = 'Model not found. The configured model id may be incorrect.'
      // The provider detail separates a credit failure from a rate limit from a bad model id.
      try {
        const parsed = JSON.parse(errText)
        const detail = parsed?.error?.message || parsed?.message || parsed?.error || ''
        if (detail) message = `${message} (${String(detail).slice(0, 180)})`
      } catch {
        // A non-JSON body carries no detail; the mapped message stands.
      }
      return NextResponse.json({ error: message, status: response.status }, { status: 500 })
    }

    const reader = response.body?.getReader()
    if (!reader) return NextResponse.json({ error: 'No response stream' }, { status: 500 })

    const decoder = new TextDecoder()
    const encoder = new TextEncoder()

    const stream = new ReadableStream({
      async start(controller) {
        let buffer = ''
        let partialRead = ''
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            partialRead += decoder.decode(value, { stream: true })
            const lines = partialRead.split('\n')
            partialRead = lines.pop() ?? ''
            for (const line of lines) {
              if (!line.startsWith('data: ')) continue
              const data = line.slice(6)
              if (data === '[DONE]') {
                controller.enqueue(encoder.encode(completedEvent(buffer)))
                return
              }
              try {
                const parsed = JSON.parse(data)
                buffer += parsed.choices?.[0]?.delta?.content ?? ''
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({ status: 'processing', message: 'Analyzing description...' })}\n\n`,
                  ),
                )
              } catch {
                // A keep-alive or comment line is not JSON; the next chunk carries the content.
              }
            }
          }
          // An empty stream still owes the client one completed event, and the parser answers the
          // seven defaults for an empty buffer.
          controller.enqueue(encoder.encode(completedEvent(buffer)))
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Stream error'
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ status: 'error', message })}\n\n`))
        } finally {
          // A client that disconnected mid-stream leaves the controller errored, and close()
          // throws on it. The stream is already gone, so the throw carries no information.
          try {
            controller.close()
          } catch {
            // The stream is closed or errored; there is nothing left to close.
          }
        }
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    })
  } catch (error) {
    console.error('Analyse description error:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Failed to analyze description' }, { status: 500 })
  }
}
