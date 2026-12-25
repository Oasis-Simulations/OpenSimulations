/** What a customer reads in the help and in each dialog: sentences, no marks of a text format, nothing about our source tree. */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionProvider } from '@openline3d/session';
import { AboutDialog } from '../src/app/About';
import { LICENCE_LINE, SOURCE_URL } from '../src/app/product';
import { Dialogs } from '../src/app/dialogs';
import { FormatDialog } from '../src/app/Format';
import { SafetyDialog } from '../src/app/Safety';
import { createStudio, StudioProvider } from '../src/app/studio';
import type { UiState } from '../src/app/ui';
import { SAMPLES } from '../src/doc/samples';
import { Dock } from '../src/dock/Dock';
import { ImportScreen } from '../src/importer/ImportScreen';
import { Meter } from '../src/inspector/Readings';
import { Markdown } from '../src/ui/Markdown';

const close = () => {};
// the dialog for a frame reads the address of the page
vi.stubGlobal('location', new URL('https://studio.example/'));
const shown = (what: React.ReactNode, ui?: Partial<UiState>) => {
  const studio = createStudio(SAMPLES[0]!, false, ui);
  const html = renderToStaticMarkup(
    <SessionProvider session={studio.session}>
      <StudioProvider value={studio}>{what}</StudioProvider>
    </SessionProvider>,
  );
  studio.feed.dispose();
  return html;
};
/** The words without the code blocks and the code words, which may hold any sign. */
const words = (html: string) =>
  html
    .replace(/<(pre|code)\b.*?<\/\1>/gs, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/g, ' ');

const DIALOGS = {
  safety: () => shown(<SafetyDialog close={close} />),
  format: () => shown(<FormatDialog close={close} />),
  about: () => shown(<AboutDialog close={close} onSafety={close} />),
  ...Object.fromEntries((['open', 'building', 'storage', 'room-notes', 'keys', 'embed', 'labels'] as const).map((dialog) => [dialog, () => shown(<Dialogs />, { dialog })])),
};

describe('the text of the dialogs', () => {
  it.each(Object.entries(DIALOGS))('%s: is for the person who reads it', (_, render) => {
    const html = render();
    const text = words(html);
    expect(text.length).toBeGreaterThan(100);
    expect(text).not.toMatch(/\*|`|\]\(|^#|\s#{2,}\s|<!--/);
    // our own files, tools and people
    expect(html).not.toMatch(/repositor|pnpm|node tools|\.tsx?\b|\b[A-Z]{3,}\.md\b|packages\/|every unit, pane/i);
  });
  it('leaves nothing of a mark in our documents', () => {
    const html = renderToStaticMarkup(<Markdown text={'The *model* is **not** the `plant`. 2 * 3 stays.\n\n- one\n  goes on\n- two'} />);
    expect(html).toContain('<p>The <i>model</i> is <b>not</b> the <code>plant</code>. 2 * 3 stays.</p>');
    expect(html).toContain('<li>one goes on</li><li>two</li>');
  });
});

it('a meter past its end keeps inside its range, and says the true percentage', () => {
  const at = (pct: number) => renderToStaticMarkup(<Meter pct={pct} name="Percent of rating" limit />);
  expect(at(110)).toMatch(/aria-valuemax="125" aria-valuenow="110" aria-valuetext="110%"/);
  expect(at(180)).toMatch(/aria-valuemax="125" aria-valuenow="125" aria-valuetext="180%"/);
});

it('a frame that asks for the steps only shows no panel of the item', () => {
  const steps = (tabbed: boolean, item: boolean) => shown(<Dock tabbed={tabbed} tabs={['procedure', 'events']} item={item} />, { tab: 'item' });
  for (const tabbed of [true, false]) {
    expect(steps(tabbed, false)).not.toMatch(/tab-item|class="dock-item"/);
    // a click in the room does not take the steps away
    expect(steps(tabbed, false)).toMatch(/id="tab-procedure" aria-selected="true"/);
    expect(steps(tabbed, true)).toMatch(/tab-item|class="dock-item"/);
  }
});

describe('the optional picture reader', () => {
  it('asks for a key before enabling the upload, and leaves the model to the person', () => {
    const html = shown(<ImportScreen />, {
      importing: {
        file: { name: 'diagram.png', data: new ArrayBuffer(0) },
        phase: 'key',
        progress: 0,
        text: '',
        pages: null,
        page: 1,
        result: null,
        draft: null,
        purpose: 'import',
      },
    });
    expect(html).toContain('api.anthropic.com');
    expect(html).toContain('Your Anthropic API key');
    expect(html).toContain('type="password"');
    expect(html).toContain('Model ID, if you want another model');
    expect(html.match(/<input[^>]* required/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^]*?Send the picture and read it/);
    expect(html).toContain('Draw it by hand');
  });
});

describe('source and licence', () => {
  it('links to the project and shows its preview status and licence', () => {
    expect(LICENCE_LINE).toBe('Free and open source.');
    expect(DIALOGS.about!()).toContain(LICENCE_LINE);
    expect(DIALOGS.about!()).toContain(SOURCE_URL);
    expect(DIALOGS.about!()).toContain('MIT licence');
  });
});
