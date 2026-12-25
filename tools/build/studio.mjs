#!/usr/bin/env node
// Builds the studio into apps/studio/dist, with the licences of everything that it ships.
//   node tools/build/studio.mjs [--out <dir>]
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, at } from './files.mjs';
import { notices } from './notices.mjs';

const root = at('apps/studio');
const { build } = await import(pathToFileURL(createRequire(join(root, 'package.json')).resolve('vite/package.json')).href.replace(/package\.json$/, 'dist/node/index.js'));
const { page, worker } = notices();
const { out } = args();
try {
  await build({
    root,
    configFile: join(root, 'vite.config.ts'),
    plugins: [page],
    worker: { plugins: () => [worker] },
    build: typeof out === 'string' ? { outDir: resolve(out), emptyOutDir: true } : {},
  });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
