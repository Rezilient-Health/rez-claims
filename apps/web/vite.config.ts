import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 4311, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4310' } },
  preview: { proxy: { '/api': 'http://api:4310' } },
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        // This is a client-only SPA. Dependencies' React Server Component markers
        // have no semantics here; retain every other bundler diagnostic.
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('"use client"')) return;
        warn(warning);
      },
    },
  },
});
