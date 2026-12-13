import { z } from 'zod';

/**
 * Contracts for the admin-managed avatar catalog. Avatars are images the admin
 * uploads (stored as a data-URI so no object storage is required); every user
 * can list them (`GET /avatars`) and pick one, alongside the built-in default
 * avatars generated client-side. Admin-only create/delete.
 */

/** Max stored image size (data-URI length). ~256 KB keeps avatar images small. */
export const MAX_AVATAR_IMAGE_LENGTH = 262_144;

/** A data-URI image (`data:image/...;base64,...` or `;utf8,`). */
export const avatarImageSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_AVATAR_IMAGE_LENGTH)
  .refine((value) => value.startsWith('data:image/'), { message: 'image must be a data:image/* URI' });

export const avatarLabelSchema = z.string().trim().min(1).max(60);

export const avatarResponseSchema = z
  .object({
    id: z.string().uuid(),
    label: z.string(),
    image: z.string(),
  })
  .strict();

export type AvatarResponse = z.infer<typeof avatarResponseSchema>;

export const avatarListResponseSchema = z.object({ items: z.array(avatarResponseSchema) }).strict();

export type AvatarListResponse = z.infer<typeof avatarListResponseSchema>;

// POST /api/v1/avatars (admin) — add a catalog avatar.
export const createAvatarSchema = z
  .object({
    label: avatarLabelSchema,
    image: avatarImageSchema,
  })
  .strict();

export type CreateAvatar = z.infer<typeof createAvatarSchema>;

// DELETE /api/v1/avatars/:avatarId (admin)
export const avatarIdParamSchema = z.object({ avatarId: z.string().uuid() }).strict();

export type AvatarIdParam = z.infer<typeof avatarIdParamSchema>;
