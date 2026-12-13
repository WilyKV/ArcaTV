import { describe, expect, it } from '@jest/globals';

import { CloudAccessPolicy } from './cloud-access-policy.js';

describe('CloudAccessPolicy', () => {
  it('grants cloud access to an admin-allowlisted email (case/whitespace-insensitive)', () => {
    const policy = new CloudAccessPolicy(['Admin@ArcaTV.test']);
    expect(policy.isCloudEnabled('  admin@arcatv.test ')).toBe(true);
  });

  it('denies cloud access to a non-admin email', () => {
    const policy = new CloudAccessPolicy(['admin@arcatv.test']);
    expect(policy.isCloudEnabled('someone@else.test')).toBe(false);
  });

  it('denies everyone when the admin list is empty (opt-in, unlike the beta allowlist)', () => {
    const policy = new CloudAccessPolicy([]);
    expect(policy.isCloudEnabled('anyone@arcatv.test')).toBe(false);
  });

  it('grants cloud access to a persisted admin (isAdmin) regardless of the allowlist', () => {
    const policy = new CloudAccessPolicy([]);
    expect(policy.isCloudEnabled('admin@arcatv.test', true)).toBe(true);
  });

  it('grants cloud access to a premium subscriber regardless of the admin list or flag', () => {
    const policy = new CloudAccessPolicy([]);
    expect(policy.isCloudEnabled('subscriber@arcatv.test', false, true)).toBe(true);
  });
});
