// The licences of what a build really ships. A plugin for Vite: it takes every module and every file
// that ends up in the build, also those of the workers, finds the package each comes from, and writes
// `third-party-notices.txt` beside index.html. The build stops when a package has no licence, one that
// is not on the list, or no text to go with it, or when the lock file does not know it.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { at, readJson, readText } from './files.mjs';

export const FILE = 'third-party-notices.txt';
/** Licences that go with a program under MIT. A new one is a decision of a person, not of a build. */
export const ALLOWED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Zlib', 'Apache-2.0', 'CC0-1.0', 'Unlicense', 'OFL-1.1', 'MPL-2.0']);
const HERE = at('tools/build/licences');

/** Whether a licence expression such as "(MIT OR GPL-3.0)" can be met with the allowed licences. */
export function allowed(expression) {
  const text = expression.replace(/[()]/g, ' ').trim();
  if (/\bAND\b/.test(text) && /\bOR\b/.test(text)) return false;
  if (/\bOR\b/.test(text)) return text.split(/\bOR\b/).some((x) => ALLOWED.has(x.trim()));
  return text.split(/\bAND\b/).every((x) => ALLOWED.has(x.trim()));
}

/** The folder of the installed package that a file belongs to, or null for a file of this repository. */
export function packageOf(file) {
  const path = file.replace(/^\0+/, '').replace(/[?#].*$/, '');
  const i = path.lastIndexOf('/node_modules/');
  if (i < 0 || !isAbsolute(path)) return null;
  const [a, b] = path.slice(i + 14).split('/');
  // the prepared files of Vite are not a package, and they exist only on a dev server
  return a.startsWith('.') ? null : join(path.slice(0, i), 'node_modules', a.startsWith('@') ? join(a, b) : a);
}

const textIn = (dir) => {
  const name = readdirSync(dir).find((f) => /^(licen[cs]e|copying)([.-].*)?$/i.test(f));
  return name ? readText(join(dir, name)).trim() : null;
};
/** A text that a person put beside this file, for a package that brings none. */
const keptFile = (name) => `${name.replace('/', '+')}.txt`;
const kept = (name) => (existsSync(join(HERE, keptFile(name))) ? readText(join(HERE, keptFile(name))).trim() : null);
/** Every `name@version` that the lock file has as a key, with or without the peers behind it. */
const lockedIds = (lock) => new Set([...lock.matchAll(/^ {2}(?:\? )?'?(@?[^@'\s]+@[^(':\s]+)/gm)].map((m) => m[1]));
/** Where the source is. package.json has it as an address, as `owner/name`, or not at all. */
export function homeOf(p) {
  const text = (typeof p.repository === 'string' ? p.repository : p.repository?.url) ?? p.homepage ?? `https://www.npmjs.com/package/${p.name}`;
  const short = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(text);
  return short
    ? `https://github.com/${short[1]}`
    : text
        .replace(/^git\+/, '')
        .replace(/^(git|ssh):\/\/(git@)?/, 'https://')
        .replace(/\.git$/, '');
}

/** What to say about each package, and what is wrong. */
export function describe(dirs, { lock = readText(at('pnpm-lock.yaml')), inside = readJson(join(HERE, 'inside.json')) } = {}) {
  const entries = [];
  const faults = [];
  const locked = lockedIds(lock);
  /** the same rules for a package and for a library that is compiled into one */
  const take = (entry) => {
    const { id, name, licence, text } = entry;
    if (!licence) faults.push(`${id} names no licence`);
    else if (!allowed(licence)) faults.push(`${id} has the licence ${licence}, which is not on the list in tools/build/notices.mjs`);
    if (!text) faults.push(`${id} brings no licence text. Put the text from its source into tools/build/licences/${keptFile(name)}`);
    entries.push(entry);
  };
  for (const dir of [...dirs].sort()) {
    const p = readJson(join(dir, 'package.json'));
    const id = `${p.name}@${p.version}`;
    if (entries.some((e) => e.id === id)) continue;
    const licence = typeof p.license === 'string' ? p.license : p.license?.type;
    const text = textIn(dir) ?? kept(p.name);
    if (!locked.has(id)) faults.push(`${id} is in the build but not in the lock file`);
    const more = inside[p.name];
    take({ id, name: p.name, licence, text, home: more?.home ?? homeOf(p) });
    if (!more) continue;
    if (more.version !== p.version) faults.push(`${id}: tools/build/licences/inside.json was written for ${more.version}. Look at what the new version has compiled in`);
    for (const x of more.holds) take({ id: `${x.name}, inside ${id}`, name: x.name, licence: x.licence, home: x.home, text: x.sameTextAs ? text : kept(x.name) });
  }
  return { entries: entries.sort((a, b) => a.id.localeCompare(b.id, 'en')), faults };
}

/** One text for all: a list first, then each licence text once with the packages that it belongs to. */
export function write(entries, textures = readText(at('packages/scene-kit/assets/textures/LICENSE.txt'))) {
  const width = Math.max(...entries.map((e) => e.id.length));
  const texts = new Map();
  for (const e of entries) texts.set(e.text, [...(texts.get(e.text) ?? []), e]);
  const line = '='.repeat(80);
  const own = readText(at('LICENSE')).trim();
  return [
    'open-line-3d and the parts of other people that this build contains',
    line,
    '',
    own,
    '',
    line,
    `${entries.length} parts of other people`,
    line,
    '',
    ...entries.map((e) => `${e.id.padEnd(width)}  ${e.licence.padEnd(12)}  ${e.home}`),
    '',
    'The source of the parts under MPL-2.0 is at the address beside them, in the version named here. They were not changed.',
    '',
    ...[...texts].flatMap(([text, of]) => [line, ...of.map((e) => `${e.id} (${e.licence})`), line, '', text, '']),
    line,
    'Surface textures',
    line,
    '',
    textures.trim(),
    '',
  ].join('\n');
}

/** Two plugins that share what they saw: one for the page, one for its workers. */
export function notices() {
  const dirs = new Set();
  let root = '';
  const take = (file) => {
    const dir = packageOf(isAbsolute(file) || file.startsWith('\0') ? file : resolve(root, file));
    if (dir) dirs.add(dir);
  };
  const collect = (bundle) => {
    for (const x of Object.values(bundle))
      if (x.type === 'chunk') Object.keys(x.modules).forEach(take);
      else (x.originalFileNames ?? []).forEach(take);
  };
  const page = {
    name: 'openline3d-notices',
    enforce: 'post',
    apply: 'build',
    configResolved: (c) => void (root = c.root),
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        collect(bundle);
        const { entries, faults } = describe(dirs);
        if (!entries.length) faults.push('no package was found in the build, so the list would be empty');
        if (faults.length) this.error(`Licences of what this build ships:\n  ${faults.join('\n  ')}`);
        this.emitFile({ type: 'asset', fileName: FILE, source: write(entries) });
      },
    },
  };
  const worker = { name: 'openline3d-notices-worker', apply: 'build', generateBundle: { order: 'post', handler: (_, bundle) => collect(bundle) } };
  return { page, worker };
}
