#!/usr/bin/env node
// Builds the packages for people outside this repository: JavaScript, types, styles and textures.
//   node tools/build/packages.mjs                 every package, into packages/<name>/dist
//   node tools/build/packages.mjs viewer          this package and the ones it needs
//   node tools/build/packages.mjs --pack <dir>    build, then write one .tgz per package. Nothing is published.
//                                                 pnpm-overrides.yaml beside them is what an app with pnpm needs
//
// It is `tsc` file by file, not a bundle: the reader of a stack trace finds the file, `sideEffects`
// keeps working, and the workers and the lazy parts stay files of their own. Two things are added:
// tsc leaves `./unit` in an import as it is, and only bundlers guess the ending, so every relative
// import gets its real file name; and files that are not TypeScript are copied.
//
// Inside the repository everybody works from the source: `exports` points to src, and
// `publishConfig` puts dist in its place when pnpm packs.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { args, at, readJson, walk } from './files.mjs';

const SCOPE = '@openline3d/';
const dir = (name) => at('packages', name);
export const packageNames = () => readdirSync(at('packages')).filter((n) => existsSync(join(dir(n), 'package.json')));
const needs = (name) =>
  Object.keys(readJson(join(dir(name), 'package.json')).dependencies ?? {})
    .filter((d) => d.startsWith(SCOPE))
    .map((d) => d.slice(SCOPE.length));

/** The packages in an order in which each comes after what it needs. */
export function inOrder(wanted) {
  const out = [];
  const visit = (name, path) => {
    if (path.includes(name)) throw new Error(`These packages need each other: ${[...path, name].join(', ')}`);
    if (out.includes(name)) return;
    for (const n of needs(name)) visit(n, [...path, name]);
    out.push(name);
  };
  for (const n of wanted) visit(n, []);
  return out;
}

/** The emitted file that a relative import means, as a path from the importing file, or null. */
function emitted(from, spec) {
  const target = resolve(dirname(from), spec.replace(/\.tsx?$/, ''));
  for (const f of [target, `${target}.js`, join(target, 'index.js')])
    if (existsSync(f) && statSync(f).isFile()) {
      const path = relative(dirname(from), f).replaceAll('\\', '/');
      return path.startsWith('.') ? path : `./${path}`;
    }
  return null;
}

