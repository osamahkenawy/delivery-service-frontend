import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        entryFileNames: `assets/[name]-[hash]-${Date.now()}.js`,
        chunkFileNames: `assets/[name]-[hash]-${Date.now()}.js`,
        assetFileNames: `assets/[name]-[hash]-${Date.now()}[extname]`,
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api/': {
        target: 'https://api.traseallo.com',
        changeOrigin: true,
        secure: true,
      },
      '/uploads': {
        target: 'https://api.traseallo.com',
        changeOrigin: true,
        secure: true,
      },
      '/socket.io': {
        target: 'https://api.traseallo.com',
        changeOrigin: true,
        secure: true,
        ws: true,
      }
    }
  }
});


