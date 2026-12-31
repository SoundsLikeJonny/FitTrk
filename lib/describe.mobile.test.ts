import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  formFromScanResult,
  parseScanEvent,
  scanFormPayload,
  validateScanForm,
} from '../mobile/src/utils/scan'
import { DESCRIPTION_MAX_CHARS } from '../lib/food-approximation'

// mobile/ has no test runner, so the describe screen is pinned here, at the repo root, as
// lib/scan.mobile.test.ts pins the scan pair. The rendered screen is proven by the manual check
// list in .agents/specs/T47.md section 7.9.

const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8')

const describeScreen = read('mobile/app/describe.tsx')
const foodsScreen = read('mobile/app/tabs/foods.tsx')
const webDescribeView = read('app/describe/_components/describe-view.tsx')
const webDescribePage = read('app/describe/page.tsx')
const webReviewForm = read('app/scan/_components/scan-review-form.tsx')
const webScanView = read('app/scan/_components/scan-view.tsx')

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/

describe('mobile describe screen source', () => {
  it('streams through customFetchStream and never through getReader', () => {
    expect(describeScreen).toContain('customFetchStream')
    expect(describeScreen).toContain("'/api/analyse-description'")
    expect(describeScreen).not.toContain('getReader')
  })

  it('does not use the generated analyse hook', () => {
    // The generated hook ends in response.json(), which throws a SyntaxError on the SSE text.
    expect(describeScreen).not.toContain('useAnalyseDescription')
  })

  it('reuses the shared scan helpers', () => {
    for (const helper of [
      'parseScanEvent',
      'formFromScanResult',
      'validateScanForm',
      'scanFormPayload',
    ]) {
      expect(describeScreen).toContain(helper)
    }
    expect(describeScreen).toContain("from '@/src/utils/scan'")
  })

  it('accepts through useCreateFood', () => {
    expect(describeScreen).toContain('useCreateFood')
  })

  it('retries the save, not the analyse, after a save failure', () => {
    const retry = describeScreen.match(/const retry = \(\) => \{([\s\S]*?)\n  \};/)

    expect(retry).not.toBeNull()
    expect(retry?.[1]).toContain("if (messageSource === 'save')")
    expect(retry?.[1]).toContain('void save();')
    expect(retry?.[1]).toContain('return;')
  })

  it('marks a save failure as a save retry', () => {
    const save = describeScreen.match(/const save = async \(force = false\) => \{([\s\S]*?)\n  \};/)

    expect(save).not.toBeNull()
    expect(save?.[1]).toContain("setMessageSource('save')")
  })

  it('accepts a duplicate name through an Add anyway control that sends force true', () => {
    // POST /api/foods answers 409 unless the body sets force, so a screen without this control
    // cannot save a food whose name matches an existing row.
    expect(describeScreen).toContain('duplicates')
    expect(describeScreen).toContain('Add anyway')
    expect(describeScreen).toContain('force: true')
    expect(describeScreen).toContain('409')
  })

  it('holds no color literal', () => {
    expect(describeScreen.split('\n').filter((line) => HEX_COLOR.test(line))).toEqual([])
  })

  it('reads no secret', () => {
    expect(describeScreen).not.toContain('ABACUSAI_API_KEY')
  })
})

describe('mobile Foods screen describe control', () => {
  it('holds a describe control that opens /describe', () => {
    expect(foodsScreen).toContain("router.push('/describe')")
  })

  it('keeps the Scan label control next to it', () => {
    expect(foodsScreen).toContain("router.push('/scan')")
  })
})

