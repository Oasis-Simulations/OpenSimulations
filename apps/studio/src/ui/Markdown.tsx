import { Fragment, type ReactNode } from 'react';

/** Bold, italic, code and the text of links. A link to another file of the repository leads nowhere from a page. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith('**')) return <b key={i}>{part.slice(2, -2)}</b>;
    if (/^\*.+\*$/.test(part)) return <i key={i}>{part.slice(1, -1)}</i>;
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (!link) return <Fragment key={i}>{part}</Fragment>;
    return /^https:/.test(link[2]!) ? (
      <a key={i} href={link[2]} target="_blank" rel="noreferrer">
        {link[1]}
      </a>
    ) : (
      <Fragment key={i}>{link[1]}</Fragment>
    );
  });
}
const cells = (row: string) =>
  row
    .replace(/^\||\|\s*$/g, '')
    .split('|')
    .map((c) => c.trim());

/** Our own documents, as far as they go: headings, paragraphs, lists, tables and code. The title is left to the window that shows them. */
export function Markdown({ text }: { text: string }) {
  const blocks = text
    // marks for the tools that write parts of the file
    .replace(/^<!--.*-->\n?/gm, '')
    .trim()
    .split(/\n{2,}/);
  return (
    <div className="prose">
      {blocks.map((b, i) => {
        if (/^# /.test(b)) return null;
        if (/^#{2,} /.test(b)) return <h3 key={i}>{inline(b.replace(/^#+ /, ''))}</h3>;
        const lines = b.split('\n');
        if (lines[0]!.startsWith('```'))
          return (
            <pre key={i} className="code">
              {lines.slice(1, -1).join('\n')}
            </pre>
          );
        if (lines[0]!.startsWith('|')) {
          const [head, , ...rows] = lines;
          return (
            <table key={i}>
              <thead>
                <tr>
                  {cells(head!).map((c, k) => (
                    <th key={k}>{inline(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, n) => (
                  <tr key={n}>
                    {cells(r).map((c, k) => (
                      <td key={k}>{inline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          );
        }
        const mark = /^(-|\d+\.) /;
        if (mark.test(lines[0]!)) {
          // a line without a mark goes on with the item above it
          const items = lines.reduce<string[]>((all, l) => (mark.test(l) ? [...all, l.replace(mark, '')] : [...all.slice(0, -1), `${all.at(-1)} ${l.trim()}`]), []);
          const List = /^\d/.test(lines[0]!) ? 'ol' : 'ul';
          return (
            <List key={i}>
              {items.map((x, n) => (
                <li key={n}>{inline(x)}</li>
              ))}
            </List>
          );
        }
        return <p key={i}>{inline(lines.join(' '))}</p>;
      })}
    </div>
  );
}
