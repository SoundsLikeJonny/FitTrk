import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const gitignoreLines = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8').split('\n')

const RETIRED = 'mobile/src/api/generated/API_REFERENCE.md'

// mobile/orval.config.ts:13 sets clean: true and rule 5 makes that file
// read-only, so the ignore line is the only fix that keeps the clean step
// from deleting a tracked file.
describe('the orval clean step and the retired API_REFERENCE.md', () => {
  it('ignores the retired API_REFERENCE.md so the clean step deletes no tracked file', () => {
    expect(
      gitignoreLines,
      `the clean step deletes ${RETIRED}; the root .gitignore must ignore it`,
    ).toContain(RETIRED)

    const negations = gitignoreLines.filter((line) => {
      const rule = line.trim()
      if (!rule.startsWith('!')) return false
      const target = rule.slice(1).replace(/\/\*$/, '').replace(/\/$/, '')
      return RETIRED === target || RETIRED.startsWith(`${target}/`)
    })
    expect(
      negations,
      `a negation rule re-includes ${RETIRED}; the clean step deletes it again`,
    ).toEqual([])
  })
})
