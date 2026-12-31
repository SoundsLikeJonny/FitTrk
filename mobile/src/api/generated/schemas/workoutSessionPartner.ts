// @ts-nocheck
import type { SetLog } from './setLog';

export interface WorkoutSessionPartner {
  id: string;
  userId: string;
  name: string;
  /** @nullable */
  finishedAt?: string | null;
  /** @nullable */
  restStartedAt?: string | null;
  /** @nullable */
  restDurationSec?: number | null;
  setLogs: SetLog[];
}
