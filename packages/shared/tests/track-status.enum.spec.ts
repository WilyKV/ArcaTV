import { describe, expect, it } from 'vitest';

import { TrackStatus, trackStatusSchema } from '../src/enums/track-status.enum.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `PAUSED` was just added to `TrackStatus` (see that file's own doc comment)
 * as part of the `tracking` module's RED-phase test suite. This spec is
 * already GREEN against `packages/shared` alone (the enum + Zod schema are
 * real, not stubs) — but every test elsewhere in this repo that persists a
 * `PAUSED` `TrackedItem` through a real Postgres (apps/api/test/tracking-
 * http.e2e-spec.ts, apps/api/test/tracking.integration-spec.ts) stays RED
 * until a new Prisma migration adds `PAUSED` to the `track_status` Postgres
 * enum. See track-status.enum.ts's doc comment for the exact migration
 * command.
 * ============================================================================
 */
describe('trackStatusSchema', () => {
  it.each(Object.values(TrackStatus))('accepts the "%s" member', (value) => {
    expect(trackStatusSchema.safeParse(value).success).toBe(true);
  });

  it('rejects a status that is not part of the track status contract', () => {
    expect(trackStatusSchema.safeParse('ARCHIVED').success).toBe(false);
  });

  it('rejects a lowercase variant of a valid status (case-sensitive)', () => {
    expect(trackStatusSchema.safeParse('watching').success).toBe(false);
  });

  it('exposes exactly the five documented members, including PAUSED', () => {
    expect(Object.values(TrackStatus).sort()).toEqual(
      ['COMPLETED', 'DROPPED', 'PAUSED', 'PLANNED', 'WATCHING'].sort(),
    );
  });

  it('includes PAUSED specifically (the member added for the tracking module)', () => {
    expect(TrackStatus.PAUSED).toBe('PAUSED');
    expect(trackStatusSchema.safeParse('PAUSED').success).toBe(true);
  });
});
