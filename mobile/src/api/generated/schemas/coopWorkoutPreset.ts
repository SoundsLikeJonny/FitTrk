// @ts-nocheck
import type { CoopPresetEntry } from './coopPresetEntry';

export interface CoopWorkoutPreset {
  id: string;
  name: string;
  userAId: string;
  userBId: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  entries: CoopPresetEntry[];
}
