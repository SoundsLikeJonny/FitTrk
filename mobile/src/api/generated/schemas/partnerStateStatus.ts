// @ts-nocheck

export type PartnerStateStatus = typeof PartnerStateStatus[keyof typeof PartnerStateStatus];


export const PartnerStateStatus = {
  pending: 'pending',
  accepted: 'accepted',
  declined: 'declined',
} as const;
