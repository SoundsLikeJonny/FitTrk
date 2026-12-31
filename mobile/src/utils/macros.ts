// Target math mirrors lib/nutrition.ts (the source of truth). mobile/ cannot import from the
// web app's lib/ across the package boundary without a build step, so the constants and the
// formula are duplicated here verbatim. lib/nutrition.mobile-parity.test.ts fails if they drift.
import type { Food, FoodEntry, UserSettings } from '@/src/api/generated/schemas';

export const SEXES = ['male', 'female'] as const;
export type Sex = (typeof SEXES)[number];
export const DEFAULT_SEX: Sex = 'male';

export function isSex(value: unknown): value is Sex {
  return typeof value === 'string' && (SEXES as readonly string[]).includes(value);
}

// Per-sex adjustment factors applied inside calcTargets. Starting defaults, not clinical
// claims; the user can override the underlying multipliers in Settings.
export const SEX_FACTORS: Record<Sex, { cal: number; protein: number }> = {
  male: { cal: 1, protein: 1 },
  female: { cal: 0.9, protein: 0.85 },
};

export type MacroTotals = {
  cal: number;
  protein: number;
  carbs: number;
  fat: number;
};

export function calcEntryMacros(entry: FoodEntry): MacroTotals {
  const food = entry?.food;
  if (!food) return { cal: 0, protein: 0, carbs: 0, fat: 0 };
  // Same fallbacks as calcEntryNutrition in lib/nutrition.ts: an entry with no amountG uses the
  // food's typicalG, and a food with no amountG divides by one.
  const effectiveAmount = entry?.amountG ?? food?.typicalG ?? 0;
  const baseAmount = food?.amountG || 1;
  const mult = entry?.multiplier || 1;
  const scale = (effectiveAmount / baseAmount) * mult;
  return {
    cal: Math.round((food?.cal ?? 0) * scale),
    protein: Math.round((food?.proteinG ?? 0) * scale),
    carbs: Math.round((food?.carbG ?? 0) * scale),
    fat: Math.round((food?.fatG ?? 0) * scale),
  };
}

// Calories of one typical serving. The web copy is inline in the suggested chip at
// app/(app)/today/_components/today-view.tsx, so lib/nutrition.mobile-parity.test.ts pins the two
// together. A food with no amountG divides by one, not by zero.
export function typicalServingCalories(food: Pick<Food, 'cal' | 'amountG' | 'typicalG'>): number {
  return Math.round((food.cal / (food.amountG || 1)) * food.typicalG);
}

export function calcDayTotals(entries?: FoodEntry[]): MacroTotals {
  if (!entries?.length) return { cal: 0, protein: 0, carbs: 0, fat: 0 };
  return entries.reduce(
    (acc, e) => {
      const m = calcEntryMacros(e);
      return {
        cal: acc.cal + m.cal,
        protein: acc.protein + m.protein,
        carbs: acc.carbs + m.carbs,
        fat: acc.fat + m.fat,
      };
    },
    { cal: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

export type Targets = {
  maintenance: number;
  calorieMax: number;
  proteinTarget: number;
  proteinMin: number;
  fatMin: number;
  carbTarget: number;
};

// Shown only while settings have not loaded, so the Today screen keeps its current numbers.
export const FALLBACK_TARGETS: Targets = {
  maintenance: 2000,
  calorieMax: 2000,
  proteinTarget: 150,
  proteinMin: 150,
  fatMin: 65,
  carbTarget: 250,
};

export function calcTargets(settings?: UserSettings | null): Targets {
  // A fresh copy per call: a caller that mutates a target must not poison later fallback renders.
  if (!settings) return { ...FALLBACK_TARGETS };
  // No per-field fallbacks below: every column read here is NOT NULL with a default and
  // GET /api/settings returns the full row, so a partial object is unreachable.
  const sex: Sex = isSex(settings.sex) ? settings.sex : DEFAULT_SEX;
  const f = SEX_FACTORS[sex];
  const maintenance = settings.weightLb * settings.calMultiplier * f.cal;
  let calorieMax: number;

  if (settings.mode === 'cut') {
    calorieMax = maintenance - settings.cutDeficit;
  } else if (settings.mode === 'bulk') {
    calorieMax = maintenance + settings.bulkSurplus;
  } else {
    calorieMax = maintenance;
  }

  const proteinTarget = settings.weightLb * settings.proteinMultiplier * f.protein;
  const proteinMin = settings.weightLb * settings.proteinMinMultiplier * f.protein;
  // Deliberately unscaled: fatMinMultiplier is a hormone-health floor, and scaling it down for a
  // female profile would move in the wrong direction.
  const fatMin = settings.weightLb * settings.fatMinMultiplier;
  const carbTarget = (calorieMax - (proteinTarget * 4 + fatMin * 9)) / 4;

  return { maintenance, calorieMax, proteinTarget, proteinMin, fatMin, carbTarget };
}
