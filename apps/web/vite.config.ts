import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.WIMS_API ?? 'http://localhost:7430';
export default defineConfig({
  plugins: [react()],
  server: {
    port: 7431,
    host: true,
    strictPort: true,
    allowedHosts: true,
    proxy: { '/api': { target: api, changeOrigin: false }, '/health': api },
  },
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
});
