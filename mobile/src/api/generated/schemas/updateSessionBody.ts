// @ts-nocheck
import type { UpdateSessionBodySetsItem } from './updateSessionBodySetsItem';

export type UpdateSessionBody = {
  finishedAt?: string;
  durationSec?: number;
  notes?: string;
  /** @nullable */
  restStartedAt?: string | null;
  /** @nullable */
  restDurationSec?: number | null;
  sets?: UpdateSessionBodySetsItem[];
};
