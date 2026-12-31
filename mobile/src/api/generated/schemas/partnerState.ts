// @ts-nocheck
import type { PartnerStateDirection } from './partnerStateDirection';
import type { PartnerStateStatus } from './partnerStateStatus';

export interface PartnerState {
  partnerId: string;
  /** @nullable */
  partnerName: string | null;
  status: PartnerStateStatus;
  direction: PartnerStateDirection;
  canWritePartnerLibrary: boolean;
  partnerCanWriteMyLibrary: boolean;
}
