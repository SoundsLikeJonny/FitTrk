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

describe('T43 session contract', () => {
  const schemas = doc.components.schemas
  const sessionPath = doc.paths['/api/sessions/{id}']
  const jsonSchema = (entry: { content: Record<string, { schema: unknown }> }) =>
    entry.content['application/json'].schema as Record<string, any>

  it('T43-22 declares WorkoutSessionWithPartner as allOf over WorkoutSession', () => {
    const schema = schemas.WorkoutSessionWithPartner
    expect(schema.allOf).toHaveLength(2)
    expect(schema.allOf[0]).toEqual({ $ref: '#/components/schemas/WorkoutSession' })
  })

  it('T43-23 points the GET 200 response at WorkoutSessionWithPartner', () => {
    expect(jsonSchema(sessionPath.get.responses['200']).$ref).toBe(
      '#/components/schemas/WorkoutSessionWithPartner'
    )
  })

  it('T43-24 declares SetLog.createdByUserId as a nullable string', () => {
    expect(schemas.SetLog.properties.createdByUserId).toEqual({ type: 'string', nullable: true })
  })

  it('T43-25 declares the two rest columns on WorkoutSession', () => {
    expect(schemas.WorkoutSession.properties.restStartedAt).toEqual({
      type: 'string',
      format: 'date-time',
      nullable: true,
    })
    expect(schemas.WorkoutSession.properties.restDurationSec).toEqual({
      type: 'integer',
      nullable: true,
    })
  })

  it('T43-26 declares both rest fields on the PUT request body', () => {
    const properties = jsonSchema(sessionPath.put.requestBody).properties
    expect(properties.restStartedAt).toEqual({
      type: 'string',
      format: 'date-time',
      nullable: true,
    })
    expect(properties.restDurationSec).toEqual({ type: 'integer', nullable: true })
  })

  // A new required name would break the two exact assertions in app/api/sessions/route.test.ts and
  // the generated mobile client with it.
  it('T43-27 keeps both required arrays unchanged', () => {
    expect(schemas.WorkoutSession.required).toEqual([
      'id',
      'userId',
      'name',
      'startedAt',
      'setLogs',
    ])
    expect(schemas.SetLog.required).toEqual([
      'id',
      'sessionId',
      'exerciseId',
      'setNumber',
      'weight',
      'reps',
      'completed',
      'exercise',
    ])
  })

  it('T43-28 carries exactly the seven partner keys on WorkoutSessionPartner', () => {
    expect(Object.keys(schemas.WorkoutSessionPartner.properties).sort()).toEqual([
      'finishedAt',
      'id',
      'name',
      'restDurationSec',
      'restStartedAt',
      'setLogs',
      'userId',
    ])
  })
})

describe('POST /api/analyse-description contract entry', () => {
  const describeResponses = doc.paths['/api/analyse-description']?.post?.responses

  it('is located by its path key and carries the analyseDescription operation id', () => {
    expect(doc.paths['/api/analyse-description']).toBeDefined()
    expect(doc.paths['/api/analyse-description'].post.operationId).toBe('analyseDescription')
  })

  it('lists exactly the six expected response keys', () => {
    expect(Object.keys(describeResponses).sort()).toEqual(['200', '400', '401', '413', '429', '500'])
  })

  it('has the payload too large entry with its description and Error reference', () => {
    expect(describeResponses['413'].description).toBe('Payload too large')
    expect(describeResponses['413'].content['application/json'].schema.$ref).toBe(ERROR_REF)
  })

  it('keeps the 200 entry as an SSE string stream', () => {
    expect(describeResponses['200'].content['text/event-stream'].schema.type).toBe('string')
  })

  it.each([
    ['400', 'Bad request'],
    ['401', 'Unauthorized'],
    ['500', 'Server error'],
  ])('keeps the %s entry with its description and Error reference', (status, description) => {
    expect(describeResponses[status].description).toBe(description)
    expect(describeResponses[status].content['application/json'].schema.$ref).toBe(ERROR_REF)
  })

  it('carries the Retry-After header on the 429 entry', () => {
    expect(describeResponses['429'].description).toBe('Too many requests')
    expect(describeResponses['429'].content['application/json'].schema.$ref).toBe(ERROR_REF)
    expect(Object.keys(describeResponses['429'].headers)).toEqual(['Retry-After'])
    expect(describeResponses['429'].headers['Retry-After'].schema).toEqual({
      type: 'integer',
      minimum: 1,
    })
  })

  it('takes a JSON body with one bounded description string', () => {
    const schema = doc.paths['/api/analyse-description'].post.requestBody.content['application/json'].schema

    expect(doc.paths['/api/analyse-description'].post.requestBody.required).toBe(true)
    expect(schema.properties.description).toEqual({ type: 'string', minLength: 1, maxLength: 300 })
    expect(schema.required).toEqual(['description'])
  })
})

describe('T50 session start contract', () => {
  const schemas = doc.components.schemas
  const sessionsPath = doc.paths['/api/sessions']
  const jsonSchema = (entry: { content: Record<string, { schema: unknown }> }) =>
    entry.content['application/json'].schema as Record<string, any>

  it('T50-27 documents coop as a boolean on the POST body with no required array', () => {
    const body = jsonSchema(sessionsPath.post.requestBody)
    expect(body.properties.coop).toEqual({ type: 'boolean' })
    expect(body.required).toBeUndefined()
  })

  it('T50-28 references the Error schema from the 404 and 409 responses', () => {
    for (const status of ['404', '409']) {
      expect(jsonSchema(sessionsPath.post.responses[status]).$ref).toBe(ERROR_REF)
    }
  })

  it('T50-29 keeps both required arrays unchanged', () => {
    expect(schemas.WorkoutSession.required).toEqual([
      'id',
      'userId',
      'name',
      'startedAt',
      'setLogs',
    ])
    expect(schemas.SetLog.required).toEqual([
      'id',
      'sessionId',
      'exerciseId',
      'setNumber',
      'weight',
      'reps',
      'completed',
      'exercise',
    ])
  })

  it('T50-29 adds no path key', () => {
    // T54 adds the two coop preset paths, so the pinned count is 33.
    expect(Object.keys(doc.paths)).toHaveLength(33)
  })
})

