import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dist-server', 'coverage', 'playwright-report', 'test-results', 'dist-e2e-account', 'src-tauri/target', 'src-tauri/gen'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='Math'][property.name='random']",
          message: 'Simulations must be deterministic. Use the seeded RNG in src/domain/core/random.ts.',
        },
      ],
    },
  },
  {
    files: ['src/features/**/*.{ts,tsx}', 'src/ui/**/*.{ts,tsx}', 'src/app/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'], // tests may inspect ledger state to verify what the UI posted
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/domain/ledger/ledger', '@/domain/ledger/processor'],
              message: 'UI code must not post to the ledger directly. Use the SimulationApi via the store hooks.',
            },
          ],
        },
      ],
    },
  },
  {
    // Domain and service code must also run on a server (docs/technical/BACKEND-DECISION.md):
    // no browser globals. Storage goes through the StateRepository in src/data.
    files: ['src/domain/**/*.ts', 'src/services/**/*.ts', 'src/data/repository.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'location', 'history', 'indexedDB'].map((name) => ({
          name,
          message: 'Domain and service code must run on a server too. Pass browser capabilities in from src/app or src/data.',
        })),
      ],
      // Platform adapters (src/platform) are for the app's edge: screens and start-up. The financial
      // rules must not depend on which device runs them (docs/architecture/ios-platform-architecture.md).
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@/platform/*', '@/app/*', '@/features/*', '@/ui/*'], message: 'Domain and service code must not depend on the platform or the UI.' }] },
      ],
    },
  },
  {
    // The API server runs on Node, not in a browser.
    files: ['server/**/*.ts', 'vite.server.config.ts', 'vitest.server.config.ts'],
    languageOptions: { globals: globals.node },
  },
);