describe('web describe surface source', () => {
  it('reads the stream with getReader on the web only', () => {
    expect(webDescribeView).toContain('getReader')
    expect(webDescribeView).toContain("'/api/analyse-description'")
  })

  it('accepts through POST /api/foods', () => {
    expect(webDescribeView).toContain("'/api/foods'")
  })

  it('handles the 413 and 429 responses the route returns', () => {
    expect(webDescribeView).toContain('413')
    expect(webDescribeView).toContain('429')
  })

  it('carries the Stop control on both surfaces', () => {
    // Rule 17: a control on one surface must exist on the other, so the web page aborts the
    // request through an AbortController as the mobile screen aborts through customFetchStream.
    expect(webDescribeView).toContain('AbortController')
    expect(webDescribeView).toContain('Stop')
    expect(describeScreen).toContain('Stop')
  })

  it('types the streamed result with the exported approximation type', () => {
    // `useState<any>` erases the seven-field shape the route promises.
    expect(webDescribeView).not.toContain('useState<any>')
    expect(webDescribeView).toContain('FoodApproximation')
  })

  it('takes the description bound from the shared module', () => {
    // lib/food-approximation.ts owns the bound; a second literal in the view can drift from it.
    expect(webDescribeView).toContain('DESCRIPTION_MAX_CHARS')
    expect(webDescribeView).not.toContain('MAX_DESCRIPTION_CHARS = 300')
  })

  it('keeps the mobile description bound equal to the shared one', () => {
    const bound = describeScreen.match(/const MAX_DESCRIPTION_CHARS = (\d+)/)

    expect(bound).not.toBeNull()
    expect(Number(bound?.[1])).toBe(DESCRIPTION_MAX_CHARS)
  })

  it('uses one review label and one destination on both surfaces', () => {
    // Rule 17 covers the wording and the destination, not only the control.
    expect(webDescribeView).toContain('Review before you add')
    expect(describeScreen).toContain('Review before you add')
    expect(webDescribeView).toContain('router.back()')
    expect(describeScreen).toContain('router.back()')
    expect(webDescribeView).not.toContain("router.push('/today')")
  })

  it('holds no color literal', () => {
    expect(webDescribeView.split('\n').filter((line) => HEX_COLOR.test(line))).toEqual([])
  })

  it('guards the page with auth and redirects to /login', () => {
    expect(webDescribePage).toContain('await auth()')
    expect(webDescribePage).toContain("redirect('/login')")
    expect(webDescribePage).toContain('DescribeView')
  })
})

describe('shared validation messages', () => {
  it('keeps the client directive off the review form its importers already mark', () => {
    // AGENTS.md rule 12: 'use client' is for a hook or a browser API. The form holds neither, and
    // both importers carry the directive, so a third copy is noise.
    expect(webReviewForm.split('\n')[0]).not.toBe("'use client'")
    expect(webScanView.split('\n')[0]).toBe("'use client'")
    expect(webDescribeView.split('\n')[0]).toBe("'use client'")
  })

  it('types the review-form result parameter as unknown', () => {
    // `any` erases the check that the streamed result is an object; `unknown` keeps it.
    expect(webReviewForm).toContain('formFromResult(result: unknown)')
    expect(webReviewForm).not.toContain('result: any')
  })

  it('keeps the three messages in the extracted review form', () => {
    for (const message of ['Enter a name', 'Enter a number', 'Must be zero or more']) {
      expect(webReviewForm).toContain(message)
    }
  })

  it('keeps the mobile helper messages equal to the web ones', () => {
    const errors = validateScanForm({
      name: '',
      servingSizeG: '-1',
      cal: '',
      proteinG: '0',
      fatG: '0',
      carbG: '0',
      typicalG: '0',
    })

    expect(errors.name).toBe('Enter a name')
    expect(errors.servingSizeG).toBe('Must be zero or more')
    expect(errors.cal).toBe('Enter a number')
    for (const message of Object.values(errors)) expect(webReviewForm).toContain(message)
  })
})

describe('spec gate commands', () => {
  it('pins the AC 34 grep to skip node_modules', () => {
    // The literal command walks mobile/node_modules and prints vendor lines, so it is not a gate.
    const spec = read('.agents/specs/T47.md')
    const line = spec.split('\n').find((row) => row.includes('grep -rn "getReader" mobile/'))

    expect(line).toBeDefined()
    expect(line).toContain('--exclude-dir=node_modules')
  })
})

describe('describe stream events', () => {
  it('reads the processing event the route sends', () => {
    expect(parseScanEvent('{"status":"processing","message":"Analyzing description..."}')).toEqual({
      status: 'processing',
      message: 'Analyzing description...',
    })
  })

  it('reads the seven-field completed result', () => {
    const result = {
      name: 'Chicken breast',
      servingSizeG: 150,
      cal: 248,
      fatG: 5.4,
      carbG: 0,
      proteinG: 46.5,
      typicalG: 150,
    }

    expect(parseScanEvent(JSON.stringify({ status: 'completed', result }))).toEqual({
      status: 'completed',
      result,
    })
    expect(formFromScanResult(result)).toEqual({
      name: 'Chicken breast',
      servingSizeG: '150',
      cal: '248',
      proteinG: '46.5',
      fatG: '5.4',
      carbG: '0',
      typicalG: '150',
    })
  })

  it('sends the accepted food with no userId', () => {
    const payload = scanFormPayload(formFromScanResult({ name: 'Oats', servingSizeG: 40 }))

    expect(Object.keys(payload).sort()).toEqual([
      'amountG',
      'cal',
      'carbG',
      'fatG',
      'name',
      'proteinG',
      'typicalG',
    ])
  })
})
