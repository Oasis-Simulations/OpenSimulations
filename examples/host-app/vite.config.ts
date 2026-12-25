import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // the surfaces of the room. In your own product copy this folder to your public files: see docs/EMBED.md
  publicDir: fileURLToPath(new URL('../../packages/scene-kit/assets', import.meta.url)),
  server: { port: Number(process.env.PORT ?? 5191), strictPort: true, fs: { allow: ['../..'] } },
  // only inside this repository, where the packages are source files with a node_modules of their own
  resolve: { dedupe: ['react', 'react-dom', 'three', '@react-three/fiber'] },
});
