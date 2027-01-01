import { describe, expect, it } from 'vitest'

import {
  DESCRIPTION_MAX_CHARS,
  DESCRIPTION_MIN_CHARS,
  DESCRIBE_FOOD_PROMPT,
  FOOD_NAME_MAX_CHARS,
  MACRO_MAX,
  SERVING_SIZE_MAX_G,
  SERVING_SIZE_MIN_G,
  TYPICAL_MIN_G,
  parseFoodApproximation,
} from './food-approximation'

describe('food approximation bounds', () => {
  it('exports the prompt, the parser and the four bounds', () => {
    expect(typeof DESCRIBE_FOOD_PROMPT).toBe('string')
    expect(DESCRIBE_FOOD_PROMPT.length).toBeGreaterThan(0)
    expect(typeof parseFoodApproximation).toBe('function')
    expect(FOOD_NAME_MAX_CHARS).toBe(120)
    expect(MACRO_MAX).toBe(1000)
    expect(SERVING_SIZE_MIN_G).toBe(1)
    expect(TYPICAL_MIN_G).toBe(1)
    expect(SERVING_SIZE_MAX_G).toBe(10000)
  })
})

describe('parseFoodApproximation name bound', () => {
  it('cuts a 400-character name to 120 characters and returns a string', () => {
    const result = parseFoodApproximation(JSON.stringify({ name: 'a'.repeat(400) }))

    expect(result.name).toHaveLength(FOOD_NAME_MAX_CHARS)
    expect(result.name).toBe('a'.repeat(120))
    expect(typeof result.name).toBe('string')
  })
})

describe('parseFoodApproximation macro bounds', () => {
  it('clamps a negative macro to 0 and caps a macro of 5000 at 1000', () => {
    const low = parseFoodApproximation(JSON.stringify({ cal: -50, fatG: -1, carbG: -2, proteinG: -3 }))
    const high = parseFoodApproximation(
      JSON.stringify({ cal: 5000, fatG: 5000, carbG: 5000, proteinG: 5000 }),
    )

    expect([low.cal, low.fatG, low.carbG, low.proteinG]).toEqual([0, 0, 0, 0])
    expect([high.cal, high.fatG, high.carbG, high.proteinG]).toEqual([
      MACRO_MAX,
      MACRO_MAX,
      MACRO_MAX,
      MACRO_MAX,
    ])
  })

  it('returns a finite number of 0 or more for every macro', () => {
    const result = parseFoodApproximation(
      JSON.stringify({ cal: 12.5, fatG: 0, carbG: 3, proteinG: 1.25 }),
    )
    const macros = [result.cal, result.fatG, result.carbG, result.proteinG]

    expect(macros.filter((value) => !Number.isFinite(value))).toEqual([])
    expect(macros.filter((value) => value < 0)).toEqual([])
    expect(macros.filter((value) => value > MACRO_MAX)).toEqual([])
  })
})

describe('parseFoodApproximation serving bounds', () => {
  it('forces a servingSizeG of 0 and a typicalG of 0 to 1 and caps neither', () => {
    const zero = parseFoodApproximation(JSON.stringify({ servingSizeG: 0, typicalG: 0 }))
    const large = parseFoodApproximation(JSON.stringify({ servingSizeG: 5000, typicalG: 5000 }))

    expect(zero.servingSizeG).toBe(SERVING_SIZE_MIN_G)
    expect(zero.typicalG).toBe(TYPICAL_MIN_G)
    expect(large.servingSizeG).toBe(5000)
    expect(large.typicalG).toBe(5000)
  })

  it('caps a servingSizeG and a typicalG of 1e308 at 10000', () => {
    // A prompt-injected reply can carry any finite number. The value reaches POST /api/foods as
    // amountG, and calcEntryNutrition divides by it, so an unbounded value flattens the macros.
    const result = parseFoodApproximation(
      JSON.stringify({ servingSizeG: 1e308, typicalG: 1e308 }),
    )

    expect(result.servingSizeG).toBe(10000)
    expect(result.typicalG).toBe(10000)
  })
})

describe('parseFoodApproximation defaults', () => {
  const DEFAULTS = {
    name: '',
    servingSizeG: 1,
    cal: 0,
    fatG: 0,
    carbG: 0,
    proteinG: 0,
    typicalG: 1,
  }

  it('returns the seven defaults for a reply of not json', () => {
    expect(parseFoodApproximation('not json')).toEqual(DEFAULTS)
  })

  it('returns the seven defaults for a JSON array', () => {
    expect(parseFoodApproximation('[1,2,3]')).toEqual(DEFAULTS)
  })

  it('returns the seven defaults for an empty object', () => {
    expect(parseFoodApproximation('{}')).toEqual(DEFAULTS)
  })

  it('returns the seven defaults for a non-string, non-object reply', () => {
    expect(parseFoodApproximation(null)).toEqual(DEFAULTS)
    expect(parseFoodApproximation(undefined)).toEqual(DEFAULTS)
  })
})
