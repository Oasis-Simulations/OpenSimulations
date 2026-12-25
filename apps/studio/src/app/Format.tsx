/** How to write a one-line by hand or with a program. Loaded when somebody asks. */
import { useState } from 'react';
import schema from '../../../../docs/SCHEMA.md?raw';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Markdown } from '../ui/Markdown';
import { takeJson } from './actions';
import { EXAMPLE } from './example';
import { useStudio } from './studio';

/**
 * docs/SCHEMA.md from its rules on: the example above it is ours, and its last part is for people who change the code.
 * A pointer to another file of the source leads nowhere from here.
 */
const FIELDS = schema
  .slice(schema.indexOf('## Three things to know'))
  .split(/^## A new version/m)[0]!
  .replace(/ See \[[^\]]+\.md\]\([^)]+\)\./g, '');

export function FormatDialog({ close }: { close(): void }) {
  const studio = useStudio();
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="The JSON format" onClose={close} wide>
      <p>This is a whole one-line. Copy it, change it in a text editor, save it with the ending .json and open it here.</p>
      <pre className="code" id="format-example" tabIndex={0} aria-label="Example of a one-line">
        {EXAMPLE}
      </pre>
      <div className="line wrap">
        <Button
          kind="solid"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(EXAMPLE);
              setCopied(true);
            } catch {
              getSelection()?.selectAllChildren(document.getElementById('format-example')!);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy the example'}
        </Button>
        <Button kind="line" icon="open" onClick={() => takeJson(studio, 'example.json', EXAMPLE)}>
          Open the example
        </Button>
        <a href="#format-fields" onClick={(e) => (e.preventDefault(), document.getElementById('format-fields')?.scrollIntoView())}>
          All fields
        </a>
      </div>
      <ul className="bullets">
        <li>
          <code>nodes</code> are the items. <code>edges</code> are the connections, from the supply side to the load side. They need no <code>id</code>.
        </li>
        <li>
          Ratings stand in <code>rating</code>: <code>v</code> volts, <code>a</code> amperes, <code>kva</code>, <code>kw</code>, <code>ka</code>. Leave out what you do not know.
        </li>
        <li>A field or a word that the page does not know is refused, and the message names the right one where it can.</li>
      </ul>
      <div id="format-fields">
        <Markdown text={FIELDS} />
      </div>
    </Dialog>
  );
}
