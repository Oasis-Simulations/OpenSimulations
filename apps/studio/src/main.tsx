/**
 * ?sample=data-hall-2n   open a sample
 * ?embed=1               panes only, for an iframe: see docs/EMBED.md
 * &do=utility.set:UTIL-A:false;switch.set:MIB-A:open   commands, then
 * &t=12                  seconds to run after them
 * &select=52-M-A         stand in front of an item
 * &hold=1                stop the clock (still pictures)
 * &packs=0               the open units only, even when a host provides more packs
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-500.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
// by name: a build that shakes the package index drops the style import in it
import '@openline3d/sheet/sheet.css';
import './styles/index.css';
import type { Command, OneLine } from '@openline3d/core';
import { expose } from './app/probes';
import { createStudio } from './app/studio';
import { StudioApp } from './app/StudioApp';
import { OPEN_UNITS } from './app/ui';
import { DEFAULT_SAMPLE, sampleById } from './doc/samples';
import { labelOf } from './doc/labels';
import { ownList, readArrangement, readOpen, saveArrangement } from './doc/storage';
import { EmbedApp } from './embed/EmbedApp';
import { hostOrigins } from './embed/host-config';
import { isEmbed, readEmbedParams } from './embed/params';
import { fetchDocument } from './embed/source';

const q = new URLSearchParams(location.search);
const equipment = q.get('packs') === '0' ? { equipment: OPEN_UNITS } : {};
const root = createRoot(document.getElementById('root')!);

function rehearse(studio: ReturnType<typeof createStudio>): void {
  const st = studio.session.getState();
  for (const c of (q.get('do') ?? '').split(';').filter(Boolean)) {
    const [cmd, id, value] = c.split(':') as [string, string, string?];
    const arg = cmd === 'utility.set' ? { on: value !== 'false' } : cmd === 'load.set' ? { kw: Number(value) } : value === undefined ? {} : { to: value };
    st.apply({ cmd, id, ...arg } as Command);
  }
  const t = Number(q.get('t'));
  if (t > 0) st.advance(Math.min(t, 3600));
  if (q.get('hold') === '1') st.setRunning(false);
  expose({ __session: studio.session, __studio: studio });
}

async function embed(): Promise<void> {
  const params = readEmbedParams(q);
  document.documentElement.classList.add('is-embed');
  let doc: OneLine;
  const listed = params.src ? hostOrigins(document.baseURI) : [];
  try {
    doc = params.src ? await fetchDocument(params.src, location.href) : (sampleById(params.sample) ?? sampleById(DEFAULT_SAMPLE)!);
  } catch (e) {
    root.render(
      <div className="fatal" role="alert">
        <h1>The one-line could not be loaded</h1>
        <p>{e instanceof Error ? e.message : 'Unknown error'}</p>
        <button type="button" className="btn btn-solid" onClick={() => location.reload()}>
          Try again
        </button>
      </div>,
    );
    return;
  }
  const studio = createStudio(doc, true, { ...equipment, tab: params.procedure ? 'procedure' : 'item' });
  rehearse(studio);
  const pages = await listed;
  root.render(
    <StrictMode>
      <EmbedApp studio={studio} params={params} listed={pages} />
    </StrictMode>,
  );
}

function start(): void {
  const asked = sampleById(q.get('sample'));
  const last = asked ? null : readOpen();
  const own = last && 'key' in last ? last : null;
  const first = asked ?? (last && 'sample' in last ? sampleById(last.sample) : own?.doc) ?? sampleById(DEFAULT_SAMPLE)!;
  const make = (doc: OneLine, key: string | null, notice: string | null) =>
    createStudio(doc, false, { ...readArrangement(), ...equipment, key, saved: key ? 'saved' : 'skipped', notice: notice ? { text: notice } : null });
  let studio: ReturnType<typeof createStudio>;
  try {
    studio = make(first, own?.key ?? null, own && `${labelOf(own.doc, own.key, ownList())} is open again. It was kept in this browser.`);
  } catch (e) {
    // a document kept by an earlier version must not lock the person out of the page
    studio = make(sampleById(DEFAULT_SAMPLE)!, null, `${first.name} is kept in this browser, but it cannot be opened. ${e instanceof Error ? e.message : ''}`.trim());
  }
  studio.ui.subscribe((s, before) => {
    if (s.split !== before.split || s.height !== before.height || s.dock !== before.dock || s.walked !== before.walked || s.welcomed !== before.welcomed) saveArrangement(s);
  });
  rehearse(studio);
  if (q.get('select')) studio.session.getState().select(q.get('select'));
  root.render(
    <StrictMode>
      <StudioApp studio={studio} />
    </StrictMode>,
  );
}

if (isEmbed(q)) void embed();
else start();
