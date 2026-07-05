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
];
