import { redeemReferralSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Validated body for `POST /referrals/redeem`. */
export class RedeemReferralDto extends createZodDto(redeemReferralSchema) {}
