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

/**
 * Field lines of a model block grouped the way `prisma format` groups them for column alignment:
 * a blank line closes the current group. Comments and block attributes take no part.
 */
function alignmentGroups(name: string): string[][] {
  const groups: string[][] = [[]]
  for (const raw of modelBlock(name).split('\n')) {
    const line = raw.replace(/\s+$/, '')
    const trimmed = line.trim()
    if (trimmed.length === 0) {
      if (groups[groups.length - 1].length > 0) groups.push([])
      continue
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('@@')) continue
    groups[groups.length - 1].push(line)
  }
  return groups.filter((group) => group.length > 0)
}

/** Start column of the name token, of the type token and of the attribute token on a field line. */
function columns(line: string): {
  nameCol: number
  nameLen: number
  attrCol: number
  typeLen: number
} {
  const match = /^(\s*)(\S+)(\s+)(\S+)(\s*)(\S*)/.exec(line)
  if (!match) throw new Error(`not a field line: ${JSON.stringify(line)}`)
  const [, indent, fieldName, gap, fieldType, typeGap] = match
  const nameCol = indent.length + fieldName.length + gap.length
  return {
    nameCol,
    nameLen: fieldName.length,
    attrCol: nameCol + fieldType.length + typeGap.length,
    typeLen: fieldType.length,
  }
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

  it('adds nothing beyond the back-relations', () => {
    expect(fieldNames('User')).toEqual([
      ...USER_BASELINE_FIELDS.map((line) => line.split(' ')[0]),
      'scanRateLimits',
      'partnershipsAsA',
      'partnershipsAsB',
      'coopPresetsAsA',
      'coopPresetsAsB',
      'createdCoopPresets',
      'coopPresetEntries',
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
      'coopPresetEntries',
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

// The WorkoutSession block as committed before T7, in order. T7 appends three fields and one
// block attribute and must not move any of these.
const WORKOUT_SESSION_BASELINE_FIELDS = [
  'id', 'userId', 'user', 'templateId', 'template', 'name', 'startedAt', 'finishedAt',
  'durationSec', 'notes', 'setLogs',
]

describe('model WorkoutSession', () => {
  it('appends the twin link after setLogs without moving an existing field', () => {
    // The rest columns join the scalar group after notes, so setLogs follows them.
    expect(fieldNames('WorkoutSession')).toEqual([
      ...WORKOUT_SESSION_BASELINE_FIELDS.slice(0, -1),
      'restStartedAt',
      'restDurationSec',
      'setLogs',
      'coopSessionId',
      'coopSession',
      'twinSessions',
      'coopPresetId',
      'coopPreset',
    ])
  })

  // T43 carries the shared rest timer on the session row: one write per timer start, no per-second
  // write. Both columns are nullable and additive, so `prisma db push` accepts them without
  // --accept-data-loss.
  it('stores the rest start as a nullable DateTime with no default', () => {
    expect(fieldLine('WorkoutSession', 'restStartedAt')).toBe('restStartedAt DateTime?')
  })

  it('stores the rest duration as a nullable Int with no default', () => {
    expect(fieldLine('WorkoutSession', 'restDurationSec')).toBe('restDurationSec Int?')
  })

  it('keeps the two existing indexes first and appends the twin index', () => {
    expect(attributeLines('WorkoutSession')).toEqual([
      '@@index([userId])',
      '@@index([templateId])',
      '@@index([coopSessionId])',
      '@@index([coopPresetId])',
    ])
  })

  // T54 links a session to the shared preset it started from. Nullable and additive, so
  // `prisma db push` accepts the column without --accept-data-loss.
  it('stores the preset link as a nullable String', () => {
    expect(fieldLine('WorkoutSession', 'coopPresetId')).toBe('coopPresetId String?')
  })

  it('links the preset with SetNull, never Cascade', () => {
    const line = fieldLine('WorkoutSession', 'coopPreset')
    expect(line).toContain('onDelete: SetNull')
    expect(line).not.toContain('onDelete: Cascade')
  })

  it('stores the twin link as a nullable String', () => {
    expect(fieldLine('WorkoutSession', 'coopSessionId')).toBe('coopSessionId String?')
  })

  // Cascade here would cycle: deleting a User cascades both twins at once, and the twin link would
  // cascade back into the row being deleted.
  it('links the twin with SetNull, never Cascade', () => {
    const line = fieldLine('WorkoutSession', 'coopSession')
    expect(line).toContain('@relation("SessionTwin"')
    expect(line).toContain('onDelete: SetNull')
    expect(line).not.toContain('onDelete: Cascade')
  })

  it('does not declare a unique constraint on the twin link', () => {
    expect(attributeLines('WorkoutSession').some((line) => line.startsWith('@@unique'))).toBe(false)
  })
})

// The SetLog block as committed before T7, in order. T7 appends three fields and one block
// attribute and must not move any of these.
const SET_LOG_BASELINE_FIELDS = [
  'id', 'sessionId', 'session', 'exerciseId', 'exercise', 'order', 'setNumber', 'weight',
  'reps', 'completed', 'rpe',
]

describe('model SetLog', () => {
  it('appends the twin link after rpe without moving an existing field', () => {
    expect(fieldNames('SetLog')).toEqual([
      ...SET_LOG_BASELINE_FIELDS,
      'createdByUserId',
      'coopSetId',
      'coopSet',
      'twinSets',
    ])
  })

  // T43 attribution: the user who performed the set. Nullable with no default and no relation, so
  // a legacy row stays null and the read path resolves it to the session owner.
  it('stores the set author as a nullable String with no default', () => {
    expect(fieldLine('SetLog', 'createdByUserId')).toBe('createdByUserId String?')
  })

  it('keeps the two existing indexes first and appends the twin index', () => {
    expect(attributeLines('SetLog')).toEqual([
      '@@index([sessionId])',
      '@@index([exerciseId])',
      '@@index([coopSetId])',
    ])
  })

  it('stores the twin link as a nullable String', () => {
    expect(fieldLine('SetLog', 'coopSetId')).toBe('coopSetId String?')
  })

  // SetLog.session is Cascade, so a Cascade twin link would cascade a session delete into the
  // partner's set rows and back again — a cycle Postgres rejects.
  it('links the twin with SetNull, never Cascade', () => {
    const line = fieldLine('SetLog', 'coopSet')
    expect(line).toContain('@relation("SetTwin"')
    expect(line).toContain('onDelete: SetNull')
    expect(line).not.toContain('onDelete: Cascade')
  })

  it('does not declare a unique constraint on the twin link', () => {
    expect(attributeLines('SetLog').some((line) => line.startsWith('@@unique'))).toBe(false)
  })

  // `prisma format` pads each blank-line-separated group to its longest name plus one space, and
  // its type column to the longest type plus one space. The twin block sat one space wide of that,
  // so `prisma format` rewrote it; this pins the block against that rewrite.
  it('keeps every alignment group padded the way prisma format pads it', () => {
    for (const group of alignmentGroups('SetLog')) {
      const cells = group.map(columns)
      const nameCol = 2 + Math.max(...cells.map((cell) => cell.nameLen)) + 1
      expect(cells.map((cell) => cell.nameCol)).toEqual(cells.map(() => nameCol))

      // Only lines carrying an attribute pad the attribute column; a trailing type is not padded.
      const attributed = group
        .filter((line) => line.trim().split(/\s+/).length > 2)
        .map(columns)
      if (attributed.length > 0) {
        const attrCol = nameCol + Math.max(...attributed.map((cell) => cell.typeLen)) + 1
        expect(attributed.map((cell) => cell.attrCol)).toEqual(attributed.map(() => attrCol))
      }
    }
  })
})

describe('model CoopWorkoutPreset', () => {
  it('declares exactly the twelve expected fields', () => {
    expect(fieldNames('CoopWorkoutPreset')).toEqual([
      'id',
      'name',
      'userAId',
      'userBId',
      'createdByUserId',
      'createdAt',
      'updatedAt',
      'userA',
      'userB',
      'createdBy',
      'entries',
      'sessions',
    ])
  })

  it('uses a cuid primary key and timestamps creation and updates', () => {
    expect(fieldLine('CoopWorkoutPreset', 'id')).toBe('id String @id @default(cuid())')
    expect(fieldLine('CoopWorkoutPreset', 'createdAt')).toBe('createdAt DateTime @default(now())')
    expect(fieldLine('CoopWorkoutPreset', 'updatedAt')).toBe('updatedAt DateTime @updatedAt')
  })

  it('cascades all three user relations', () => {
    for (const [field, relation] of [
      ['userA', 'CoopPresetUserA'],
      ['userB', 'CoopPresetUserB'],
      ['createdBy', 'CoopPresetCreatedBy'],
    ]) {
      const line = fieldLine('CoopWorkoutPreset', field)
      expect(line).toContain(`@relation("${relation}"`)
      expect(line).toContain('onDelete: Cascade')
    }
  })

  it('indexes each side of the pair', () => {
    expect(attributeLines('CoopWorkoutPreset')).toEqual([
      '@@index([userAId])',
      '@@index([userBId])',
    ])
  })
})

describe('model CoopPresetEntry', () => {
  it('declares exactly the eleven expected fields', () => {
    expect(fieldNames('CoopPresetEntry')).toEqual([
      'id',
      'presetId',
      'exerciseId',
      'order',
      'userId',
      'sets',
      'reps',
      'weight',
      'preset',
      'exercise',
      'user',
    ])
  })

  it('stores the per-side numbers as Int and Float', () => {
    expect(fieldLine('CoopPresetEntry', 'sets')).toBe('sets Int')
    expect(fieldLine('CoopPresetEntry', 'reps')).toBe('reps Int')
    expect(fieldLine('CoopPresetEntry', 'weight')).toBe('weight Float')
    expect(fieldLine('CoopPresetEntry', 'order')).toBe('order Int')
  })

  it('cascades the preset and the user, and leaves the exercise restricted', () => {
    expect(fieldLine('CoopPresetEntry', 'preset')).toContain('onDelete: Cascade')
    expect(fieldLine('CoopPresetEntry', 'user')).toContain('onDelete: Cascade')
    // A preset entry makes an exercise undeletable: the delete reaches Prisma and throws P2003,
    // which app/api/exercises/[id]/route.ts answers with a 409.
    expect(fieldLine('CoopPresetEntry', 'exercise')).not.toContain('onDelete')
  })

  it('makes one entry per exercise per side unique and indexes both lookups', () => {
    expect(attributeLines('CoopPresetEntry')).toEqual([
      '@@unique([presetId, exerciseId, userId])',
      '@@index([presetId])',
      '@@index([exerciseId])',
    ])
  })
})

describe('additive-only schema', () => {
  it.each(Object.keys(OTHER_MODEL_BASELINE))('keeps model %s unchanged', (name) => {
    const baseline = OTHER_MODEL_BASELINE[name]
    expect(fieldNames(name)).toEqual(baseline.fields)
    expect(attributeLines(name)).toEqual(baseline.attributes)
  })
})
