import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/out/**', '**/release/**', '**/dist/**', '**/tests/output/**', '**/electron.vite.config.*.mjs', 'vendor/**'] },
  { ...eslint.configs.recommended, files: ['**/*.{js,mjs,cjs}'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
);
