// @ts-nocheck

export type ExerciseOwner = typeof ExerciseOwner[keyof typeof ExerciseOwner];


export const ExerciseOwner = {
  starter: 'starter',
  mine: 'mine',
  partner: 'partner',
} as const;
