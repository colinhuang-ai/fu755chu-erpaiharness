import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../shared/src', import.meta.url)) } },
  server: {
    port: 5181,
    fs: { allow: ['..'] },
    // App tài xế chạy ở :5180 được proxy về /driver/ để dùng chung origin → chung localStorage, đồng bộ trực tiếp giữa hai app
    proxy: { '/driver': { target: 'http://localhost:5180', ws: true } },
  },
});
