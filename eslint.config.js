// Shared ESLint flat config (root). Each workspace (apps/*, packages/*)
// extends this base and adds its own environment-specific rules
// (e.g. React rules in apps/web, Nest decorators in apps/api).
import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/node_modules/**',
      '**/generated/**',
      '**/dev-dist/**',
      // Vendored third-party avataaars SVG library (kept verbatim, React-19 shimmed).
      '**/features/gamification/avataaars/**',
      // CommonJS test-runner config files (not part of any package's TS project).
      '**/jest.config.cjs',
      '**/jest.integration.config.cjs',
    ],
  },
  js.configs.recommended,
  // Root-level plain JS config files (eslint.config.js, commitlint.config.js, ...) are not
  // part of any package's tsconfig — lint them without type-aware rules.
  {
    files: ['**/*.js'],
    languageOptions: {
      sourceType: 'module',
    },
  },
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ['**/*.{ts,tsx}'],
  })),
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  eslintConfigPrettier,
];
