import { z } from 'zod';

import { tmdbIdSchema } from './catalog.contract.js';
import { listCoverImageSchema, listDurationSchema, listItemMediaTypeSchema, listSeasonNumberSchema, MAX_LIST_DESCRIPTION_LENGTH, MAX_LIST_NAME_LENGTH } from './lists.contract.js';

export const MAX_SHARED_MARATHON_ITEMS = 500;
export const marathonShareIdSchema = z.string().uuid();
const sharedNameSchema = z.string().trim().min(1).max(MAX_LIST_NAME_LENGTH);
const sharedDescriptionSchema = z.string().trim().max(MAX_LIST_DESCRIPTION_LENGTH).nullable();

const shareTargetSchema = z.object({
  mediaType: listItemMediaTypeSchema,
  tmdbId: tmdbIdSchema,
  seasonNumber: listSeasonNumberSchema.optional(),
}).strict();

export type MarathonShareTarget = z.infer<typeof shareTargetSchema>;

export const sharedPosterPathSchema = z.string().regex(/^\/[a-z\d_-]{1,200}\.(?:jpe?g|png|webp)$/iu);

const sharedViewingCountSchema = z.number().int().nonnegative().max(2_147_483_647);
const sharedViewingSchema = z.object({
  totalUnits: sharedViewingCountSchema,
  watchedUnits: sharedViewingCountSchema,
}).strict().refine(({ watchedUnits, totalUnits }) => watchedUnits <= totalUnits);

const sharedOwnerProgressSchema = z.array(sharedViewingSchema.nullable()).max(MAX_SHARED_MARATHON_ITEMS);
export type SharedMarathonViewing = z.infer<typeof sharedViewingSchema>;

const sharedItemSchema = shareTargetSchema.extend({
  title: z.string().min(1).max(512),
  posterPath: sharedPosterPathSchema.optional(),
});

export const sharedMarathonSchema = z.object({
  name: sharedNameSchema,
  description: sharedDescriptionSchema,
  coverImage: listCoverImageSchema.optional(),
  duration: listDurationSchema,
  items: z.array(sharedItemSchema).max(MAX_SHARED_MARATHON_ITEMS),
  ownerProgress: sharedOwnerProgressSchema.optional(),
}).strict().refine(({ items, ownerProgress }) => ownerProgress === undefined || ownerProgress.length === items.length);

export type SharedMarathon = z.infer<typeof sharedMarathonSchema>;

export const publishMarathonShareSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('cloud'), includeCover: z.boolean().optional(), includeProgress: z.boolean().optional() }).strict(),
  z.object({
    source: z.literal('local'),
    name: sharedNameSchema,
    description: sharedDescriptionSchema,
    coverImage: listCoverImageSchema.optional(),
    items: z.array(shareTargetSchema).max(MAX_SHARED_MARATHON_ITEMS),
    ownerProgress: sharedOwnerProgressSchema.optional(),
  }).strict().refine(({ items, ownerProgress }) => ownerProgress === undefined || ownerProgress.length === items.length),
]);

export type PublishMarathonShare = z.infer<typeof publishMarathonShareSchema>;
export const marathonShareStatusSchema = z.object({
  shareId: marathonShareIdSchema.nullable(),
  includesCover: z.boolean().optional(),
  includesProgress: z.boolean().optional(),
}).strict();
export type MarathonShareStatus = z.infer<typeof marathonShareStatusSchema>;
export const marathonShareCopySchema = z.object({ listId: z.string().uuid() }).strict();

/** Keeps the original name if available and never overwrites an unrelated list. */
export function availableMarathonCopyName(name: string, names: readonly string[]): string {
  const taken = new Set(names.map((value) => value.toLowerCase()));
  let candidate = name;
  for (let number = 2; taken.has(candidate.toLowerCase()); number++) {
    const suffix = ` (${number})`;
    candidate = name.slice(0, MAX_LIST_NAME_LENGTH - suffix.length).trimEnd() + suffix;
  }
  return candidate;
}
