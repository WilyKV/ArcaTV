import { emailSchema } from '@arcatv/shared';
import { ConfigService } from '@nestjs/config';

import { EmailAllowlistPolicy } from '../account/domain/email-allowlist-policy.js';
import { RegistrationInvitationService } from '../account/infrastructure/registration-invitation.service.js';

const email = emailSchema.safeParse(process.argv[2]);
if (!email.success || process.argv.length !== 3) {
  console.error('Usage: node dist/scripts/invite.js <allowed-email>');
  process.exitCode = 1;
} else {
  const config = new ConfigService();
  const allowlist = EmailAllowlistPolicy.fromCsv(config.get<string>('AUTH_ALLOWED_EMAILS'));
  const invitation = new RegistrationInvitationService(config, allowlist).issue(email.data);
  if (invitation === null) {
    console.error('Add this address to AUTH_ALLOWED_EMAILS before generating an invitation.');
    process.exitCode = 1;
  } else {
    process.stdout.write(`/register?invitation=${invitation.token}\n`);
  }
}
