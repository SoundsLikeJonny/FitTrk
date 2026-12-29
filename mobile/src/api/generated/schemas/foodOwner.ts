// @ts-nocheck

export type FoodOwner = typeof FoodOwner[keyof typeof FoodOwner];


export const FoodOwner = {
  starter: 'starter',
  mine: 'mine',
  partner: 'partner',
} as const;
