import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: 'src/web',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../../dist/web', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:7777', changeOrigin: false },
      '/preview': 'http://localhost:7777',
      '/apps': 'http://localhost:7777',
      '/s/': 'http://localhost:7777',
    },
  },
});
