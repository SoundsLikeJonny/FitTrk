import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Schema-as-text: no database, no generated client. Reads the committed schema file and asserts
// on the model blocks, so the additive-only guarantee is checked without a live Postgres.
const schema = readFileSync(new URL('./schema.prisma', import.meta.url), 'utf8')

function modelBlock(name: string): string {
  const match = schema.match(new RegExp(`model ${name} \\{([\\s\\S]*?)\\n\\}`))
  if (!match) throw new Error(`model ${name} not found in prisma/schema.prisma`)
  return match[1]
}

/** Trimmed, non-empty field lines of a model block, excluding comments and block attributes. */
function fieldLines(name: string): string[] {
  return modelBlock(name)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('//') && !line.startsWith('@@'))
}

function fieldNames(name: string): string[] {
  return fieldLines(name).map((line) => line.split(/\s+/)[0])
}

function fieldLine(name: string, field: string): string {
  const line = fieldLines(name).find((candidate) => candidate.split(/\s+/)[0] === field)
  if (!line) throw new Error(`field ${field} not found on model ${name}`)
  // Collapse column alignment so the assertion is about content, not padding.
  return line.replace(/\s+/g, ' ')
}

function attributeLines(name: string): string[] {
  return modelBlock(name)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('@@'))
}

describe('model Partnership', () => {
  it('declares exactly the eleven expected fields', () => {
    expect(fieldNames('Partnership')).toEqual([
      'id',
      'userAId',
      'userBId',
      'status',
      'canWriteAtoB',
      'canWriteBtoA',
      'createdAt',
      'updatedAt',
      'invitedById',
      'userA',
      'userB',
    ])
  })

  it('records the inviter in a nullable scalar with no relation', () => {
    expect(fieldLine('Partnership', 'invitedById')).toBe('invitedById String?')
  })

  it('uses a cuid primary key', () => {
    expect(fieldLine('Partnership', 'id')).toBe('id String @id @default(cuid())')
  })

  it('requires both user ids and cascades their relations', () => {
    expect(fieldLine('Partnership', 'userAId')).toBe('userAId String')
    expect(fieldLine('Partnership', 'userBId')).toBe('userBId String')
    expect(fieldLine('Partnership', 'userA')).toContain('@relation("PartnershipUserA"')
    expect(fieldLine('Partnership', 'userA')).toContain('onDelete: Cascade')
    expect(fieldLine('Partnership', 'userB')).toContain('@relation("PartnershipUserB"')
    expect(fieldLine('Partnership', 'userB')).toContain('onDelete: Cascade')
  })

  it('defaults both write flags to true', () => {
    expect(fieldLine('Partnership', 'canWriteAtoB')).toBe('canWriteAtoB Boolean @default(true)')
    expect(fieldLine('Partnership', 'canWriteBtoA')).toBe('canWriteBtoA Boolean @default(true)')
  })

  it('defaults the status to pending', () => {
    expect(fieldLine('Partnership', 'status')).toBe('status String @default("pending")')
  })

  it('timestamps creation and updates', () => {
    expect(fieldLine('Partnership', 'createdAt')).toBe('createdAt DateTime @default(now())')
    expect(fieldLine('Partnership', 'updatedAt')).toBe('updatedAt DateTime @updatedAt')
  })

  it('makes the ordered pair unique', () => {
    expect(attributeLines('Partnership')).toContain('@@unique([userAId, userBId])')
  })

  it('indexes each side of the pair', () => {
    expect(attributeLines('Partnership')).toContain('@@index([userAId])')
    expect(attributeLines('Partnership')).toContain('@@index([userBId])')
  })
})

// The User block as committed before T1, whitespace-collapsed. T1 appends two back-relations and
// must not touch any other line.
const USER_BASELINE_FIELDS = [
  'id String @id @default(cuid())',
  'name String?',
  'email String? @unique',
  'emailVerified DateTime?',
  'image String?',
  'password String?',
  'accounts Account[]',
  'sessions Session[]',
  'exercises Exercise[]',
  'workoutTemplates WorkoutTemplate[]',
  'workoutSessions WorkoutSession[]',
  'foods Food[]',
  'dailyLogs DailyLog[]',
  'weightLogs WeightLog[]',
  'settings UserSettings?',
]

describe('model User', () => {
  it('keeps every existing field line unchanged', () => {
    const actual = fieldLines('User').map((line) => line.replace(/\s+/g, ' '))
    expect(actual.slice(0, USER_BASELINE_FIELDS.length)).toEqual(USER_BASELINE_FIELDS)
  })

  it('gains the two partnership back-relations', () => {
    expect(fieldLine('User', 'partnershipsAsA')).toBe(
      'partnershipsAsA Partnership[] @relation("PartnershipUserA")'
    )
    expect(fieldLine('User', 'partnershipsAsB')).toBe(
      'partnershipsAsB Partnership[] @relation("PartnershipUserB")'
    )
  })

  it('adds nothing beyond the two back-relations', () => {
    expect(fieldNames('User')).toEqual([
      ...USER_BASELINE_FIELDS.map((line) => line.split(' ')[0]),
      'partnershipsAsA',
      'partnershipsAsB',
    ])
  })
})

