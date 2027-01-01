// @ts-nocheck

export type UpdateSessionSetBody = {
  setId?: string;
  partnerSetId?: string;
  weight?: number;
  reps?: number;
  completed?: boolean;
  /** @nullable */
  rpe?: number | null;
};
