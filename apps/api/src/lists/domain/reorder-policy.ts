/**
 * Pure, dependency-free policy (zero I/O — mirrors
 * apps/api/src/tracking/domain/next-episode-policy.ts /
 * progress-policy.ts's style) computing the position-rewrite PLAN for
 * `POST /api/v1/lists/:listId/reorder`. `ReorderListItemsUseCase` calls this
 * to validate the client-submitted `orderedItemIds` against the list's
 * CURRENT item ids before ever touching the database, then passes the
 * resulting `plan` to `PrismaListsRepository.reorder(listId, plan)`, which
 * applies it inside a single `$transaction`.
 *
 * Rules:
 *   - `orderedItemIds` must be EXACTLY a permutation of `existingItemIds` —
 *     same members, each exactly once, in any client-chosen order.
 *   - Any id in `orderedItemIds` NOT present in `existingItemIds` -> foreign
 *     to this list -> `{ status: 'unknown_item_id', itemId }`.
 *   - A duplicate id WITHIN `orderedItemIds` itself -> `{ status:
 *     'invalid_set', reason: 'duplicate_item_id' }`.
 *   - `orderedItemIds` omitting one or more of `existingItemIds` -> `{
 *     status: 'invalid_set', reason: 'missing_items' }`.
 *   - On success, `plan` assigns `position` 0..n-1 in EXACTLY the order
 *     given by `orderedItemIds`.
 */

export type ReorderPlanResult =
  | { status: 'ok'; plan: Array<{ itemId: string; position: number }> }
  | { status: 'unknown_item_id'; itemId: string }
  | { status: 'invalid_set'; reason: 'missing_items' | 'duplicate_item_id' };

export function computeReorderPlan(existingItemIds: string[], orderedItemIds: string[]): ReorderPlanResult {
  const existingIds = new Set(existingItemIds);
  const seen = new Set<string>();

  for (const itemId of orderedItemIds) {
    if (!existingIds.has(itemId)) {
      return { status: 'unknown_item_id', itemId };
    }
    if (seen.has(itemId)) {
      return { status: 'invalid_set', reason: 'duplicate_item_id' };
    }
    seen.add(itemId);
  }

  if (seen.size !== existingIds.size) {
    return { status: 'invalid_set', reason: 'missing_items' };
  }

  return {
    status: 'ok',
    plan: orderedItemIds.map((itemId, position) => ({ itemId, position })),
  };
}
