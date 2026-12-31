export type PartnershipLike = { status: string; canWritePartnerLibrary: boolean } | null;

/**
 * The same rule as `partnerRowsEditable` in `lib/partner.ts`. `mobile/` cannot import that module
 * because it lives outside the mobile bundle root, so the body is copied here and
 * `lib/library-access.test.ts` pins the two copies to one fixture set.
 */
export function partnerRowsEditable(partnership: PartnershipLike): boolean {
  return partnership?.status === 'accepted' && partnership.canWritePartnerLibrary === true;
}