// Field names and block attributes of every other model as committed before T1. The change is
// additive, so none of these may move.
const OTHER_MODEL_BASELINE: Record<string, { fields: string[]; attributes: string[] }> = {
  Account: {
    fields: [
      'id', 'userId', 'type', 'provider', 'providerAccountId', 'refresh_token',
      'access_token', 'expires_at', 'token_type', 'scope', 'id_token', 'session_state', 'user',
    ],
    attributes: ['@@unique([provider, providerAccountId])', '@@index([userId])'],
  },
  Session: {
    fields: ['id', 'sessionToken', 'userId', 'expires', 'user'],
    attributes: ['@@index([userId])'],
  },
  VerificationToken: {
    fields: ['identifier', 'token', 'expires'],
    attributes: ['@@unique([identifier, token])'],
  },
  Exercise: {
    fields: [
      'id', 'name', 'bodyPart', 'category', 'weightType', 'isCustom', 'userId', 'user',
      'restSeconds', 'defaultSets', 'defaultReps', 'templateExercises', 'setLogs',
    ],
    attributes: ['@@index([userId])', '@@index([bodyPart])'],
  },
  WorkoutTemplate: {
    fields: ['id', 'name', 'userId', 'user', 'createdAt', 'updatedAt', 'exercises', 'sessions'],
    attributes: ['@@index([userId])'],
  },
  TemplateExercise: {
    fields: [
      'id', 'templateId', 'template', 'exerciseId', 'exercise', 'order', 'sets', 'reps', 'weight',
    ],
    attributes: ['@@index([templateId])', '@@index([exerciseId])'],
  },
  WorkoutSession: {
    fields: [
      'id', 'userId', 'user', 'templateId', 'template', 'name', 'startedAt', 'finishedAt',
      'durationSec', 'notes', 'setLogs',
    ],
    attributes: ['@@index([userId])', '@@index([templateId])'],
  },
  SetLog: {
    fields: [
      'id', 'sessionId', 'session', 'exerciseId', 'exercise', 'order', 'setNumber', 'weight',
      'reps', 'completed', 'rpe',
    ],
    attributes: ['@@index([sessionId])', '@@index([exerciseId])'],
  },
  Food: {
    fields: [
      'id', 'name', 'amountG', 'cal', 'fatG', 'carbG', 'proteinG', 'typicalG', 'isCustom',
      'userId', 'user', 'presets', 'entries',
    ],
    attributes: ['@@index([userId])', '@@index([name])'],
  },
  DailyLog: {
    fields: ['id', 'userId', 'user', 'date', 'entries'],
    attributes: ['@@unique([userId, date])', '@@index([userId])'],
  },
  WeightLog: {
    fields: ['id', 'userId', 'user', 'date', 'weightLb'],
    attributes: ['@@unique([userId, date])', '@@index([userId])'],
  },
  UserSettings: {
    fields: [
      'id', 'userId', 'user', 'weightLb', 'mode', 'cutDeficit', 'bulkSurplus', 'calMultiplier',
      'proteinMultiplier', 'proteinMinMultiplier', 'fatMinMultiplier', 'weightUnit',
      'restTimerDefault', 'sex',
    ],
    attributes: [],
  },
}

// The UserSettings block as committed before T10, in order. T10 appends one field and must not
// move any of these.
const USER_SETTINGS_BASELINE_FIELDS = [
  'id', 'userId', 'user', 'weightLb', 'mode', 'cutDeficit', 'bulkSurplus', 'calMultiplier',
  'proteinMultiplier', 'proteinMinMultiplier', 'fatMinMultiplier', 'weightUnit',
  'restTimerDefault',
]

describe('model UserSettings', () => {
  it('appends sex after restTimerDefault without moving an existing field', () => {
    expect(fieldNames('UserSettings')).toEqual([...USER_SETTINGS_BASELINE_FIELDS, 'sex'])
  })

  it('stores sex as a String with a male default, not an enum', () => {
    expect(fieldLine('UserSettings', 'sex')).toBe('sex String @default("male")')
  })
})

// The FoodEntry block as committed before T5, in order. T5 appends one field and two block
// attributes and must not move any of these.
const FOOD_ENTRY_BASELINE_FIELDS = [
  'id', 'dailyLogId', 'dailyLog', 'foodId', 'food', 'multiplier', 'amountG', 'order',
]

describe('model FoodEntry', () => {
  it('appends coopGroupId after order without moving an existing field', () => {
    expect(fieldNames('FoodEntry')).toEqual([...FOOD_ENTRY_BASELINE_FIELDS, 'coopGroupId'])
  })

  it('keeps the two existing indexes first and appends the co-op group indexes', () => {
    expect(attributeLines('FoodEntry')).toEqual([
      '@@index([dailyLogId])',
      '@@index([foodId])',
      '@@index([dailyLogId, coopGroupId])',
      '@@index([coopGroupId])',
    ])
  })

  // A unique constraint here would make `prisma db push` refuse the deploy: it treats adding one to
  // a table that already has rows as data loss, and vercel.json must not carry --accept-data-loss.
  it('does not declare a unique constraint on the co-op group', () => {
    expect(attributeLines('FoodEntry').some((line) => line.startsWith('@@unique'))).toBe(false)
  })

  it('stores the co-op group as a nullable String', () => {
    expect(fieldLine('FoodEntry', 'coopGroupId')).toBe('coopGroupId String?')
  })
})

describe('additive-only schema', () => {
  it.each(Object.keys(OTHER_MODEL_BASELINE))('keeps model %s unchanged', (name) => {
    const baseline = OTHER_MODEL_BASELINE[name]
    expect(fieldNames(name)).toEqual(baseline.fields)
    expect(attributeLines(name)).toEqual(baseline.attributes)
  })
})
