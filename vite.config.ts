import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { ss14VitePlugin } from './server/vite-plugin-ss14.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), ss14VitePlugin()],
  server: {
    port: 5174,
    host: true,
    strictPort: false,
  },
});
