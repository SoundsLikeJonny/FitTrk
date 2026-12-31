import { describe, expect, it } from 'vitest'
import {
  BODY_PARTS,
  CATEGORIES,
  WEIGHT_TYPES,
  badgeLabel,
  emptyForm,
  exerciseToForm,
  isEditable,
  toPayload,
} from '../mobile/src/utils/exerciseForm'
import type { ExerciseForm, ExerciseLike } from '../mobile/src/utils/exerciseForm'

const exercise: ExerciseLike = {
  name: 'Bench Press',
  bodyPart: 'chest',
  category: 'compound',
  weightType: 'barbell',
  restSeconds: 120,
  defaultSets: 4,
  defaultReps: 8,
  owner: 'mine',
}

const form = (overrides: Partial<ExerciseForm> = {}): ExerciseForm => ({ ...emptyForm, ...overrides })

describe('the library vocabulary', () => {
  it('carries the six body parts the web editor offers', () => {
    expect(BODY_PARTS).toEqual(['chest', 'legs', 'back', 'shoulders', 'arms', 'core'])
  })

  it('carries the two categories the web editor offers', () => {
    expect(CATEGORIES).toEqual(['compound', 'isolation'])
  })

  it('carries the five weight types the web editor offers', () => {
    expect(WEIGHT_TYPES).toEqual(['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'])
  })

  it('starts the empty form on the web defaults', () => {
    expect(emptyForm).toEqual({
      name: '',
      bodyPart: 'chest',
      category: 'compound',
      weightType: 'barbell',
      restSeconds: '90',
      defaultSets: '3',
      defaultReps: '10',
    })
  })
})

describe('exerciseToForm', () => {
  it('copies the four text fields unchanged', () => {
    const result = exerciseToForm(exercise)
    expect(result.name).toBe('Bench Press')
    expect(result.bodyPart).toBe('chest')
    expect(result.category).toBe('compound')
    expect(result.weightType).toBe('barbell')
  })

  it('turns the three numbers into strings', () => {
    const result = exerciseToForm(exercise)
    expect(result.restSeconds).toBe('120')
    expect(result.defaultSets).toBe('4')
    expect(result.defaultReps).toBe('8')
  })

  it('produces a form the payload round-trips back to the same numbers', () => {
    expect(toPayload(exerciseToForm(exercise))).toEqual({
      name: 'Bench Press',
      bodyPart: 'chest',
      category: 'compound',
      weightType: 'barbell',
      restSeconds: 120,
      defaultSets: 4,
      defaultReps: 8,
    })
  })

  it('keeps a zero rest period as the string zero', () => {
    expect(exerciseToForm({ ...exercise, restSeconds: 0 }).restSeconds).toBe('0')
  })
})

describe('toPayload', () => {
  it('trims the name', () => {
    expect(toPayload(form({ name: '  Squat  ' })).name).toBe('Squat')
  })

  it('gives the web fallbacks for three empty numeric strings', () => {
    const payload = toPayload(form({ restSeconds: '', defaultSets: '', defaultReps: '' }))
    expect(payload.restSeconds).toBe(90)
    expect(payload.defaultSets).toBe(3)
    expect(payload.defaultReps).toBe(10)
  })

  it('gives the web fallback for a non-numeric string instead of NaN', () => {
    const payload = toPayload(form({ restSeconds: 'abc', defaultSets: 'abc', defaultReps: 'abc' }))
    expect(payload.restSeconds).toBe(90)
    expect(payload.defaultSets).toBe(3)
    expect(payload.defaultReps).toBe(10)
  })

  it('gives the web fallback for a zero, because the web body uses a falsy check', () => {
    const payload = toPayload(form({ restSeconds: '0', defaultSets: '0', defaultReps: '0' }))
    expect(payload.restSeconds).toBe(90)
    expect(payload.defaultSets).toBe(3)
    expect(payload.defaultReps).toBe(10)
  })

  it('parses a numeric string and drops a trailing unit', () => {
    const payload = toPayload(form({ restSeconds: '75', defaultSets: '5', defaultReps: '12' }))
    expect(payload.restSeconds).toBe(75)
    expect(payload.defaultSets).toBe(5)
    expect(payload.defaultReps).toBe(12)
  })

  it('keeps the three select values unchanged', () => {
    const payload = toPayload(form({ bodyPart: 'legs', category: 'isolation', weightType: 'cable' }))
    expect(payload.bodyPart).toBe('legs')
    expect(payload.category).toBe('isolation')
    expect(payload.weightType).toBe('cable')
  })

  it('carries no owner and no id, so the route sets them', () => {
    expect(Object.keys(toPayload(emptyForm)).sort()).toEqual([
      'bodyPart',
      'category',
      'defaultReps',
      'defaultSets',
      'name',
      'restSeconds',
      'weightType',
    ])
  })
})

describe('badgeLabel', () => {
  it('labels a custom row Custom', () => {
    expect(badgeLabel('mine')).toBe('Custom')
  })

  it('labels a partner row Partner', () => {
    expect(badgeLabel('partner')).toBe('Partner')
  })

  it('labels a starter row DB', () => {
    expect(badgeLabel('starter')).toBe('DB')
  })

  it('labels a row with no owner DB', () => {
    expect(badgeLabel(undefined)).toBe('DB')
  })
})

describe('isEditable', () => {
  const writable = { status: 'accepted', canWritePartnerLibrary: true }
  const readOnly = { status: 'accepted', canWritePartnerLibrary: false }

  it('allows a starter row', () => {
    expect(isEditable('starter', null)).toBe(true)
  })

  it('allows a row the caller owns', () => {
    expect(isEditable('mine', null)).toBe(true)
  })

  it('allows a partner row when the partnership is accepted and writable', () => {
    expect(isEditable('partner', writable)).toBe(true)
  })

  it('denies a partner row when the partnership is read-only', () => {
    expect(isEditable('partner', readOnly)).toBe(false)
  })

  it('denies a partner row when there is no partnership', () => {
    expect(isEditable('partner', null)).toBe(false)
  })

  it('denies a row with no owner, because the allowlist names every writable owner', () => {
    expect(isEditable(undefined, writable)).toBe(false)
  })

  it('denies a partner row when the partnership is still pending', () => {
    expect(isEditable('partner', { status: 'pending', canWritePartnerLibrary: true })).toBe(false)
  })

  it('returns a boolean for every owner and partnership pair', () => {
    const owners: ExerciseLike['owner'][] = ['starter', 'mine', 'partner', undefined]
    const partnerships = [null, writable, readOnly]
    const notBoolean: string[] = []
    for (const owner of owners) {
      for (const partnership of partnerships) {
        if (typeof isEditable(owner, partnership) !== 'boolean') {
          notBoolean.push(`${String(owner)}/${String(partnership?.status)}`)
        }
      }
    }
    expect(notBoolean).toEqual([])
  })
})
