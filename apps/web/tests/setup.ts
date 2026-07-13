import '@testing-library/jest-dom/vitest';

import { afterEach, beforeEach } from 'vitest';

import { storageModeStore } from '../src/lib/storage/storage-mode.js';

// Storage-strategy test baseline. The domain hooks route through the
// *.storage facades, which dispatch on storageModeStore. The vast majority of
// the suite mocks the cloud API clients (favorites.api, tracking.api, ...) and
// asserts the cloud path, so pin `'cloud'` before every test. Specs that
// exercise the local strategy override this in their own beforeEach; the
// afterEach reset guarantees no mode leaks across the shared singleton.
beforeEach(() => {
  storageModeStore.set('cloud', '00000000-0000-4000-8000-000000000000');
});

afterEach(() => {
  storageModeStore.clear();
});
