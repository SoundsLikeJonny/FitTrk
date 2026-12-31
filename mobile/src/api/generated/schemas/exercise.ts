// @ts-nocheck
import type { ExerciseOwner } from './exerciseOwner';

export interface Exercise {
  id: string;
  name: string;
  bodyPart: string;
  category: string;
  weightType: string;
  isCustom: boolean;
  /** @nullable */
  userId?: string | null;
  restSeconds: number;
  defaultSets: number;
  defaultReps: number;
  owner?: ExerciseOwner;
}
