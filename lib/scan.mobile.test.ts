import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  EMPTY_SCAN_FORM,
  buildScanFormData,
  cutScanMessage,
  formFromScanResult,
  parseScanEvent,
  scanErrorMessage,
  scanFormPayload,
  validateScanForm,
} from '../mobile/src/utils/scan'

// mobile/ has no test runner, so the pure half of the scan screen is pinned here, at the repo
// root, as lib/suggested-foods.mobile.test.ts does for the suggested strip. The screen itself is
// proven by the manual check list in .agents/specs/T36.md section 8.2.

const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8')

const scanScreen = read('mobile/app/scan.tsx')
const scanUtil = read('mobile/src/utils/scan.ts')
const webReviewForm = read('app/scan/_components/scan-review-form.tsx')
const webScanView = read('app/scan/_components/scan-view.tsx')
const foodsScreen = read('mobile/app/tabs/foods.tsx')
const appJson = JSON.parse(read('mobile/app.json')) as {
  expo: { plugins: unknown[] }
}

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/
const STACK_FRAME = '\n    at '

describe('parseScanEvent', () => {
  it('reads a processing event', () => {
    expect(parseScanEvent('{"status":"processing","message":"Analyzing label..."}')).toEqual({
      status: 'processing',
      message: 'Analyzing label...',
    })
  })

  it('reads a completed event with its result', () => {
    expect(parseScanEvent('{"status":"completed","result":{"name":"Oats"}}')).toEqual({
      status: 'completed',
      result: { name: 'Oats' },
    })
  })

  it('reads an error event with its message', () => {
    expect(parseScanEvent('{"status":"error","message":"Stream error"}')).toEqual({
      status: 'error',
      message: 'Stream error',
    })
  })

  it('returns unknown for a body that is not JSON', () => {
    expect(parseScanEvent('not json')).toEqual({ status: 'unknown' })
  })

  it('returns unknown for a status the route never sends', () => {
    expect(parseScanEvent('{"status":"weird"}')).toEqual({ status: 'unknown' })
  })

  it('returns unknown for an empty string', () => {
    expect(parseScanEvent('')).toEqual({ status: 'unknown' })
  })

  it('returns unknown for a JSON scalar', () => {
    expect(parseScanEvent('42')).toEqual({ status: 'unknown' })
  })

  it('falls back to a fixed processing message when the field is absent', () => {
    expect(parseScanEvent('{"status":"processing"}')).toEqual({
      status: 'processing',
      message: 'Analyzing label...',
    })
  })

  it('falls back to an empty result when the completed event carries none', () => {
    expect(parseScanEvent('{"status":"completed"}')).toEqual({ status: 'completed', result: {} })
  })

  it('is deterministic for the same input', () => {
    const data = '{"status":"processing","message":"Analyzing label..."}'
    expect(parseScanEvent(data)).toEqual(parseScanEvent(data))
  })
})

describe('formFromScanResult', () => {
  it('fills the seven fields from a full result', () => {
    const form = formFromScanResult({
      name: 'Oats',
      servingSizeG: 40,
      cal: 150,
      proteinG: 5,
      fatG: 3,
      carbG: 27,
    })

    expect(form.name).toBe('Oats')
    expect(form.typicalG).toBe('40')
    expect(form).toEqual({
      name: 'Oats',
      servingSizeG: '40',
      cal: '150',
      proteinG: '5',
      fatG: '3',
      carbG: '27',
      typicalG: '40',
    })
  })

  it('returns the documented defaults for a null result', () => {
    expect(formFromScanResult(null)).toEqual({
      name: '',
      servingSizeG: '100',
      cal: '0',
      proteinG: '0',
      fatG: '0',
      carbG: '0',
      typicalG: '100',
    })
  })

  it('keeps a string serving size and leaves typicalG at its default', () => {
    const form = formFromScanResult({ servingSizeG: '40' })

    expect(form.servingSizeG).toBe('40')
    expect(form.typicalG).toBe('100')
  })

  it('falls back for a serving size that is not a number', () => {
    expect(formFromScanResult({ servingSizeG: 'abc' }).servingSizeG).toBe('100')
  })

  it('ignores a name that is not a string', () => {
    expect(formFromScanResult({ name: 7 }).name).toBe('')
  })

  it('reads no clock and no random value', () => {
    const result = { name: 'Oats', servingSizeG: 40, cal: 150, proteinG: 5, fatG: 3, carbG: 27 }
    expect(formFromScanResult(result)).toEqual(formFromScanResult(result))
  })
})

