// @ts-nocheck
import type { FoodEntry } from './foodEntry';
import type { MacroTargets } from './macroTargets';

export type GetPartnerDailyLog200 = {
  /** @nullable */
  partnerName: string | null;
  entries: FoodEntry[];
  /** The partner's own macro targets, from the partner's UserSettings. Null when the partner has no settings row. */
  targets: MacroTargets | null;
};
