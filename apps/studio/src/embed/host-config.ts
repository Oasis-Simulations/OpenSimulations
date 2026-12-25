/**
 * What the host of this studio allows, from `openline.config.json` beside `index.html`. Only somebody
 * who can write to that folder can change it, which an address cannot.
 */
import { parseOrigins } from './protocol';

export const CONFIG_FILE = 'openline.config.json';

/** The origins in the file, and what is wrong with it. An entry that is not an origin lets nobody in. */
export function readHostConfig(value: unknown): { origins: string[]; wrong: string | null } {
  const embed = (value as { embed?: unknown } | null)?.embed;
  if (embed === undefined) return { origins: [], wrong: null };
  const list = (embed as { origins?: unknown } | null)?.origins;
  if (!Array.isArray(list)) return { origins: [], wrong: '"embed.origins" is not a list' };
  const origins: string[] = [];
  const bad: string[] = [];
  for (const x of list) {
    // a list in one text would hide a mistake, so each entry is one origin. A star would match nothing
    const [origin] = typeof x === 'string' && !/[,*]/.test(x) ? parseOrigins([x]) : [];
    if (origin) origins.push(origin);
    else bad.push(JSON.stringify(x) ?? 'nothing');
  }
  return { origins, wrong: bad.length ? `${bad.join(', ')} in "embed.origins" is not an origin such as https://tools.example.com` : null };
}

/** Pages of other origins that may hear about a one-line that this studio loads itself. Nobody without the file. */
export async function hostOrigins(base: string): Promise<string[]> {
  try {
    const r = await fetch(new URL(CONFIG_FILE, base), { cache: 'no-cache' });
    // many servers answer an address that they do not have with the page itself
    if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) return [];
    const { origins, wrong } = readHostConfig(await r.json());
    if (wrong) console.warn(`open-line-3d: ${CONFIG_FILE}: ${wrong}.`);
    return origins;
  } catch {
    console.warn(`open-line-3d: ${CONFIG_FILE} could not be read, so no other page exchanges messages with this frame.`);
    return [];
  }
}
