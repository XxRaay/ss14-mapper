import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { ss14VitePlugin } from './server/vite-plugin-ss14.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), ss14VitePlugin()],
  server: {
    port: 5174,
    host: '127.0.0.1',
    strictPort: false,
  },
  preview: {
    port: 5174,
    host: '127.0.0.1',
    strictPort: false,
  },
});
