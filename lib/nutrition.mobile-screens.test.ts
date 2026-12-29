import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Source-text assertions: mobile/ has no test runner and these screens import React Native, so
// the wiring is checked by reading the committed source. Precedent: prisma/schema.test.ts.
const todayScreen = readFileSync(new URL('../mobile/app/tabs/index.tsx', import.meta.url), 'utf8')

describe('Today screen target wiring', () => {
  it('passes the useGetSettings result straight into calcTargets', () => {
    expect(todayScreen).toContain('calcTargets(settings)')
  })

  it('renders the calorie target from targets.calorieMax', () => {
    expect(todayScreen).toContain('targets.calorieMax')
  })

  it('maps macro keys through TARGET_KEY', () => {
    expect(todayScreen).toContain('targets[TARGET_KEY[m.key]]')
    expect(todayScreen).toContain(
      "const TARGET_KEY = { protein: 'proteinTarget', carbs: 'carbTarget', fat: 'fatMin' } as const",
    )
  })

  it('keeps no reference to the old four-key target shape', () => {
    expect(todayScreen).not.toMatch(/\btargets\.cal\b/)
    expect(todayScreen).not.toMatch(/\btargets\.protein\b/)
    expect(todayScreen).not.toMatch(/\btargets\.carbs\b/)
    expect(todayScreen).not.toMatch(/\btargets\.fat\b/)
  })

  it('refetches settings alongside the daily log when the tab regains focus', () => {
    // A sex change made in Settings must reach the Today card without a tab remount.
    const focusEffect = todayScreen.match(
      /useFocusEffect\(\s*useCallback\(\(\) => \{([\s\S]*?)\}, \[([^\]]*)\]\),\s*\)/,
    )
    expect(focusEffect).not.toBeNull()
    expect(focusEffect?.[1]).toContain('refetch()')
    expect(focusEffect?.[1]).toContain('refetchSettings()')
    expect(focusEffect?.[2]).toContain('refetchSettings')
  })
})

const settingsScreen = readFileSync(new URL('../mobile/app/tabs/settings.tsx', import.meta.url), 'utf8')

describe('Settings screen sex control', () => {
  it('renders a sex control bound to local state', () => {
    expect(settingsScreen).toContain('const [sex, setSex] = useState')
    expect(settingsScreen).toContain('value={sex}')
    expect(settingsScreen).toContain('onValueChange={setSex}')
  })

  it('seeds the control from the stored row, defaulting to male', () => {
    expect(settingsScreen).toContain('setSex(isSex(settings?.sex) ? settings.sex : DEFAULT_SEX)')
  })

  it('sends sex in the PUT /api/settings body', () => {
    const body = settingsScreen.match(/data:\s*\{([\s\S]*?)\n\s*\},/)
    expect(body).not.toBeNull()
    // Comments are stripped so prose about the literals cannot satisfy or trip the checks.
    const bodyCode = (body?.[1] ?? '').replace(/\/\/[^\n]*/g, '')
    expect(bodyCode).toMatch(/\bsex\b/)
    // The body must carry the state identifier, never a hardcoded literal that would pin the
    // stored value to one sex.
    expect(bodyCode).not.toMatch(/\bsex\s*:\s*['"]/)
    expect(bodyCode).not.toMatch(/['"](male|female)['"]/)
  })

  it('only includes sex in the PUT body when the settings row loaded', () => {
    // A failed GET /api/settings leaves `settings` undefined and the form seeded with
    // DEFAULT_SEX, so an unconditional `sex` would overwrite a stored 'female' with 'male'.
    expect(settingsScreen).toContain('...(settings ? { sex } : {})')
  })

  it('disables Save when the settings row has not loaded', () => {
    expect(settingsScreen).toMatch(/disabled=\{saving \|\| !settings\}/)
  })

  it('does not compute a target on the settings screen', () => {
    expect(settingsScreen).not.toContain('calcTargets')
  })
})
