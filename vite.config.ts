import path from 'path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  server: {
    port: 3000,
    host: '127.0.0.1',
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (!normalized.includes('/node_modules/')) return;
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalized)) {
            return 'react-vendor';
          }
          if (/\/node_modules\/d3(-[^/]+)?\//.test(normalized)) {
            return 'd3-vendor';
          }
          if (/\/node_modules\/lucide-react\//.test(normalized)) {
            return 'icons-vendor';
          }
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'node',
    setupFiles: [],
  },
});
