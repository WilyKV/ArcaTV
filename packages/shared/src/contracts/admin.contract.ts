import { z } from 'zod';

import { emailSchema } from './auth.contract.js';

/**
 * Contracts for the admin panel (`/api/v1/admin/*`). Every route is gated by an
 * admin-only guard; a non-admin gets 403. userId still comes from the access
 * token (ADR-0009). These shapes are read-heavy platform overviews + user
 * management — never expose secrets (passwordHash, 2FA secret, tokens).
 */

// ---------------------------------------------------------------------------
// GET /admin/overview — platform-wide counters for the dashboard.
// ---------------------------------------------------------------------------

export const adminOverviewResponseSchema = z
  .object({
    users: z
      .object({
        total: z.number().int().nonnegative(),
        active: z.number().int().nonnegative(),
        deleted: z.number().int().nonnegative(),
        admins: z.number().int().nonnegative(),
        withTwoFactor: z.number().int().nonnegative(),
        newLast30Days: z.number().int().nonnegative(),
      })
      .strict(),
    content: z
      .object({
        trackedItems: z.number().int().nonnegative(),
        episodeWatches: z.number().int().nonnegative(),
        ratings: z.number().int().nonnegative(),
        lists: z.number().int().nonnegative(),
        favorites: z.number().int().nonnegative(),
      })
      .strict(),
    imports: z
      .object({
        total: z.number().int().nonnegative(),
        pending: z.number().int().nonnegative(),
        processing: z.number().int().nonnegative(),
        completed: z.number().int().nonnegative(),
        completedWithErrors: z.number().int().nonnegative(),
        failed: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export type AdminOverviewResponse = z.infer<typeof adminOverviewResponseSchema>;

// ---------------------------------------------------------------------------
// GET /admin/users — paginated user directory with per-user content counts.
// ---------------------------------------------------------------------------

export const DEFAULT_ADMIN_USERS_PAGE = 1;
export const DEFAULT_ADMIN_USERS_PAGE_SIZE = 20;
export const MAX_ADMIN_USERS_PAGE_SIZE = 100;

export const adminUsersQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    page: z.coerce.number().int().positive().default(DEFAULT_ADMIN_USERS_PAGE),
    pageSize: z.coerce.number().int().positive().max(MAX_ADMIN_USERS_PAGE_SIZE).default(DEFAULT_ADMIN_USERS_PAGE_SIZE),
  })
  .strict();

export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;

export const adminUserSchema = z
  .object({
    id: z.string().uuid(),
    email: emailSchema,
    displayName: z.string().min(1),
    isAdmin: z.boolean(),
    twoFactorEnabled: z.boolean(),
    createdAt: z.string().datetime(),
    deletedAt: z.string().datetime().nullable(),
    counts: z
      .object({
        trackedItems: z.number().int().nonnegative(),
        ratings: z.number().int().nonnegative(),
        lists: z.number().int().nonnegative(),
        favorites: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUsersResponseSchema = z
  .object({
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    totalItems: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    items: z.array(adminUserSchema),
  })
  .strict();

export type AdminUsersResponse = z.infer<typeof adminUsersResponseSchema>;

// ---------------------------------------------------------------------------
// PATCH /admin/users/:userId/admin — promote/demote (mirrors the CLI).
// ---------------------------------------------------------------------------

export const setUserAdminSchema = z.object({ isAdmin: z.boolean() }).strict();

export type SetUserAdmin = z.infer<typeof setUserAdminSchema>;

export const adminUserIdParamSchema = z.object({ userId: z.string().uuid() }).strict();

export type AdminUserIdParam = z.infer<typeof adminUserIdParamSchema>;
