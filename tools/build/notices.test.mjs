import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { allowed, describe as look, homeOf, notices, packageOf, write } from './notices.mjs';

const box = mkdtempSync(join(tmpdir(), 'openline3d-notices-'));
afterAll(() => rmSync(box, { recursive: true, force: true }));
const install = (name, json = {}, licence = `The text of ${name}`) => {
  const dir = join(box, 'node_modules', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', license: 'MIT', ...json }));
  if (licence) writeFileSync(join(dir, 'LICENSE'), licence);
  return dir;
};
const lock = (...names) => names.map((n) => `  '${n}@1.0.0':`).join('\n');
const check = (dirs, ...known) => look(dirs, { lock: lock(...known), inside: {} }).faults.join('\n');

describe('licences of a build', () => {
  it('takes only licences that a person has put on the list', () => {
    for (const x of ['MIT', '(MIT OR GPL-3.0)', '(MIT AND Zlib)', 'OFL-1.1']) expect(allowed(x), x).toBe(true);
    for (const x of ['GPL-3.0', 'MIT AND GPL-3.0', 'UNLICENSED', 'SEE LICENSE IN x', '(MIT AND ISC) OR GPL-3.0']) expect(allowed(x), x).toBe(false);
  });
  it('finds the package of a module, a worker file and a file of a scoped package', () => {
    expect(packageOf('/r/node_modules/.pnpm/a@1/node_modules/a/dist/x.js?worker')).toBe('/r/node_modules/.pnpm/a@1/node_modules/a');
    expect(packageOf('\0/r/node_modules/@s/b/x.css')).toBe('/r/node_modules/@s/b');
    expect(packageOf('/r/packages/core/src/model.ts')).toBeNull();
    expect(packageOf('/r/node_modules/.vite/deps/a.js')).toBeNull();
  });
  it('stops at a missing licence, one that is not allowed, a missing text and a package that is not locked', () => {
    expect(check([install('good')], 'good')).toBe('');
    expect(check([install('silent', { license: undefined })], 'silent')).toMatch(/names no licence/);
    expect(check([install('strict', { license: 'AGPL-3.0' })], 'strict')).toMatch(/AGPL-3.0, which is not on the list/);
    expect(check([install('bare', {}, null)], 'bare')).toMatch(/no licence text/);
    expect(check([install('stray')], 'good')).toMatch(/not in the lock file/);
  });
  it('stops when a package with other libraries inside has a new version', () => {
    const inside = { good: { version: '0.9.0', holds: [] } };
    expect(look([install('good')], { lock: lock('good'), inside }).faults.join()).toMatch(/written for 0.9.0/);
  });
  it('stops a build in which it finds nothing', () => {
    const { page } = notices();
    const error = (m) => {
      throw new Error(m);
    };
    expect(() => page.generateBundle.handler.call({ error, emitFile: () => {} }, {}, {})).toThrow(/would be empty/);
  });
  it('writes the text of each part once, and where its source is', () => {
    const { entries } = look([install('one', { repository: 'github:x/one' }, 'Same'), install('two', {}, 'Same')], { lock: lock('one', 'two'), inside: {} });
    const text = write(entries, 'textures');
    expect(text).toMatch(/one@1\.0\.0 +MIT +https:\/\/github\.com\/x\/one/);
    expect(text.match(/^Same$/gm)).toHaveLength(1);
    expect(homeOf({ name: 'z', repository: { url: 'git+ssh://git@github.com/a/z.git' } })).toBe('https://github.com/a/z');
  });
});
