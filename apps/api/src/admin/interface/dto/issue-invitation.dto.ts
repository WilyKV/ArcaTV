import { issueInvitationRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class IssueInvitationDto extends createZodDto(issueInvitationRequestSchema) {}
