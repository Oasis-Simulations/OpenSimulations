/** The commands in the address of a page: `do=switch.set:52-M-A:open;utility.set:UTIL-A:false`. */
import type { Command } from '@openline3d/core';

/** The words that each command takes behind the id. A command without words takes nothing there. */
const WORDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['switch.set', ['open', 'closed']],
  ['switch.trip', []],
  ['switch.reset', []],
  ['switch.rack', ['in', 'out']],
  ['utility.set', ['true', 'false']],
  ['gen.start', []],
  ['gen.stop', []],
  ['gen.auto', []],
  ['gen.reset', []],
  ['ats.mode', ['auto', 'manual']],
  ['ats.transfer', ['normal', 'emergency']],
  ['sts.transfer', ['s1', 's2']],
  ['ups.set', ['inverter', 'bypass', 'off']],
  ['load.set', ['a number in kW']],
] satisfies [Command['cmd'], string[]][]);

export type Asked = { ok: true; text: string; command: Command } | { ok: false; error: string };

function read(text: string): Asked {
  const [cmd = '', id, value, ...more] = text.split(':');
  const words = WORDS.get(cmd);
  if (!words) return { ok: false, error: `${text}: there is no command called ${cmd}` };
  if (!id) return { ok: false, error: `${text}: the id of an item is missing` };
  const kw = value?.trim() ? Number(value) : NaN;
  const fits = cmd === 'load.set' ? Number.isFinite(kw) : value === undefined ? !words.length || cmd === 'utility.set' : words.includes(value);
  if (!fits || more.length) return { ok: false, error: `${text}: ${cmd} takes ${words.join(' or ') || 'nothing'} behind the id` };
  const arg = cmd === 'utility.set' ? { on: value !== 'false' } : cmd === 'load.set' ? { kw } : value === undefined ? {} : { to: value };
  return { ok: true, text, command: { cmd, id, ...arg } as Command };
}

export const commandsIn = (list: string | null): Asked[] => (list ?? '').split(';').filter(Boolean).map(read);
