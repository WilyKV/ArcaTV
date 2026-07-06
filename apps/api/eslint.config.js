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
    // CLI script: plain stdout logging is the point, not an oversight.
    files: ['prisma/seed.ts'],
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
];
