import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const sharedRules = {
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-irregular-whitespace': [
    'error',
    { skipStrings: true, skipTemplates: true, skipJSXText: true, skipComments: false },
  ],
  'no-unused-vars': 'off',
  '@typescript-eslint/no-unused-vars': [
    'error',
    { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
  ],
}

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/storybook-static/**',
      '**/.wrangler/**',
      '.playwright-mcp/**',
      'tmp/**',
      'guidebook/**',
      'archive/**',
      'data/**',
      'web/project.inlang/**',
      'web/src/paraglide/**',
      'web/src/routeTree.gen.ts',
      'web/.vercel/**',
      'pnpm-lock.yaml',
      'web/pnpm-lock.yaml',
      'package-lock.json',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['web/service-worker.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ['**/*.mjs', 'scripts/**/*.ts', 'scripts/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      // The Playwright checks run in Node but their page.evaluate callbacks
      // execute in the browser, so both global sets are valid in these files.
      globals: { ...globals.node, ...globals.browser },
    },
    rules: sharedRules,
  },
  {
    files: [
      'web/src/**/*.{ts,tsx}',
      'web/.storybook/**/*.{ts,tsx}',
      'web/vite.config.ts',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.es2022 },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...sharedRules,
      // The app predates the React Compiler lint preset. Keep the two hook
      // correctness rules; the compiler-only rules are opt-in because they
      // would require rewriting the existing data-loading effects.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: [
      'web/src/server/**/*.ts',
      'web/vite.config.ts',
      'web/.storybook/main.ts',
      'web/.storybook/vite.config.ts',
      'eslint.config.mjs',
    ],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
)
