// configure the desktop interface build and local development server

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    watch: {
      // keep chromium profiles, local libraries and generated files out of hot reload
      ignored: [
        '**/.runtime/**',
        '**/SideQuestLibrary/**',
        '**/release/**',
        '**/test-results/**',
        '**/.tools/**',
      ],
    },
  },
  plugins: [
    react(),
    {
      name: 'authorize-vite-refresh-preamble',
      apply: 'serve',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          // authorize only the inline refresh scripts injected into the development page
          const inline = [
            ...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi),
          ];
          const hashes = inline.map(
            ([, body]) =>
              "'sha256-" + createHash('sha256').update(body).digest('base64') + "'",
          );
          // the hot reload socket is only allowed in development, never in the built app
          return html
            .replace("script-src 'self';", "script-src 'self' " + hashes.join(' ') + ';')
            .replace("connect-src 'self';", "connect-src 'self' ws://127.0.0.1:5173;");
        },
      },
    },
  ],
});
