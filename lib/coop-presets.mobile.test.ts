import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Source-text assertions: mobile/ has no test runner and the screens import react-native, whose
// Flow source the node test environment cannot parse. Precedent: lib/theme.mobile.test.ts.
const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8')

const sessionScreen = read('mobile/app/session/[id]/index.tsx')
const workoutsScreen = read('mobile/app/tabs/workouts.tsx')
const generatedApi = read('mobile/src/api/generated/api.ts')
const generatedStartBody = read('mobile/src/api/generated/schemas/startSessionBody.ts')

// The save prompt runs from its title to the Modal that closes it.
const presetPrompt = sessionScreen.match(/Save shared preset([\s\S]*?)<\/Modal>/)

describe('mobile session screen shared preset', () => {
  it('imports the create hook in the mobile session screen', () => {
    expect(sessionScreen).toContain('useCreateCoopPreset')
  })

  it('renders the save prompt in the mobile session screen', () => {
    expect(sessionScreen).toContain('Save shared preset')
    expect(sessionScreen).toContain('Skip')
    expect(sessionScreen).toContain('coopSessionId')
  })

  it('carries a name input in the mobile session screen', () => {
    expect(presetPrompt).not.toBeNull()
    expect(presetPrompt?.[1]).toContain('RNTextInput')
  })
})

describe('mobile workouts screen shared presets', () => {
  it('imports the list and delete hooks in the mobile workouts screen', () => {
    expect(workoutsScreen).toContain('useListCoopPresets')
    expect(workoutsScreen).toContain('useDeleteCoopPreset')
  })

  it('renders the shared presets section in the mobile workouts screen', () => {
    expect(workoutsScreen).toContain('Shared presets')
    expect(workoutsScreen).toContain('coopPresetId')
  })
})

describe('mobile coop preset transport', () => {
  it('calls no fetch in either mobile screen', () => {
    expect(sessionScreen).not.toMatch(/\bfetch\(/)
    expect(workoutsScreen).not.toMatch(/\bfetch\(/)
  })

  it('exports the three hooks from the generated client', () => {
    expect(generatedApi).toContain('useListCoopPresets')
    expect(generatedApi).toContain('useCreateCoopPreset')
    expect(generatedApi).toContain('useDeleteCoopPreset')
  })

  it('carries coopPresetId in the generated start body', () => {
    expect(generatedStartBody).toContain('coopPresetId')
  })
})
