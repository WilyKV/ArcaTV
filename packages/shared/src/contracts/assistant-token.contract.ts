import { z } from 'zod';

export const assistantAccessSchema = z.enum(['read', 'write']);
export type AssistantAccess = z.infer<typeof assistantAccessSchema>;

export const createAssistantTokenSchema = z.object({
  label: z.string().trim().min(1).max(60),
  access: assistantAccessSchema,
}).strict();

export const assistantTokenInfoSchema = createAssistantTokenSchema.extend({
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
});

export const createdAssistantTokenSchema = assistantTokenInfoSchema.extend({
  token: z.string().regex(/^arct_mcp_[A-Za-z0-9_-]{43}$/),
});

export const assistantTokenListSchema = z.object({ tokens: z.array(assistantTokenInfoSchema) }).strict();
export const assistantTokenParamSchema = z.object({ tokenId: z.string().uuid() }).strict();
export type AssistantTokenInfo = z.infer<typeof assistantTokenInfoSchema>;
