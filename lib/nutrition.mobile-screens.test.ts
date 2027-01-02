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

describe('Today screen partner macro bars', () => {
  it('renders both cards through the one summary renderer', () => {
    // Two call sites: the mine card and the partner card. A second copy of the row markup would
    // let the two cards drift apart.
    expect(todayScreen.match(/<MacroSummary/g) ?? []).toHaveLength(2)
    expect(todayScreen).toContain('function MacroSummary(')
  })

  it('feeds the partner summary the partner totals and the partner own targets', () => {
    expect(todayScreen).toContain('totals={partnerTotals}')
    expect(todayScreen).toContain('targets={partnerTargets}')
    expect(todayScreen).toContain('totals={totals}')
    expect(todayScreen).toContain('targets={targets}')
  })

  it('reads the partner targets from the partner day payload', () => {
    expect(todayScreen).toContain('partnerDay?.targets ?? null')
  })

  it('keeps the plain number row for a partner with no targets', () => {
    const partnerCard =
      todayScreen.match(/testID="partner-totals"[\s\S]*?<\/View>\n\s*\) : \(/)?.[0] ?? ''
    expect(partnerCard).toContain('partnerTargets ? (')
    expect(partnerCard).toContain('<MacroSummary')
    expect(partnerCard).toContain('styles.macroItem')
  })

  it('keeps the partner card testID and the partner name heading', () => {
    expect(todayScreen).toContain('testID="partner-totals"')
    expect(todayScreen).toContain("partnerDay?.partnerName ?? 'Partner'")
  })
})

// The one summary renderer runs from its declaration to the screen component that follows it.
const macroSummaryRegion = (() => {
  const start = todayScreen.indexOf('function MacroSummary(')
  const end = todayScreen.indexOf('export default function TodayScreen')
  return start >= 0 && end > start ? todayScreen.slice(start, end) : ''
})()

describe('Today screen macro bar tones', () => {
  it('imports barTone from the shared macros module', () => {
    expect(todayScreen).toMatch(
      /import \{[^}]*\bbarTone\b[^}]*\} from '@\/src\/utils\/macros'/,
    )
  })

  it('calls barTone for the calorie bar and for each macro row', () => {
    expect(macroSummaryRegion).toMatch(
      /barTone\(\s*'cal',\s*totals\.cal,\s*targets\.calorieMax,\s*\{\s*cutDeficit:\s*targets\.cutDeficit,?\s*\}\s*\)/,
    )
    expect(macroSummaryRegion).toMatch(
      /barTone\(\s*m\.key,\s*value,\s*target,\s*\{\s*proteinMin:\s*min > 0 \? min : undefined\s*\}\s*\)/,
    )
  })

  it('maps each tone to a theme color and keeps the macro color on a null tone', () => {
    expect(todayScreen).toMatch(/const TONE_COLOR: Record<BarTone, string> = \{/)
    expect(todayScreen).toContain('success: Colors.success,')
    expect(todayScreen).toContain('warning: Colors.warning,')
    expect(todayScreen).toContain('destructive: Colors.destructive,')
    expect(macroSummaryRegion).toContain('calTone ? TONE_COLOR[calTone] : Colors.primary')
    expect(macroSummaryRegion).toContain('tone ? TONE_COLOR[tone] : m.color')
  })

  it('renders the calorie ideal marker at the clamped ideal position', () => {
    expect(macroSummaryRegion).toContain(
      'clampPct(targets.calorieMax - targets.cutDeficit, targets.calorieMax)',
    )
    const idealMarker =
      macroSummaryRegion.match(/<View\s+testID="cal-ideal-marker"[\s\S]*?\/>/)?.[0] ?? ''
    expect(idealMarker).toContain('accessible={false}')
    expect(idealMarker).toContain('pointerEvents="none"')
  })

  it('guards the calorie ideal marker on a positive calorieMax', () => {
    expect(macroSummaryRegion).toMatch(
      /\{targets\.calorieMax > 0 && \([\s\S]*?testID="cal-ideal-marker"/,
    )
  })

  it('holds no hex color literal in the MacroSummary region', () => {
    expect(macroSummaryRegion).not.toBe('')
    expect(macroSummaryRegion).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })

  it('feeds the partner card the partner own targets', () => {
    const partnerCard =
      todayScreen.match(/testID="partner-totals"[\s\S]*?<\/View>\n\s*\) : \(/)?.[0] ?? ''
    expect(partnerCard).toContain('<MacroSummary totals={partnerTotals} targets={partnerTargets} />')
    expect(partnerCard).not.toContain('targets={targets}')
    expect(todayScreen).toContain('const partnerTargets = partnerDay?.targets ?? null')
  })

  it('colors the macro value text from the bar tone', () => {
    // The fill at the macro bar already holds `tone ? TONE_COLOR[tone] : m.color`, so the value
    // text is pinned by its own style entry, from the opening brace to the closing brace.
    expect(macroSummaryRegion).toMatch(
      /styles\.macroValue,\s*\{\s*color:\s*tone\s*\?\s*TONE_COLOR\[tone\]\s*:\s*\(state === 'below-min'\s*\?\s*Colors\.dark\.mutedForeground\s*:\s*m\.color\)\s*,?\s*\}/,
    )
    const valueColor =
      macroSummaryRegion.match(/styles\.macroValue,\s*\{\s*color:\s*([^}]*)\}/)?.[1] ?? ''
    expect(valueColor).toContain('Colors.dark.mutedForeground')
  })

  it('colors the calorie number from the calorie tone', () => {
    expect(macroSummaryRegion).toMatch(
      /styles\.calNumber,\s*\{\s*color:\s*calTone\s*\?\s*TONE_COLOR\[calTone\]\s*:\s*Colors\.primary\s*,?\s*\}/,
    )
  })

  it('keeps no static color on the calNumber style', () => {
    // A static color on the style would win over nothing and hide the tone, so the tone
    // expression must be the only source of the calorie number color.
    expect(todayScreen).not.toMatch(/calNumber:\s*\{[^}]*color:/)
  })
})