describe('T51 session set contract', () => {
  const setsPath = doc.paths['/api/sessions/{id}/sets']
  const jsonSchema = (entry: { content: Record<string, { schema: unknown }> }) =>
    entry.content['application/json'].schema as Record<string, any>

  it('T51-16 declares partnerSetId as a string on the PUT body', () => {
    expect(jsonSchema(setsPath.put.requestBody).properties.partnerSetId).toEqual({ type: 'string' })
  })

  it('T51-17 drops the required array from the PUT body', () => {
    expect(jsonSchema(setsPath.put.requestBody).required).toBeUndefined()
  })

  it('T51-18 references the Error schema from the 404 response', () => {
    expect(setsPath.put.responses['404'].description).toBe('Not found')
    expect(jsonSchema(setsPath.put.responses['404']).$ref).toBe(ERROR_REF)
  })
})

describe('T52 macro targets contract', () => {
  const macroTargets = doc.components.schemas.MacroTargets

  it('T52-25 declares cutDeficit as a number', () => {
    expect(macroTargets.properties.cutDeficit.type).toBe('number')
  })

  it('T52-26 requires cutDeficit', () => {
    expect(macroTargets.required).toContain('cutDeficit')
  })

  it('T52-27 states the exposure in the schema description', () => {
    expect(macroTargets.description).toContain(
      "cutDeficit plus calorieMax equals maintenance in cut mode, which narrows the user's body weight.",
    )
  })
})

describe('T54 coop preset contract', () => {
  const schemas = doc.components.schemas
  const presetsPath = doc.paths['/api/coop-presets']
  const presetPath = doc.paths['/api/coop-presets/{id}']
  const jsonSchema = (entry: { content: Record<string, { schema: unknown }> }) =>
    entry.content['application/json'].schema as Record<string, any>

  it('T54-1 documents the list and create operations', () => {
    expect(presetsPath.get.operationId).toBe('listCoopPresets')
    expect(presetsPath.post.operationId).toBe('createCoopPreset')
    expect(presetsPath.get.security).toEqual([{ bearerAuth: [] }])
    expect(presetsPath.post.security).toEqual([{ bearerAuth: [] }])
  })

  it('T54-2 documents the delete operation with an id path parameter', () => {
    expect(presetPath.delete.operationId).toBe('deleteCoopPreset')
    expect(presetPath.delete.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ])
    expect(presetPath.delete.security).toEqual([{ bearerAuth: [] }])
  })

  it('T54-3 references the CoopWorkoutPreset schema from the 200 and 201 responses', () => {
    expect(jsonSchema(presetsPath.get.responses['200']).items.$ref).toBe(
      '#/components/schemas/CoopWorkoutPreset'
    )
    expect(jsonSchema(presetsPath.post.responses['201']).$ref).toBe(
      '#/components/schemas/CoopWorkoutPreset'
    )
  })

  it('T54-4 declares the two new schemas with their required arrays', () => {
    expect(schemas.CoopWorkoutPreset.required).toEqual([
      'id',
      'name',
      'userAId',
      'userBId',
      'createdByUserId',
      'createdAt',
      'updatedAt',
      'entries',
    ])
    expect(schemas.CoopPresetEntry.required).toEqual([
      'id',
      'presetId',
      'exerciseId',
      'order',
      'userId',
      'sets',
      'reps',
      'weight',
    ])
    expect(Object.keys(schemas.CoopPresetEntry.properties).sort()).toEqual([
      'exerciseId',
      'id',
      'order',
      'presetId',
      'reps',
      'sets',
      'userId',
      'weight',
    ])
  })

  it('T54-5 declares coopPresetId as a string on the sessions POST body', () => {
    const body = jsonSchema(doc.paths['/api/sessions'].post.requestBody)
    expect(body.properties.coopPresetId).toEqual({ type: 'string' })
  })

  it('T54-6 keeps the sessions POST body free of a required array', () => {
    const body = jsonSchema(doc.paths['/api/sessions'].post.requestBody)
    expect(body.required).toBeUndefined()
  })

  it('T54-7 holds 33 path keys', () => {
    expect(Object.keys(doc.paths)).toHaveLength(33)
  })
})

describe('document-wide invariants', () => {
  it('adds no 413, 415 or 429 response to any other path', () => {
    const offenders: string[] = []
    const limited = new Set(['/api/scan-label', '/api/analyse-description'])
    for (const [pathKey, pathItem] of Object.entries(doc.paths as Record<string, unknown>)) {
      if (limited.has(pathKey)) continue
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

  it('holds 33 path keys', () => {
    expect(Object.keys(doc.paths)).toHaveLength(33)
  })

  it('holds a headers key only on the 429 entry of the two rate-limited paths', () => {
    expect(findKeyTrails(doc, 'headers')).toEqual([
      ['paths', '/api/scan-label', 'post', 'responses', '429', 'headers'],
      ['paths', '/api/analyse-description', 'post', 'responses', '429', 'headers'],
    ])
  })
})
