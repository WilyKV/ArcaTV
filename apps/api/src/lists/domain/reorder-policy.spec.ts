import { describe, expect, it } from '@jest/globals';

import { computeReorderPlan } from './reorder-policy.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure, dependency-free policy (zero I/O — mirrors
 * apps/api/src/tracking/domain/next-episode-policy.ts /
 * progress-policy.ts's style) computing the position-rewrite PLAN for
 * `POST /api/v1/lists/:listId/reorder`. `ReorderListItemsUseCase` calls this
 * to validate the client-submitted `orderedItemIds` against the list's
 * CURRENT item ids before ever touching the database, then passes the
 * resulting `plan` to `PrismaListsRepository.reorder(listId, plan)`, which
 * applies it inside a single `$transaction` (see
 * reorder-list-items.use-case.spec.ts and lists.integration-spec.ts).
 *
 * Expected contract:
 *
 *   export type ReorderPlanResult =
 *     | { status: 'ok'; plan: Array<{ itemId: string; position: number }> }
 *     | { status: 'unknown_item_id'; itemId: string }
 *     | { status: 'invalid_set'; reason: 'missing_items' | 'duplicate_item_id' };
 *
 *   export function computeReorderPlan(
 *     existingItemIds: string[],
 *     orderedItemIds: string[],
 *   ): ReorderPlanResult;
 *
 * Rules:
 *   - `orderedItemIds` must be EXACTLY a permutation of `existingItemIds` —
 *     same members, each exactly once, in any client-chosen order.
 *   - Any id in `orderedItemIds` NOT present in `existingItemIds` -> foreign
 *     to this list (whether it belongs to another list entirely, or never
 *     existed) -> `{ status: 'unknown_item_id', itemId }` — the USE CASE maps
 *     this to `ListItemNotFoundError` (404), same anti-enumeration posture as
 *     everywhere else in this module.
 *   - A duplicate id WITHIN `orderedItemIds` itself -> `{ status:
 *     'invalid_set', reason: 'duplicate_item_id' }` — the use case maps this
 *     to `ListReorderInvalidError` (400): this is a malformed REQUEST, not an
 *     ownership/existence question.
 *   - `orderedItemIds` omitting one or more of `existingItemIds` (even
 *     without any unknown/duplicate id) -> `{ status: 'invalid_set', reason:
 *     'missing_items' }` (400) — the client must submit the COMPLETE set, a
 *     partial reorder is not supported.
 *   - On success, `plan` assigns `position` 0..n-1 in EXACTLY the order given
 *     by `orderedItemIds` (the client's chosen order wins verbatim — this
 *     function does not itself re-sort).
 * ============================================================================
 */

const ITEM_A = 'item-a';
const ITEM_B = 'item-b';
const ITEM_C = 'item-c';
const FOREIGN_ITEM = 'item-foreign';

describe('computeReorderPlan', () => {
  it('assigns positions 0..n-1 in the exact order submitted by the client', () => {
    const result = computeReorderPlan([ITEM_A, ITEM_B, ITEM_C], [ITEM_C, ITEM_A, ITEM_B]);

    expect(result).toEqual({
      status: 'ok',
      plan: [
        { itemId: ITEM_C, position: 0 },
        { itemId: ITEM_A, position: 1 },
        { itemId: ITEM_B, position: 2 },
      ],
    });
  });

  it('accepts the identity order (already-sorted resubmission) as a valid no-op plan', () => {
    const result = computeReorderPlan([ITEM_A, ITEM_B], [ITEM_A, ITEM_B]);

    expect(result).toEqual({
      status: 'ok',
      plan: [
        { itemId: ITEM_A, position: 0 },
        { itemId: ITEM_B, position: 1 },
      ],
    });
  });

  it('accepts a single-item list', () => {
    const result = computeReorderPlan([ITEM_A], [ITEM_A]);

    expect(result).toEqual({ status: 'ok', plan: [{ itemId: ITEM_A, position: 0 }] });
  });

  it('reports unknown_item_id when orderedItemIds contains an id foreign to this list', () => {
    const result = computeReorderPlan([ITEM_A, ITEM_B], [ITEM_A, ITEM_B, FOREIGN_ITEM]);

    expect(result).toEqual({ status: 'unknown_item_id', itemId: FOREIGN_ITEM });
  });

  it('reports unknown_item_id even when the foreign id fully replaces a real one (same count)', () => {
    const result = computeReorderPlan([ITEM_A, ITEM_B], [ITEM_A, FOREIGN_ITEM]);

    expect(result).toEqual({ status: 'unknown_item_id', itemId: FOREIGN_ITEM });
  });

  it('reports invalid_set/duplicate_item_id when orderedItemIds repeats the same id', () => {
    const result = computeReorderPlan([ITEM_A, ITEM_B], [ITEM_A, ITEM_A]);

    expect(result).toEqual({ status: 'invalid_set', reason: 'duplicate_item_id' });
  });

  it('reports invalid_set/missing_items when orderedItemIds omits an existing item', () => {
    const result = computeReorderPlan([ITEM_A, ITEM_B, ITEM_C], [ITEM_A, ITEM_B]);

    expect(result).toEqual({ status: 'invalid_set', reason: 'missing_items' });
  });

  it('treats an empty list with an empty submission as a trivially valid empty plan', () => {
    const result = computeReorderPlan([], []);

    expect(result).toEqual({ status: 'ok', plan: [] });
  });
});
