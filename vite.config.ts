import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Two separate pages: customers never download the admin code.
export default defineConfig({
  plugins: [react()],
  build: { target: 'es2022', sourcemap: false, rollupOptions: { input: { main: resolve(__dirname, 'index.html'), admin: resolve(__dirname, 'admin.html') } } },
});
