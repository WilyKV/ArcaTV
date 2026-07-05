/**
 * Jest config for apps/api. NestJS's dependency injection relies on
 * `emitDecoratorMetadata`, which only `tsc` (via ts-jest) emits correctly —
 * esbuild-based runners (e.g. Vitest's default transform) silently drop it.
 * ts-jest also lets us run native ESM (module: NodeNext), matching the rest
 * of the monorepo, at the cost of the extra ESM boilerplate below.
 */
module.exports = {
  testEnvironment: 'node',
  rootDir: '.',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@bingelog/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { useESM: true, tsconfig: '<rootDir>/tsconfig.json' }],
  },
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts', '!src/main.ts'],
  coverageDirectory: '<rootDir>/coverage',
};
