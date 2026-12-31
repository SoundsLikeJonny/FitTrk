import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const doc = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'))
const responses = doc.paths['/api/scan-label'].post.responses

const ERROR_REF = '#/components/schemas/Error'
const RETRY_AFTER_DESCRIPTION =
  'Whole seconds until the current 60-minute window ends. The value is 1 or more.'

function findKeyTrails(node: unknown, key: string, trail: string[] = []): string[][] {
  if (node === null || typeof node !== 'object') return []
  const found: string[][] = []
  for (const [childKey, childValue] of Object.entries(node as Record<string, unknown>)) {
    if (childKey === key) found.push([...trail, childKey])
    found.push(...findKeyTrails(childValue, key, [...trail, childKey]))
  }
  return found
}

describe('POST /api/scan-label contract entry', () => {
  it('is located by its path key and carries the scanLabel operation id', () => {
    expect(doc.paths['/api/scan-label']).toBeDefined()
    expect(doc.paths['/api/scan-label'].post.operationId).toBe('scanLabel')
  })

  it('lists exactly the seven expected response keys', () => {
    expect(Object.keys(responses).sort()).toEqual(['200', '400', '401', '413', '415', '429', '500'])
  })
})

describe('413 payload too large', () => {
  it('has the payload too large description', () => {
    expect(responses['413'].description).toBe('Payload too large')
  })

  it('references the Error schema', () => {
    expect(responses['413'].content['application/json'].schema.$ref).toBe(ERROR_REF)
  })
})

describe('415 unsupported media type', () => {
  it('has the unsupported media type description', () => {
    expect(responses['415'].description).toBe('Unsupported media type')
  })

  it('references the Error schema', () => {
    expect(responses['415'].content['application/json'].schema.$ref).toBe(ERROR_REF)
  })
})

describe('429 too many requests', () => {
  it('has the too many requests description', () => {
    expect(responses['429'].description).toBe('Too many requests')
  })

  it('references the Error schema', () => {
    expect(responses['429'].content['application/json'].schema.$ref).toBe(ERROR_REF)
  })

  it('documents exactly one header, Retry-After', () => {
    expect(Object.keys(responses['429'].headers)).toEqual(['Retry-After'])
  })

  it('holds exactly the description and schema keys on the Retry-After header', () => {
    expect(Object.keys(responses['429'].headers['Retry-After']).sort()).toEqual([
      'description',
      'schema',
    ])
  })

  it('types the Retry-After schema as an integer of at least one', () => {
    expect(responses['429'].headers['Retry-After'].schema).toEqual({
      type: 'integer',
      minimum: 1,
    })
  })

  it('describes the Retry-After value as whole seconds', () => {
    expect(responses['429'].headers['Retry-After'].description).toBe(RETRY_AFTER_DESCRIPTION)
  })
})

describe('existing responses keep their shape', () => {
  it('keeps the 200 entry as an SSE string stream', () => {
    expect(responses['200'].description).toContain('SSE stream')
    expect(responses['200'].content['text/event-stream'].schema.type).toBe('string')
  })

  it.each([
    ['400', 'Bad request'],
    ['401', 'Unauthorized'],
    ['500', 'Server error'],
  ])('keeps the %s entry with its description and Error reference', (status, description) => {
    expect(responses[status].description).toBe(description)
    expect(responses[status].content['application/json'].schema.$ref).toBe(ERROR_REF)
  })
})

describe('document-wide invariants', () => {
  it('adds no 413, 415 or 429 response to any other path', () => {
    const offenders: string[] = []
    for (const [pathKey, pathItem] of Object.entries(doc.paths as Record<string, unknown>)) {
      if (pathKey === '/api/scan-label') continue
      for (const [method, operation] of Object.entries(pathItem as Record<string, unknown>)) {
        const operationResponses = (operation as { responses?: Record<string, unknown> }).responses
        if (!operationResponses) continue
        for (const status of ['413', '415', '429']) {
          if (status in operationResponses) offenders.push(`${method.toUpperCase()} ${pathKey} ${status}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('holds 28 path keys', () => {
    expect(Object.keys(doc.paths)).toHaveLength(28)
  })

  it('holds a headers key only on the 429 entry of /api/scan-label', () => {
    expect(findKeyTrails(doc, 'headers')).toEqual([
      ['paths', '/api/scan-label', 'post', 'responses', '429', 'headers'],
    ])
  })
})
