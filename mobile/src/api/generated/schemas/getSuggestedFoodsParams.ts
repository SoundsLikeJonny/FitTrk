// @ts-nocheck

export type GetSuggestedFoodsParams = {
  /**
   * Rows to return, clamped to 1..20
   * @minimum 1
   * @maximum 20
   */
  limit?: number;
  /**
   * Window length in days, clamped to 1..365
   * @minimum 1
   * @maximum 365
   */
  days?: number;
};
