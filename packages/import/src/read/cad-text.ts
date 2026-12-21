/**
 * The codes that CAD programs write inside their text: `%%c` for the diameter sign, `\P` for a new
 * line, fonts and heights. A DXF is full of them. In a PDF they turn up where the program copied
 * its own text into the notes behind the letters, and `3%%C, 4W` then looks like the name of a panel.
 */
import { LIMITS, plain } from '../limits';

/** Text of CAD: percent codes, and the formatting inside an MTEXT. One pass, so that a text cannot cost more than its length. */
export function cadText(s: string, multi = false): string[] {
  const cut = s.slice(0, LIMITS.cadText);
  return (multi ? unformat(cut) : [cut.replace(UNICODE, fromHex)]).map((l) =>
    plain(
      l
        .replace(/%%[uUoOkK]/g, '')
        .replace(/%%[cC]/g, 'Ø')
        .replace(/%%[dD]/g, '°')
        .replace(/%%[pP]/g, '±')
        .replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(Number(n)))
        .replace(/%%%/g, '%'),
    ),
  );
}
const UNICODE = /\\U\+([0-9A-Fa-f]{4})/g;
const fromHex = (_: string, h: string) => String.fromCharCode(Number.parseInt(h, 16));

/** The lines of an MTEXT without its fonts, colours, heights and braces. A stacked fraction becomes `1/2`. */
function unformat(s: string): string[] {
  const lines: string[] = [];
  let out = '';
  // a code that is never closed is no code, and then no later one is either
  let end = s.indexOf(';');
  for (let i = 0; i < s.length; ) {
    const c = s[i]!;
    if (c === '\n' || (c === '^' && s[i + 1] === 'J')) {
      lines.push(out);
      out = '';
      i += c === '^' ? 2 : 1;
      continue;
    }
    if (c === '{' || c === '}') {
      i++;
      continue;
    }
    const k = c === '\\' ? (s[i + 1] ?? '') : '';
    if (!k) {
      out += c;
      i++;
      continue;
    }
    i += 2;
    if (k === 'P') {
      lines.push(out);
      out = '';
    } else if (k === '~') out += ' ';
    else if (k === 'U' && s[i] === '+' && /^[0-9A-Fa-f]{4}$/.test(s.slice(i + 1, i + 5))) {
      out += fromHex('', s.slice(i + 1, i + 5));
      i += 5;
    } else if ('LlOoKkNX'.includes(k)) continue;
    else if ('SACcFfHQTWpqx'.includes(k)) {
      if (end >= 0 && end < i) end = s.indexOf(';', i);
      if (end < 0) {
        if (k !== 'S') out += c + k;
        continue;
      }
      const inner = s.slice(i, end);
      if (k === 'S') out += inner.replace(/[\^/#]/, '/').replace(/\\(.)/g, '$1');
      else if (/[\\{}]/.test(inner)) {
        out += c + k;
        continue;
      }
      i = end + 1;
    } else out += '\\{}'.includes(k) ? k : c + k;
  }
  lines.push(out);
  return lines;
}

/** `\P`, `\fArial|b1;`, `\H2.5x;`, `\S1/2;`: formatting of an MTEXT. A path such as `C:\Plots` has backslashes too. */
const FORMATTED = /\\P(?![a-z])|\\[fFHACcWQTS][^\\;{}]{1,60};|\{\\/;
const PATH = /\b[A-Z]:\\|\\\\\w/i;

/** Text from a file that is not CAD but can carry words of a CAD program. */
export const decode = (s: string): string =>
  /%%|\\/.test(s)
    ? cadText(s, FORMATTED.test(s) && !PATH.test(s))
        .filter(Boolean)
        .join(' ')
    : plain(s);
