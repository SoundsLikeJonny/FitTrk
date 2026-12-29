// @ts-nocheck
import type { PartnerInviteConflictDirection } from './partnerInviteConflictDirection';

export interface PartnerInviteConflict {
  error: string;
  direction?: PartnerInviteConflictDirection;
  partnerId?: string;
}