describe('validateScanForm', () => {
  it('reports seven errors for an empty form', () => {
    const errors = validateScanForm(EMPTY_SCAN_FORM)

    expect(Object.keys(errors).sort()).toEqual([
      'cal',
      'carbG',
      'fatG',
      'name',
      'proteinG',
      'servingSizeG',
      'typicalG',
    ])
    expect(errors.name).toBe('Enter a name')
    expect(errors.cal).toBe('Enter a number')
  })

  it('reports nothing for a full form', () => {
    expect(
      validateScanForm({
        name: 'Oats',
        servingSizeG: '40',
        cal: '150',
        proteinG: '5',
        fatG: '3',
        carbG: '27',
        typicalG: '40',
      }),
    ).toEqual({})
  })

  it('rejects a negative calorie count', () => {
    expect(
      validateScanForm({
        name: 'Oats',
        servingSizeG: '40',
        cal: '-1',
        proteinG: '5',
        fatG: '3',
        carbG: '27',
        typicalG: '40',
      }),
    ).toEqual({ cal: 'Must be zero or more' })
  })

  it('rejects a name that is only whitespace', () => {
    expect(
      validateScanForm({
        name: '   ',
        servingSizeG: '40',
        cal: '150',
        proteinG: '5',
        fatG: '3',
        carbG: '27',
        typicalG: '40',
      }),
    ).toEqual({ name: 'Enter a name' })
  })
})

