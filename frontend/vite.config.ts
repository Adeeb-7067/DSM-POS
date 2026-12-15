import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('../source-of-truth/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 3847,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3848', changeOrigin: true },
    },
  },
});
