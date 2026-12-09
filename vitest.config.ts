import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

const pkg = (n: string) => resolve(__dirname, `packages/${n}/src/index.ts`);

export default defineConfig({
  resolve: {
    alias: {
      '@sgs/data-engine': pkg('data-engine'),
      '@sgs/graph-config': pkg('graph-config'),
      '@sgs/statistics-schema': pkg('statistics-schema'),
      '@sgs/project-manager': pkg('project-manager'),
    },
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'apps/desktop/tests/**/*.test.ts'],
    environment: 'node',
  },
});
