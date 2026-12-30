// @ts-nocheck
import type { PartnerState } from './partnerState';

export type GetPartner200 = {
  partnership: PartnerState | null;
  /** @nullable */
  partnerActiveSessionId: string | null;
};
