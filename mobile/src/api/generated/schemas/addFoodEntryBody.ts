// @ts-nocheck
import type { AddFoodEntryBodyCoopFor } from './addFoodEntryBodyCoopFor';

export type AddFoodEntryBody = {
  date?: string;
  foodId: string;
  multiplier?: number;
  /** @nullable */
  amountG?: number | null;
  coop?: boolean;
  coopGroupId?: string;
  coopFor?: AddFoodEntryBodyCoopFor;
};