describe('scanFormPayload', () => {
  it('sends the seven form values as numbers', () => {
    expect(
      scanFormPayload({
        name: '  Oats  ',
        servingSizeG: '40',
        cal: '150',
        proteinG: '5',
        fatG: '3',
        carbG: '27',
        typicalG: '40',
      }),
    ).toEqual({
      name: 'Oats',
      amountG: 40,
      cal: 150,
      fatG: 3,
      carbG: 27,
      proteinG: 5,
      typicalG: 40,
    })
  })

  it('sends no userId, so the route scopes the row to the session user', () => {
    const payload = scanFormPayload({
      name: 'Oats',
      servingSizeG: '40',
      cal: '150',
      proteinG: '5',
      fatG: '3',
      carbG: '27',
      typicalG: '40',
    })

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

describe('buildScanFormData', () => {
  const image = { uri: 'file:///label.jpg', name: 'label.jpg', type: 'image/jpeg' }
  const front = { uri: 'file:///front.jpg', name: 'front.jpg', type: 'image/jpeg' }

  it('always carries the image part', () => {
    const body = buildScanFormData(image)

    expect(body.has('image')).toBe(true)
  })

  it('omits the frontImage part when no front photo exists', () => {
    expect(buildScanFormData(image).has('frontImage')).toBe(false)
    expect(buildScanFormData(image, null).has('frontImage')).toBe(false)
  })

  it('appends the frontImage part when a front photo exists', () => {
    expect(buildScanFormData(image, front).has('frontImage')).toBe(true)
  })
})

describe('scanErrorMessage', () => {
  it('maps 401 to the expired session line', () => {
    expect(scanErrorMessage(401)).toBe('Your session expired. Sign in again.')
  })

  it('maps 403 to the forbidden line', () => {
    expect(scanErrorMessage(403)).toBe('This account cannot scan labels.')
  })

  it('shows the error field of a 500 body', () => {
    expect(scanErrorMessage(500, { error: 'Rate limit exceeded.' })).toBe('Rate limit exceeded.')
  })

  it('shows the error field of a 400 body', () => {
    expect(scanErrorMessage(400, { error: 'No image provided' })).toBe('No image provided')
  })

  it('falls back when the 500 body is not JSON', () => {
    expect(scanErrorMessage(500, '<html>')).toBe('The scan failed. Try again.')
  })

  it('shows the error field of a 500 body that arrives as a JSON string', () => {
    // customFetchStream hands ApiError the raw responseText, so the screen only ever sees a
    // string. A body that is already an object is a shape the product cannot reach.
    expect(scanErrorMessage(500, '{"error":"Rate limit exceeded. Try again in a moment."}')).toBe(
      'Rate limit exceeded. Try again in a moment.',
    )
  })

  it('falls back when a string body parses to no error field', () => {
    expect(scanErrorMessage(500, '{"message":"nope"}')).toBe('The scan failed. Try again.')
    expect(scanErrorMessage(500, '"just a string"')).toBe('The scan failed. Try again.')
    expect(scanErrorMessage(500, '')).toBe('The scan failed. Try again.')
  })

  it('falls back when the 500 body carries no error string', () => {
    expect(scanErrorMessage(500)).toBe('The scan failed. Try again.')
    expect(scanErrorMessage(500, { error: 42 })).toBe('The scan failed. Try again.')
  })

  it('shows the error field of a 429 body from the scan rate limit', () => {
    expect(scanErrorMessage(429, { error: 'Too many label scans. Try again in 12 minutes.' })).toBe(
      'Too many label scans. Try again in 12 minutes.',
    )
  })

  it('shows the error field of a 429 body that arrives as a JSON string', () => {
    expect(scanErrorMessage(429, '{"error":"Too many label scans. Try again in 12 minutes."}')).toBe(
      'Too many label scans. Try again in 12 minutes.',
    )
  })

  it('carries the 429 message with no stack frame and no absolute path', () => {
    const messages = [
      scanErrorMessage(429, { error: 'Too many label scans. Try again in 12 minutes.' }),
      scanErrorMessage(429, '{"error":"Too many label scans. Try again in 12 minutes."}'),
    ]

    expect(messages.filter((message) => message.includes(STACK_FRAME))).toEqual([])
    expect(messages.filter((message) => message.includes('/home/'))).toEqual([])
  })

  it('maps a status of 0 to the network line', () => {
    expect(scanErrorMessage(0)).toBe('Could not reach the server. Check your connection and try again.')
  })

  it('cuts a long error field to 180 characters', () => {
    expect(scanErrorMessage(500, { error: 'x'.repeat(400) }).length).toBe(180)
  })

  it('carries no stack frame and no absolute path', () => {
    const messages = [
      scanErrorMessage(401),
      scanErrorMessage(403),
      scanErrorMessage(500, { error: 'Rate limit exceeded.' }),
      scanErrorMessage(500, '<html>'),
      scanErrorMessage(0),
    ]

    expect(messages.filter((message) => message.includes(STACK_FRAME))).toEqual([])
    expect(messages.filter((message) => message.includes('/home/'))).toEqual([])
  })

  it('is deterministic for the same arguments', () => {
    expect(scanErrorMessage(500, { error: 'Rate limit exceeded.' })).toBe(
      scanErrorMessage(500, { error: 'Rate limit exceeded.' }),
    )
  })
})

describe('cutScanMessage', () => {
  it('keeps a short streamed message as it is', () => {
    expect(cutScanMessage('Stream error')).toBe('Stream error')
  })

  it('cuts a long streamed message to 180 characters', () => {
    expect(cutScanMessage('y'.repeat(400)).length).toBe(180)
  })
})

describe('mobile scan util source', () => {
  it('holds no color literal', () => {
    expect(scanUtil.split('\n').filter((line) => HEX_COLOR.test(line))).toEqual([])
  })

  it('imports nothing from react-native', () => {
    expect(scanUtil).not.toMatch(/from ['"]react-native['"]/)
  })

  it('keeps the validation messages the web screen uses', () => {
    for (const message of ['Enter a name', 'Enter a number', 'Must be zero or more']) {
      expect(webReviewForm).toContain(message)
      expect(scanUtil).toContain(message)
    }
  })
})

describe('web scan view source', () => {
  it('renders the extracted review form instead of its own copy of the markup', () => {
    expect(webScanView).toContain("from './scan-review-form'")
    expect(webScanView).toContain('<ScanReviewForm')
  })

  it('keeps no second copy of the validation messages', () => {
    for (const message of ['Enter a name', 'Enter a number', 'Must be zero or more']) {
      expect(webScanView).not.toContain(message)
    }
  })
})

describe('mobile scan screen source', () => {
  it('opens the camera and the library through expo-image-picker', () => {
    expect(scanScreen).toContain('launchCameraAsync')
    expect(scanScreen).toContain('launchImageLibraryAsync')
  })

  it('streams through customFetchStream and never through getReader', () => {
    expect(scanScreen).toContain('customFetchStream')
    expect(scanScreen).toContain("'/api/scan-label'")
    expect(scanScreen).not.toContain('getReader')
    expect(scanScreen).not.toContain('useScanLabel')
  })

  it('keeps the abort handle for the Stop control', () => {
    expect(scanScreen).toContain('abort')
  })

  it('keeps the streamed text on screen after Stop', () => {
    // Stop sets scanning false. The block must stay mounted while text remains, or the text
    // unmounts and the user loses the streamed result.
    expect(scanScreen).toContain("!result && (scanning || streamText !== '')")
  })

  it('hides only the Stop control when the stream is not running', () => {
    const streamBlock = scanScreen.match(/<View style=\{styles\.streamBlock\}>([\s\S]*?)<\/View>/)

    expect(streamBlock).not.toBeNull()
    expect(streamBlock?.[1]).toContain('{scanning && (')
    expect(streamBlock?.[1]).toContain('onPress={stop}')
  })

  it('saves through useCreateFood', () => {
    expect(scanScreen).toContain('useCreateFood')
  })

  it('retries the save, not the scan, after a save failure', () => {
    // scan() clears result, form and errors, so a retry that calls it discards every edit the
    // user made after the scan completed.
    const retry = scanScreen.match(/const retry = \(\) => \{([\s\S]*?)\n  \};/)

    expect(retry).not.toBeNull()
    expect(retry?.[1]).toContain("if (messageSource === 'save')")
    expect(retry?.[1]).toContain('void save();')
    expect(retry?.[1]).toContain('return;')
  })

  it('marks a save failure as a save retry', () => {
    const save = scanScreen.match(/const save = async \(\) => \{([\s\S]*?)\n  \};/)

    expect(save).not.toBeNull()
    expect(save?.[1]).toContain("setMessageSource('save')")
  })

  it('wires the Try again control to the retry handler', () => {
    expect(scanScreen).toContain('onPress={retry}')
  })

  it('holds no color literal', () => {
    expect(scanScreen.split('\n').filter((line) => HEX_COLOR.test(line))).toEqual([])
  })

  it('reads no secret', () => {
    expect(scanScreen).not.toContain('ABACUSAI_API_KEY')
  })
})

describe('mobile Foods screen scan control', () => {
  it('holds a Scan label control that opens /scan', () => {
    expect(foodsScreen).toContain('Scan label')
    expect(foodsScreen).toContain("router.push('/scan')")
  })
})

describe('mobile app.json image picker plugin', () => {
  const plugins = appJson.expo.plugins as unknown[]

  it('keeps the existing plugins', () => {
    expect(plugins).toContain('expo-router')
    expect(plugins).toContain('expo-web-browser')
  })

  it('adds one expo-image-picker entry with both permission strings', () => {
    const entries = plugins.filter(
      (entry) => Array.isArray(entry) && entry[0] === 'expo-image-picker',
    ) as [string, { photosPermission?: string; cameraPermission?: string }][]

    expect(entries).toHaveLength(1)
    expect(typeof entries[0][1].photosPermission).toBe('string')
    expect(typeof entries[0][1].cameraPermission).toBe('string')
  })
})
