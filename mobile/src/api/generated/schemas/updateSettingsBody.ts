// @ts-nocheck
import type { UpdateSettingsBodySex } from './updateSettingsBodySex';

export type UpdateSettingsBody = {
  weightLb?: number;
  /** cut | bulk | maintain */
  mode?: string;
  cutDeficit?: number;
  bulkSurplus?: number;
  calMultiplier?: number;
  proteinMultiplier?: number;
  proteinMinMultiplier?: number;
  fatMinMultiplier?: number;
  weightUnit?: string;
  restTimerDefault?: number;
  sex?: UpdateSettingsBodySex;
};
