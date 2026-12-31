export const DESCRIPTION_MIN_CHARS = 1
export const DESCRIPTION_MAX_CHARS = 300
export const FOOD_NAME_MAX_CHARS = 120
export const MACRO_MAX = 1000
export const SERVING_SIZE_MIN_G = 1
export const TYPICAL_MIN_G = 1
// Above any real serving and below any value that breaks the amountG division in
// calcEntryNutrition, so a prompt-injected reply cannot flatten the entry macros.
export const SERVING_SIZE_MAX_G = 10000

export const DESCRIBE_FOOD_PROMPT = `Estimate the nutrition of the food described by the user. Respond in JSON format only:\n{\n  "name": "Short food name, 120 characters or fewer",\n  "servingSizeG": serving size in grams (number),\n  "cal": calories per serving (number),\n  "fatG": total fat in grams per serving (number),\n  "carbG": total carbohydrates in grams per serving (number),\n  "proteinG": protein in grams per serving (number),\n  "typicalG": typical eaten amount in grams (same as serving size unless you can infer otherwise) (number)\n}\nRespond with raw JSON only. Do not include code blocks, markdown, or any other formatting.`

export type FoodApproximation = {
  name: string
  servingSizeG: number
  cal: number
  fatG: number
  carbG: number
  proteinG: number
  typicalG: number
}

export function parseFoodApproximation(raw: unknown): FoodApproximation {
  const source = asRecord(raw)
  return {
    name: boundedName(source.name),
    servingSizeG: atLeastOne(source.servingSizeG, SERVING_SIZE_MIN_G),
    cal: boundedMacro(source.cal),
    fatG: boundedMacro(source.fatG),
    carbG: boundedMacro(source.carbG),
    proteinG: boundedMacro(source.proteinG),
    typicalG: atLeastOne(source.typicalG, TYPICAL_MIN_G),
  }
}

// The provider reply is untrusted text: a truncated stream, a markdown fence or an array all reach
// here, and every one of them must still yield the seven fields.
function asRecord(raw: unknown): Record<string, unknown> {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return {}
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  return parsed as Record<string, unknown>
}

function boundedName(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.slice(0, FOOD_NAME_MAX_CHARS)
}

function boundedMacro(value: unknown): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return 0
  return Math.min(MACRO_MAX, Math.max(0, numeric))
}

function atLeastOne(value: unknown, minimum: number): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return minimum
  return Math.min(SERVING_SIZE_MAX_G, Math.max(minimum, numeric))
}
