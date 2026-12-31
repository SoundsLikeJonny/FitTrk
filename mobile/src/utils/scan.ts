// The pure half of the scan screen. Kept free of react-native imports so the root vitest run can
// load it in a node environment, as lib/scan.mobile.test.ts does. The validation rules and the
// result defaults mirror app/scan/_components/scan-view.tsx, and that test pins the two copies.

export type ScanFormState = {
  name: string;
  servingSizeG: string;
  cal: string;
  proteinG: string;
  fatG: string;
  carbG: string;
  typicalG: string;
};

export const EMPTY_SCAN_FORM: ScanFormState = {
  name: '',
  servingSizeG: '',
  cal: '',
  proteinG: '',
  fatG: '',
  carbG: '',
  typicalG: '',
};

export const SCAN_NUMERIC_FIELDS: { key: Exclude<keyof ScanFormState, 'name'>; label: string }[] = [
  { key: 'servingSizeG', label: 'Serving size (g)' },
  { key: 'cal', label: 'Calories' },
  { key: 'proteinG', label: 'Protein (g)' },
  { key: 'fatG', label: 'Fat (g)' },
  { key: 'carbG', label: 'Carbs (g)' },
  { key: 'typicalG', label: 'Typical amount (g)' },
];

export type ScanResult = Record<string, unknown>;

export type ScanEvent =
  | { status: 'processing'; message: string }
  | { status: 'completed'; result: ScanResult }
  | { status: 'error'; message: string }
  | { status: 'unknown' };

const PROCESSING_FALLBACK = 'Analyzing label...';
const SCAN_FAILED = 'The scan failed. Try again.';
const NETWORK_FAILED = 'Could not reach the server. Check your connection and try again.';
const MAX_MESSAGE_LENGTH = 180;

function numberText(value: unknown, fallback: number): string {
  const n = typeof value === 'number' ? value : Number(value);
  return String(Number.isFinite(n) ? n : fallback);
}

function cut(text: string): string {
  return text.length > MAX_MESSAGE_LENGTH ? text.slice(0, MAX_MESSAGE_LENGTH) : text;
}

/** One SSE `data:` payload from POST /api/scan-label, as a shape the screen can switch on. */
export function parseScanEvent(data: string): ScanEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return { status: 'unknown' };
  }
  if (!parsed || typeof parsed !== 'object') return { status: 'unknown' };
  const record = parsed as Record<string, unknown>;
  if (record.status === 'processing') {
    return {
      status: 'processing',
      message: typeof record.message === 'string' ? record.message : PROCESSING_FALLBACK,
    };
  }
  if (record.status === 'completed') {
    const result = record.result;
    return {
      status: 'completed',
      result: result && typeof result === 'object' ? (result as ScanResult) : {},
    };
  }
  if (record.status === 'error') {
    return {
      status: 'error',
      message: typeof record.message === 'string' ? record.message : SCAN_FAILED,
    };
  }
  return { status: 'unknown' };
}

/** The editable form for a completed scan. A missing field takes the same default as the web screen. */
export function formFromScanResult(result: unknown): ScanFormState {
  const record = (result ?? {}) as Record<string, unknown>;
  return {
    name: typeof record.name === 'string' ? record.name : '',
    servingSizeG: numberText(record.servingSizeG, 100),
    cal: numberText(record.cal, 0),
    proteinG: numberText(record.proteinG, 0),
    fatG: numberText(record.fatG, 0),
    carbG: numberText(record.carbG, 0),
    typicalG: numberText(
      record.typicalG,
      typeof record.servingSizeG === 'number' ? record.servingSizeG : 100,
    ),
  };
}

/** Field-keyed messages, empty when the form can be saved. */
export function validateScanForm(form: ScanFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.name.trim()) errors.name = 'Enter a name';
  for (const field of SCAN_NUMERIC_FIELDS) {
    const raw = form[field.key].trim();
    const value = Number(raw);
    if (raw === '' || !Number.isFinite(value)) errors[field.key] = 'Enter a number';
    else if (value < 0) errors[field.key] = 'Must be zero or more';
  }
  return errors;
}

export type ScanFoodPayload = {
  name: string;
  amountG: number;
  cal: number;
  fatG: number;
  carbG: number;
  proteinG: number;
  typicalG: number;
};

/** The useCreateFood body. It carries no userId: the route scopes the row to the session user. */
export function scanFormPayload(form: ScanFormState): ScanFoodPayload {
  return {
    name: form.name.trim(),
    amountG: Number(form.servingSizeG),
    cal: Number(form.cal),
    fatG: Number(form.fatG),
    carbG: Number(form.carbG),
    proteinG: Number(form.proteinG),
    typicalG: Number(form.typicalG),
  };
}

export type ScanImagePart = { uri: string; name: string; type: string };

// React Native's FormData takes a {uri, name, type} object for a file part, and the DOM lib types
// that slot as Blob. The cast is the only way to reach the native serializer from TypeScript.
function appendImagePart(body: FormData, field: string, part: ScanImagePart): void {
  body.append(field, part as unknown as Blob);
}

/** The multipart body for POST /api/scan-label. The frontImage part appears only when it exists. */
export function buildScanFormData(image: ScanImagePart, frontImage?: ScanImagePart | null): FormData {
  const body = new FormData();
  appendImagePart(body, 'image', image);
  if (frontImage) appendImagePart(body, 'frontImage', frontImage);
  return body;
}

/** Cut a streamed message to the same ceiling the HTTP path uses. */
export function cutScanMessage(text: string): string {
  return cut(text);
}

/** The `error` field of a response body. customFetchStream passes the raw text, so parse a string. */
function errorField(body: unknown): unknown {
  let value: unknown = body;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  return value && typeof value === 'object' ? (value as { error?: unknown }).error : undefined;
}

/** One line of text for a failed request. No stack trace, no path and no response body. */
export function scanErrorMessage(status: number, body?: unknown): string {
  if (status === 401) return 'Your session expired. Sign in again.';
  if (status === 403) return 'This account cannot scan labels.';
  if (status === 0) return NETWORK_FAILED;
  const error = errorField(body);
  if (typeof error === 'string' && error.trim() !== '') return cut(error);
  return SCAN_FAILED;
}
