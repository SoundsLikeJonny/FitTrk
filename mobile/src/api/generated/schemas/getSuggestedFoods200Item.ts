// @ts-nocheck
import type { Food } from './food';

export type GetSuggestedFoods200Item = Food & {
  /** FoodEntry rows for this food inside the window */
  count: number;
  /** Most recent DailyLog date for this food, YYYY-MM-DD */
  lastLoggedAt: string;
};
