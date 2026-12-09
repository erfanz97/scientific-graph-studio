import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

const pkg = (n: string) => resolve(__dirname, `../../packages/${n}/src/index.ts`);
const alias = {
  '@sgs/data-engine': pkg('data-engine'),
  '@sgs/graph-config': pkg('graph-config'),
  '@sgs/statistics-schema': pkg('statistics-schema'),
  '@sgs/project-manager': pkg('project-manager'),
  '@': resolve(__dirname, 'src'),
};

// Main and preload are fully bundled (no runtime node_modules are shipped), so the
// installer contains only out/** plus the R engine resources.
export default defineConfig({
  main: {
    resolve: { alias },
    build: { outDir: 'out/main', rollupOptions: { input: resolve(__dirname, 'electron/main.ts'), external: ['electron'], output: { entryFileNames: 'index.js' } } },
  },
  preload: {
    resolve: { alias },
    build: { outDir: 'out/preload', rollupOptions: { input: resolve(__dirname, 'electron/preload.ts'), external: ['electron'], output: { format: 'cjs', entryFileNames: '[name].js' } } },
  },
  renderer: {
    root: resolve(__dirname, 'src'),
    resolve: { alias },
    plugins: [react(), tailwindcss()],
    build: { outDir: 'out/renderer', rollupOptions: { input: resolve(__dirname, 'src/index.html') } },
  },
});
