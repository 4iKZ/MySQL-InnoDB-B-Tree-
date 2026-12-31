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
          if (normalized.includes('commonjsHelpers')) {
            return 'react-vendor';
          }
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
          if (
            /\/node_modules\/(react-markdown|remark-[^/]+|rehype-[^/]+|unified|mdast-[^/]+|micromark([^/]+)?|hast-[^/]+|vfile([^/]+)?|unist-[^/]+|bail|trough|ccount|character-[^/]+|comma-separated-tokens|decode-named-character-reference|devlop|escape-string-regexp|estree-[^/]+|extend|html-url-attributes|inline-style-parser|is-[^/]+|longest-streak|markdown-table|parse-entities|property-information|space-separated-tokens|stringify-entities|style-to-js|style-to-object|trim-lines|zwitch)\//.test(
              normalized
            )
          ) {
            return 'markdown-vendor';
          }
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'node',
    setupFiles: [],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
});
