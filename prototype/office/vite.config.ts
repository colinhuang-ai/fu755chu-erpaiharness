import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  base: '/office/',
  plugins: [react()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../shared/src', import.meta.url)) } },
  server: {
    port: 5182, fs: { allow: ['..'] },
    // Runner Claude Code (npm run runner) – chỉ nghe 127.0.0.1
    proxy: { '/office/api': { target: 'http://127.0.0.1:5190' } },
  },
});