/** Gives every relative import its ending. Returns the new text. */
export function withEndings(file, text) {
  const found = ts.preProcessFile(text, true, true).importedFiles.map((i) => ({ at: i.pos, spec: i.fileName }));
  // workers and files beside the code: new URL('./ifc-worker.ts', import.meta.url)
  for (const m of text.matchAll(/new URL\(\s*(['"])(\.[^'"]+)\1\s*,\s*import\.meta\.url/g)) found.push({ at: m.index + m[0].indexOf(m[1]), spec: m[2] });
  let out = text;
  for (const { at: pos, spec } of found.sort((a, b) => b.at - a.at)) {
    if (!spec.startsWith('.')) continue;
    const real = emitted(file, spec);
    if (!real) throw new Error(`${file}: nothing was built for ${spec}`);
    const start = text.indexOf(spec, pos);
    out = out.slice(0, start) + real + out.slice(start + spec.length);
  }
  return out;
}

/** Paths that differ from an earlier one only in upper and lower case, whatever their ending. */
export function sameButCase(files) {
  const seen = new Map();
  return files.filter((f) => {
    const key = f.replace(/\.tsx?$/, '').toLowerCase();
    if (seen.has(key)) return true;
    seen.set(key, f);
    return false;
  });
}

function compile(name) {
  const root = dir(name);
  const src = join(root, 'src');
  const dist = join(root, 'dist');
  rmSync(dist, { recursive: true, force: true });
  const base = ts.parseJsonConfigFileContent(readJson(at('tsconfig.base.json')), ts.sys, root).options;
  // the types of the packages before this one, as a stranger will see them
  const paths = {};
  for (const n of packageNames()) {
    const { publishConfig } = readJson(join(dir(n), 'package.json'));
    for (const [entry, to] of Object.entries(publishConfig.exports)) if (to.types) paths[SCOPE + n + entry.slice(1)] = [join(dir(n), to.types)];
  }
  const files = walk(src, (f) => /\.tsx?$/.test(f) && !/\.(test|d)\.tsx?$/.test(f));
  const twins = sameButCase(files);
  if (twins.length)
    throw new Error(`packages/${name}: these files differ only in upper and lower case, and are one file on macOS, on Windows and for esbuild: ${twins.join(', ')}`);
  const program = ts.createProgram(files, {
    ...base,
    noEmit: false,
    declaration: true,
    rewriteRelativeImportExtensions: true,
    noEmitOnError: true,
    rootDir: src,
    outDir: dist,
    paths,
  });
  const { diagnostics } = program.emit();
  const faults = [...ts.getPreEmitDiagnostics(program), ...diagnostics];
  if (faults.length) throw new Error(ts.formatDiagnostics(faults.slice(0, 20), { getCanonicalFileName: (f) => f, getCurrentDirectory: () => at('.'), getNewLine: () => '\n' }));

  for (const f of walk(src, (f) => !/\.tsx?$/.test(f))) {
    const to = join(dist, relative(src, f));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(f, to);
  }
  const built = walk(dist, (f) => extname(f) === '.js' || f.endsWith('.d.ts'));
  for (const f of built) writeFileSync(f, withEndings(f, readFileSync(f, 'utf8')));
  return built.length;
}

/** Every file that the published `exports` name is there. A pattern must match at least one file. */
export function missingEntries(name) {
  const root = dir(name);
  const p = readJson(join(root, 'package.json')).publishConfig;
  const targets = [p.main, p.types, ...Object.values(p.exports).flatMap((x) => (typeof x === 'string' ? [x] : Object.values(x)))];
  return [...new Set(targets)].filter((t) => {
    if (!t.includes('*')) return !existsSync(join(root, t));
    const [before, after] = t.split('*');
    const folder = join(root, before);
    return !existsSync(folder) || !walk(folder, (f) => f.endsWith(after)).length;
  });
}

export function build(wanted = packageNames()) {
  for (const name of inOrder(wanted)) {
    const t = Date.now();
    const files = compile(name);
    const missing = missingEntries(name);
    if (missing.length) throw new Error(`${SCOPE}${name} names files that were not built: ${missing.join(', ')}`);
    console.log(`${(SCOPE + name).padEnd(24)} ${String(files).padStart(4)} files, ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
}

/** Builds and packs every package. Returns the tarballs by package name. */
export function pack(to) {
  build();
  mkdirSync(to, { recursive: true });
  const out = {};
  for (const name of packageNames()) {
    // the build is fresh; without this the prepack script would do it again for each package
    const r = spawnSync('pnpm', ['pack', '--pack-destination', to, '--json'], { cwd: dir(name), encoding: 'utf8', env: { ...process.env, OPENLINE_BUILT: '1' } });
    if (r.status) throw new Error(`pnpm pack in packages/${name} failed:\n${r.stdout}${r.stderr}`);
    const { filename } = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
    out[SCOPE + name] = join(to, basename(filename));
  }
  writeFileSync(join(to, 'pnpm-overrides.yaml'), overridesOf(out, `./${basename(to)}`));
  return out;
}

/**
 * The packages name each other by version, and that version is in no registry. npm takes the files that it was
 * given; pnpm asks the registry, unless pnpm-workspace.yaml of the app says where each one lies.
 */
export const overridesOf = (tarballs, folder) =>
  `overrides:\n${Object.entries(tarballs)
    .map(([n, f]) => `  '${n}': ${JSON.stringify(`file:${folder}/${basename(f)}`)}`)
    .join('\n')}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && !process.env.OPENLINE_BUILT) {
  const a = args();
  const unknown = a._.filter((n) => !packageNames().includes(n));
  try {
    if (unknown.length) throw new Error(`There is no package called ${unknown.join(', ')}. Packages: ${packageNames().join(', ')}`);
    if (typeof a.pack === 'string')
      for (const [name, file] of Object.entries(pack(resolve(a.pack)))) console.log(`${name.padEnd(24)} ${(statSync(file).size / 1024).toFixed(0)} KB  ${file}`);
    else build(a._.length ? a._ : undefined);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
