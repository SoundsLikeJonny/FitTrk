// @ts-nocheck

export type PartnerStateDirection = typeof PartnerStateDirection[keyof typeof PartnerStateDirection];


export const PartnerStateDirection = {
  outgoing: 'outgoing',
  incoming: 'incoming',
} as const;
