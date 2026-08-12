import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  // Vite replaces %VITE_SITE_URL% in index.html with this value (used for
  // canonical links, Open Graph and JSON-LD). Override via .env.
  process.env.VITE_SITE_URL = process.env.VITE_SITE_URL || 'https://webwaale.in';

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        // Forward API calls to the Express backend during development.
        '/api': {
          target: 'http://localhost:4000',
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      // Keep build warnings visible but non-fatal.
      reportCompressedSize: false,
      rollupOptions: {
        output: {
          manualChunks: undefined,
        },
      },
    },
  };
});