const todayView = readFileSync(
  new URL('../app/(app)/today/_components/today-view.tsx', import.meta.url),
  'utf8',
)
const macroTypes = readFileSync(new URL('../mobile/src/types/index.ts', import.meta.url), 'utf8')

// The web partner card draws its four rows in this order. The labels carry a unit suffix that the
// mobile MACROS labels do not, so both sides are reduced to the bare macro name before comparing.
function webPartnerRowOrder(): string[] {
  const card = todayView.match(/data-partner-totals[\s\S]*?\) : targets && \(/)?.[0] ?? ''
  return [...card.matchAll(/label="([^"]+)"/g)].map((m) => (m[1] ?? '').replace(/ \(g\)( min)?$/, ''))
}

// The mobile renderer maps this explicit order array, so the array is the mobile row order.
function mobilePartnerRowOrder(): string[] {
  const order = todayScreen.match(/const MACRO_ROW_ORDER = \[([^\]]*)\] as const/)?.[1] ?? ''
  const labels: Record<string, string> = { protein: 'Protein', fat: 'Fat', carbs: 'Carbs' }
  return [...order.matchAll(/'([a-z]+)'/g)].map((m) => labels[m[1] ?? ''] ?? '')
}

describe('Today screen partner macro row order', () => {
  it('draws the four rows in the web order: Calories, Protein, Fat, Carbs', () => {
    expect(webPartnerRowOrder()).toEqual(['Calories', 'Protein', 'Fat', 'Carbs'])
    expect(mobilePartnerRowOrder()).toEqual(['Protein', 'Fat', 'Carbs'])
  })

  it('maps the explicit order array instead of the MACROS list', () => {
    expect(todayScreen).toContain('MACRO_ROW_ORDER.map(')
    expect(todayScreen).not.toContain('MACROS.filter(isMacroTarget).map(')
  })

  it('keeps MACROS in its own order, which is not the row order', () => {
    // EditEntrySheet maps all four MACROS entries, so reordering MACROS to fix the card would move
    // that sheet's rows instead. The card order lives in MACRO_ROW_ORDER.
    expect(macroTypes).toMatch(/'carbs'[\s\S]*'fat'/)
  })
})
