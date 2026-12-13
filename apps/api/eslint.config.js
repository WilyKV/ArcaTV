import rootConfig from '../../eslint.config.js';

/** @type {import('eslint').Linter.Config[]} */
export default [
  ...rootConfig,
  {
    files: ['**/*.ts'],
    rules: {
      // NestJS decorators commonly annotate parameterless/empty classes and
      // injected-but-unused constructor params (e.g. guards); keep this a warning.
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },
  {
    // CLI scripts: plain stdout logging is the point, not an oversight.
    files: ['prisma/seed.ts', 'src/scripts/**/*.ts'],
    rules: {
      'no-console': 'off',
    },
  },
  {
    // These specs pass class-prototype method references (e.g.
    // `SomeController.prototype.someHandler`) as plain VALUES to
    // `Reflector.get`/`getAllAndOverride` — read as metadata keys, never
    // invoked unbound — which `unbound-method` cannot distinguish from an
    // actually risky detached `this` call.
    files: ['src/common/auth/*.spec.ts', '**/*.skip-throttle.spec.ts'],
    rules: {
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    // Same false positive, different shape: this spec passes a
    // `jest.Mocked<CatalogTargetLocatorPort>` method (e.g.
    // `catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode`) as a plain
    // VALUE to `expect(...).toHaveBeenCalledWith`/`toHaveBeenCalled` — a
    // jest mock function has no `this` semantics, but `unbound-method`
    // cannot tell that apart from a real detached instance-method call.
    files: ['src/import/infrastructure/catalog-episode-locator.adapter.spec.ts'],
    rules: {
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    // First use of `jest.spyOn` in this repo (every other spec only uses
    // `jest.fn`). `ReturnType<typeof jest.spyOn>` resolves to an untyped
    // overload, so `errorSpy.mockRestore()`/`errorSpy.mock.calls` read as
    // `any` — a jest-typing limitation, not an unsafe access in this file's
    // own code. Also casts `Pick<Port, '...'>`-shaped mocks through
    // `unknown` to the FULL port/use-case type (deliberately broader than
    // the `Pick<...>` the constructor actually declares), which
    // `no-unnecessary-type-assertion` flags as redundant relative to the
    // narrower parameter type — a false positive tied to this spec's own
    // (harmless) over-casting, not a production code issue.
    files: ['src/import/interface/import-job.scheduler.spec.ts'],
    rules: {
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },
];
