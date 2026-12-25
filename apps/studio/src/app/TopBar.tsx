import type { OneLine } from '@openline3d/core';
import { useSession } from '@openline3d/session';
import { SAMPLES } from '../doc/samples';
import { backTo, labelOf, ownLabels } from '../doc/labels';
import { dateText, type OwnEntry } from '../doc/storage';
import { ScenarioMenu } from '../dock/Scenarios';
import { Button } from '../ui/Button';
import { Menu, type MenuEntry } from '../ui/Menu';
import { downloadJson, editDocument, exportAs, goBack, openDocument, openOwn, showTab } from './actions';
import { Find } from './Find';
import { NAME } from './product';
import { useStudio, useUi, type Studio } from './studio';

/** How many of the own one-lines the menu lists. The rest is in the dialog. */
const LISTED = 6;

function documentEntries(s: Studio, doc: OneLine, key: string | null, own: readonly OwnEntry[], previous: string | null): MenuEntry[] {
  const labels = ownLabels(own);
  // the open one is always in the list, however old it is
  const shown = own.filter((e, i) => i < LISTED || e.key === key);
  return [
    ...(own.length
      ? [
          { kind: 'heading' as const, text: 'Yours, in this browser' },
          ...shown.map((e) => ({
            kind: 'radio' as const,
            text: labels.get(e.key)!,
            note: `${e.items} items, changed ${dateText(e.savedAt)}`,
            checked: e.key === key,
            onPick: () => openOwn(s, e.key),
          })),
          { text: own.length > shown.length ? `All ${own.length} of yours` : 'Rename, download or remove', onPick: () => s.ui.setState({ dialog: 'storage' }) },
          { kind: 'rule' as const },
        ]
      : []),
    { kind: 'heading', text: 'Samples' },
    ...SAMPLES.map((d) => ({ kind: 'radio' as const, text: d.name, checked: key === null && d === doc, onPick: () => openDocument(s, d) })),
    { kind: 'rule' },
    { text: 'Open a file', note: 'PDF, DXF, CSV, JSON or a picture', onPick: () => s.ui.setState({ dialog: 'open' }) },
    { text: 'New one-line', note: 'Draw one from a source, a transformer and a main', onPick: () => editDocument(s, true) },
    { text: 'Edit this one-line', onPick: () => editDocument(s, false) },
    ...(previous ? [{ text: backTo(previous, labelOf(doc, key, own)), onPick: () => goBack(s) }] : []),
    { kind: 'rule' },
    { text: 'Download as JSON', onPick: () => downloadJson(s) },
  ];
}

export function exportEntries(s: Studio, ready: boolean): MenuEntry[] {
  return [
    { kind: 'heading', text: 'One-line' },
    { text: 'JSON', note: 'The document. Opens here again', onPick: () => downloadJson(s) },
    { text: 'PDF', note: 'The drawing, to print', onPick: () => void exportAs(s, 'pdf') },
    { text: 'DXF', note: 'The drawing, for CAD', onPick: () => void exportAs(s, 'dxf') },
    { kind: 'heading', text: 'Room' },
    { text: 'IFC', note: 'For BIM programs, with the tags', onPick: () => void exportAs(s, 'ifc') },
    { text: 'GLB', note: 'The 3D room as one file', disabled: !ready, onPick: () => void exportAs(s, 'glb') },
    { text: 'Picture', note: 'What the room shows now, as PNG', disabled: !ready, onPick: () => void exportAs(s, 'png') },
    { text: 'Labelled pictures', note: 'To train a camera model: pictures and boxes', disabled: !ready, onPick: () => s.ui.setState({ dialog: 'labels' }) },
  ];
}

const helpEntries = ({ ui }: Studio): MenuEntry[] => [
  { text: 'How to use it', note: 'The marks and the keys', key: '?', onPick: () => ui.setState({ dialog: 'keys' }) },
  { text: 'JSON format', note: 'Write a one-line yourself: an example and the fields', onPick: () => ui.setState({ dialog: 'format' }) },
  { text: 'Live and dead', note: 'What the page says about them, and what it does not', onPick: () => ui.setState({ dialog: 'safety' }) },
  { text: `About ${NAME}`, note: 'What it is, the licence, the version', onPick: () => ui.setState({ dialog: 'about' }) },
];

export function TopBar({ narrow }: { narrow: boolean }) {
  const s = useStudio();
  const doc = useSession((x) => x.doc);
  const previous = useUi((x) => {
    const p = x.previous[x.previous.length - 1];
    return p ? labelOf(p.doc, p.key, x.own) : null;
  });
  const ready = useUi((x) => x.roomState === 'ready');
  const key = useUi((x) => x.key);
  const own = useUi((x) => x.own);
  const set = s.ui.setState;
  const name = labelOf(doc, key, own);
  const docMenu = <Menu className="doc-menu" label={<span className="doc-name">{name}</span>} name={`${name}. Documents`} entries={documentEntries(s, doc, key, own, previous)} />;
  if (narrow)
    return (
      <header className="top">
        {docMenu}
        <ScenarioMenu />
        <Menu
          label=""
          name="All commands"
          icon="menu"
          align="right"
          className="menu-only"
          entries={[
            { text: 'Open a one-line', onPick: () => set({ dialog: 'open' }) },
            { text: 'Load a building model', onPick: () => set({ dialog: 'building' }) },
            { text: 'Procedures', onPick: () => showTab(s, 'procedure') },
            { text: 'Live feed', onPick: () => showTab(s, 'feed') },
            ...exportEntries(s, ready),
            { kind: 'rule' },
            { text: 'Embed', onPick: () => set({ dialog: 'embed' }) },
            ...helpEntries(s),
          ]}
        />
      </header>
    );
  return (
    <header className="top">
      <button type="button" className="product-name" title={`About ${NAME}`} onClick={() => set({ dialog: 'about' })}>
        {NAME}
      </button>
      <span className="bar" />
      {docMenu}
      <span className="bar" />
      <Button icon="open" onClick={() => set({ dialog: 'open' })}>
        Open one-line
      </Button>
      <Button icon="building" onClick={() => set({ dialog: 'building' })}>
        Load building model
      </Button>
      <span className="bar" />
      <ScenarioMenu />
      <Find />
      <Menu label="Export" icon="export" align="right" className="push" entries={exportEntries(s, ready)} />
      <Button icon="embed" onClick={() => set({ dialog: 'embed' })}>
        Embed
      </Button>
      <Menu label="Help" align="right" entries={helpEntries(s)} />
    </header>
  );
}
