/**
 * Integration/e2e tests: boot the real Nest application (HTTP layer via
 * supertest) and, once Prisma lands, hit a real Postgres via testcontainers.
 * Kept separate from unit tests so CI can run/skip them independently.
 */
const base = require('./jest.config.cjs');

module.exports = {
  ...base,
  testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
  collectCoverage: false,
};
