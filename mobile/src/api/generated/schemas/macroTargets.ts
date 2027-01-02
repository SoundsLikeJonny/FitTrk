// @ts-nocheck

/**
 * A user's macro targets, as calcTargets projects them from that user's UserSettings, minus maintenance: maintenance inverts to the user's body weight, so it is not shipped. cutDeficit plus calorieMax equals maintenance in cut mode, which narrows the user's body weight. The owner accepted this exposure on 2027-01-01.
 */
export interface MacroTargets {
  calorieMax: number;
  proteinTarget: number;
  proteinMin: number;
  fatMin: number;
  carbTarget: number;
  /** The user's daily calorie deficit. In cut mode calorieMax equals maintenance minus cutDeficit, so cutDeficit plus calorieMax equals maintenance, which narrows the user's body weight. */
  cutDeficit: number;
}
