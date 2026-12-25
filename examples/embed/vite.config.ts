import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  publicDir: fileURLToPath(new URL('../../packages/scene-kit/assets', import.meta.url)),
  server: { port: Number(process.env.PORT ?? 5190), strictPort: true, hmr: process.env.HMR === 'off' ? false : undefined, fs: { allow: ['../..'] } },
  resolve: { dedupe: ['react', 'react-dom', 'three'] },
});
