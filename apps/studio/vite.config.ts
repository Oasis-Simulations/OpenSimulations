import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const TYPES: Record<string, string> = { '.json': 'application/json' };

/** Folders outside this app that the page reads by URL: the same paths in dev and in the build. */
function serveFolders(folders: { url: string; dir: string; keep: RegExp }[]): Plugin {
  const find = (path: string) => {
    for (const f of folders) {
      if (!path.startsWith(f.url)) continue;
      const file = normalize(join(f.dir, decodeURIComponent(path.slice(f.url.length))));
      if (file.startsWith(f.dir + sep) && f.keep.test(file) && existsSync(file) && statSync(file).isFile()) return file;
    }
    return null;
  };
  return {
    name: 'openline3d-serve-folders',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = find((req.url ?? '').split('?')[0]!);
        if (!file) return next();
        res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const f of folders)
        for (const name of readdirSync(f.dir))
          if (f.keep.test(name)) this.emitFile({ type: 'asset', fileName: `${f.url.slice(1)}${name}`, source: readFileSync(join(f.dir, name)) });
    },
  };
}

export default defineConfig({
  // relative, so the build works in any folder of a web server
  base: './',
  plugins: [
    react(),
    serveFolders([
      { url: '/samples/files/', dir: here('../../samples/files'), keep: /\.(ifc|pdf|dxf|csv)$/ },
      { url: '/samples/', dir: here('../../samples'), keep: /\.json$/ },
    ]),
  ],
  publicDir: here('../../packages/scene-kit/assets'),
  server: { port: Number(process.env.PORT ?? 5173), strictPort: true, fs: { allow: ['../..'] } },
  preview: { port: Number(process.env.PORT ?? 5173), strictPort: true },
  resolve: { dedupe: ['react', 'react-dom', 'three', '@react-three/fiber', '@react-three/drei', 'zustand'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
});
