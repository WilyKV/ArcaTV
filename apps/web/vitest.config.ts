import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.spec.tsx', 'tests/**/*.spec.ts'],
    css: true,
    // Default `vi.useFakeTimers()` (no args, as used by debounce specs) must
    // NOT fake `queueMicrotask`/`nextTick`: React's test-environment scheduler
    // and RTL's `act()` flush passive effects via a real microtask, so faking
    // it deadlocks any `await user.type(...)` under fake timers forever.
    fakeTimers: {
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
      shouldAdvanceTime: true,
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
    },
  },
});
