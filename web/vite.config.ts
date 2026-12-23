import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.API_PORT ?? '3060';

// `vite build --mode app` builds the copy packed into the Android app (served at https://localhost/).
export default defineConfig(({ mode }) => ({
  // Where the build's files are. The vault's page itself can be elsewhere: see VAULT_PATH in server/src/config.js.
  base: mode === 'app' ? '/' : '/app/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': `http://127.0.0.1:${apiPort}`,
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    outDir: mode === 'app' ? 'dist-app' : 'dist',
    // Fonts stay files: the page's security policy (font-src 'self') blocks fonts inlined as data: URLs.
    assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/i.test(file) ? false : undefined),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
