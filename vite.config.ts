import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The client lives in client/; the build goes to dist/ at the project root.
// base './' keeps every asset path relative, so the build works on any static host.
export default defineConfig({
  root: 'client',
  base: './',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2020', assetsInlineLimit: 8192 },
  server: { port: 5173 },
});
