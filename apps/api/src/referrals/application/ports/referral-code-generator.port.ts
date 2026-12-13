/** Generates a fresh, shareable referral code (opaque, unambiguous alphabet). */
export interface ReferralCodeGeneratorPort {
  generate(): string;
}

export const REFERRAL_CODE_GENERATOR = Symbol('REFERRAL_CODE_GENERATOR');
