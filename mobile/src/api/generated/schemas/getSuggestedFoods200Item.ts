// @ts-nocheck
import type { Food } from './food';
import type { GetSuggestedFoods200ItemOwner } from './getSuggestedFoods200ItemOwner';

export type GetSuggestedFoods200Item = Food & {
  /** Library the food belongs to, from libraryOwner() */
  owner: GetSuggestedFoods200ItemOwner;
  /** FoodEntry rows for this food inside the window */
  count: number;
  /** Most recent DailyLog date for this food, YYYY-MM-DD */
  lastLoggedAt: string;
};
