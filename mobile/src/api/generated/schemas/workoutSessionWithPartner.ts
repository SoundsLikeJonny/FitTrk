// @ts-nocheck
import type { WorkoutSession } from './workoutSession';
import type { WorkoutSessionPartner } from './workoutSessionPartner';

export type WorkoutSessionWithPartner = WorkoutSession & ({
  partner?: WorkoutSessionPartner | null;
});
