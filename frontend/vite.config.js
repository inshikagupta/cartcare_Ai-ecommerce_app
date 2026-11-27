import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the Vite server proxies /api to Express, so the browser sees
// ONE origin. That keeps the HttpOnly auth cookie same-site (SameSite=Strict
// works) and avoids CORS issues. nginx does the same job in Docker.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:4000',
        changeOrigin: false,
      },
    },
  },
});
