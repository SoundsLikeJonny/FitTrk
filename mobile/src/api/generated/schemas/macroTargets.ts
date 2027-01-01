// @ts-nocheck

/**
 * A user's macro targets, as calcTargets projects them from that user's UserSettings, minus maintenance: maintenance inverts to the user's body weight, so it is not shipped.
 */
export interface MacroTargets {
  calorieMax: number;
  proteinTarget: number;
  proteinMin: number;
  fatMin: number;
  carbTarget: number;
}
