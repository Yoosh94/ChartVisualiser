// Runs the importer's app-side end-to-end tests (*.e2e.test.ts next to this file) with the app's own
// test setup. Not part of `npm test`: they need the scratch server that run_e2e.py starts.
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../../..');   // backtester/

export default defineConfig({
  root,
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: [path.join(root, 'src/test/setup.ts')],
    include: [`${path.relative(root, here).replace(/\\/g, '/')}/*.e2e.test.ts`],
    css: false,
    fileParallelism: false,   // every file talks to the same scratch server
  },
});
