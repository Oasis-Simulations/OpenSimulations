import { Component, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Box, ChevronDown, Download, FileStack, Maximize2, Minimize2, Pause, Pencil, Play,
  RotateCcw, Search, TriangleAlert, Upload, Workflow, Zap, ZapOff,
} from 'lucide-react';
import { issuesText, parseOneLine, type OneLine } from '@openline3d/core';
import { createSession, SessionProvider, startClock, TONES, useSession, useSessionStore } from '@openline3d/session';
import { SheetView } from '@openline3d/sheet';
import hall from '../samples/data-hall-2n.json';
import server from '../samples/server-room.json';
import office from '../samples/commercial-service.json';
import plant from '../samples/industrial-mv.json';
import Room from './Room';
import { Export, OpenDocument } from './Documents';
import { Finder, History, Inspector, Latest, timeOf } from './Inspect';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './styles.css';

const samples = [hall, server, office, plant];
const params = new URLSearchParams(location.search);
const initial = samples.find((d) => d.id === params.get('sample')) ?? hall;
type Panel = 'import' | 'edit' | 'export' | 'find' | 'events' | 'findings';

function sampleDocument(id: string): OneLine {
  const result = parseOneLine(samples.find((d) => d.id === id));
  if (!result.ok) throw new Error(issuesText(result.issues));
  return result.doc;
}

function Brand() {
  return (
    <div className="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="var(--teal)" />
        <path d="M5 9h22M16 9v5l-6 7m6-1v8" stroke="white" fill="none" strokeWidth="3" />
      </svg>
      <h1>open-line-3d</h1>
    </div>
  );
}

function Timer() {
  const session = useSessionStore();
  const read = () => timeOf(session.getState().plant.state.t);
  const [time, setTime] = useState(read);
  // A settled session advances its internal clock without notifying view subscribers.
  useEffect(() => {
    const timer = setInterval(() => setTime(read()), 100);
    return () => clearInterval(timer);
  }, [session]);
  return <time className="elapsed" aria-label="Elapsed simulation time">{time}</time>;
}

function Playback() {
  const running = useSession((s) => s.running);
  const speed = useSession((s) => s.speed);
  const store = useSessionStore();
  const verb = running ? 'Pause simulation' : 'Play simulation';
  return (
    <div className="playback" role="group" aria-label="Simulation clock">
      <button className="tool square run" title={verb} aria-label={verb} onClick={() => store.getState().setRunning(!running)}>
        {running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <Timer />
      <label className="choice speed" title="Simulation speed">
        <select aria-label="Simulation speed" value={speed} onChange={(e) => store.getState().setSpeed(Number(e.target.value))}>
          {[1, 2, 5, 10].map((x) => <option key={x} value={x}>{x}×</option>)}
        </select>
        <ChevronDown />
      </label>
      <button className="tool square" title="Reset simulation" aria-label="Reset simulation" onClick={() => store.getState().reset()}>
        <RotateCcw />
      </button>
    </div>
  );
}

function Scenario() {
  const store = useSessionStore();
  const utility = useSession((s) => s.doc.nodes.find((n) => n.type === 'utility'));
  const on = useSession((s) => utility && s.plant.state.utilities[utility.id]);
  if (!utility) return null;
  const name = utility.side ? 'utility ' + utility.side : 'utility';
  const tag = utility.tag ?? utility.id;
  return (
    <button
      className={'tool scenario' + (on ? '' : ' restore')}
      title={(on ? 'Simulate a utility loss at ' : 'Restore ') + tag}
      onClick={() => store.getState().apply({ cmd: 'utility.set', id: utility.id, on: !on })}
    >
      {on ? <ZapOff /> : <Zap />}<span>{on ? 'Lose ' : 'Restore '}{name}</span>
    </button>
  );
}

function Legend() {
  return (
    <div className="legend" aria-label="Model states">
      {(['live', 'dead', 'backfeed', 'unknown'] as const).map((key) => (
        <span key={key}><i style={{ borderColor: TONES[key].hex }} className={key} />{TONES[key].word}</span>
      ))}
    </div>
  );
}

class ViewGuard extends Component<{ children: ReactNode; name: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <div className="unavailable" role="alert">
        <strong>{this.props.name} unavailable</strong>
        <button className="tool outline" onClick={() => this.setState({ failed: false })}>Try again</button>
      </div>
    ) : this.props.children;
  }
}

function Views({ open }: { open(p: Panel): void }) {
  const doc = useSession((s) => s.doc);
  const [wide, setWide] = useState<'sheet' | 'room' | null>(null);
  const expand = (pane: 'sheet' | 'room') => {
    const title = wide ? 'Show both views' : pane === 'sheet' ? 'Expand diagram' : 'Expand room';
    return (
      <button className="tool square" aria-label={title} title={title} onClick={() => setWide(wide ? null : pane)}>
        {wide ? <Minimize2 /> : <Maximize2 />}
      </button>
    );
  };
  return (
    <main className="views" data-wide={wide}>
      <section className="pane diagram" aria-labelledby="diagram-title">
        <header className="pane-head">
          <h2 id="diagram-title"><Workflow />One-line diagram</h2>
          <span className="count">{doc.nodes.length} items · {doc.edges.length} links</span>
          <div className="pane-tools">
            <button className="tool" title="Find equipment (/)" aria-label="Find equipment" onClick={() => open('find')}>
              <Search /><span>Find</span>
            </button>
            <button className="tool" title="Edit diagram" aria-label="Edit diagram" onClick={() => open('edit')}>
              <Pencil /><span>Edit</span>
            </button>
            {expand('sheet')}
          </div>
        </header>
        <div className="surface">
          <ViewGuard name="Diagram" key={doc.id}><SheetView operate /></ViewGuard>
        </div>
      </section>
      <section className="pane spatial" aria-labelledby="room-title">
        <header className="pane-head">
          <h2 id="room-title"><Box />3D room</h2>
          <Legend />
          {expand('room')}
        </header>
        <div className="surface">
          <ViewGuard name="3D room" key={doc.id}><Room /></ViewGuard>
        </div>
      </section>
    </main>
  );
}

function Studio() {
  const store = useSessionStore();
  const doc = useSession((s) => s.doc);
  const [sample, setSample] = useState(initial.id);
  const [panel, open] = useState<Panel | null>(null);
  const close = () => open(null);
  const editing = panel === 'import' || panel === 'edit';
  useEffect(() => editing ? undefined : startClock(store), [store, editing]);

  useEffect(() => {
    const selected = params.get('select');
    if (selected) store.getState().select(selected);
    const keyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable]')) return;
      if (e.key === '/') { e.preventDefault(); open('find'); }
      if (e.key === 'Escape') store.getState().select(null);
    };
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  }, [store]);

  const load = (next: OneLine, sampleId = '') => {
    store.getState().load(next);
    setSample(sampleId);
    close();
    const url = new URL(location.href);
    url.searchParams.delete('select');
    if (sampleId) url.searchParams.set('sample', sampleId);
    else url.searchParams.delete('sample');
    window.history.replaceState(null, '', url);
  };

  return (
    <div className="studio">
      <header className="topbar">
        <Brand />
        <label className="choice samples" title={doc.name}>
          <FileStack />
          <select aria-label="Sample diagram" value={sample} onChange={(e) => load(sampleDocument(e.target.value), e.target.value)}>
            {!sample && <option disabled value="">{doc.name}</option>}
            {samples.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <ChevronDown />
        </label>
        <div className="simulation">
          <Scenario />
          <Playback />
        </div>
        <div className="file-tools">
          <button className="tool primary" title="Import" aria-label="Import" onClick={() => open('import')}><Upload /><span>Import</span></button>
          <button className="tool outline" title="Export" aria-label="Export" onClick={() => open('export')}><Download /><span>Export</span></button>
        </div>
      </header>
      <Views open={open} />
      <Inspector open={open} />
      <footer className="statusbar">
        <div><TriangleAlert /><span><strong>Simulation only.</strong> Cannot measure voltage or verify the safety of real equipment.</span></div>
        <Latest open={() => open('events')} />
      </footer>
      {panel === 'find' && <Finder close={close} />}
      {(panel === 'events' || panel === 'findings') && <History initial={panel} close={close} />}
      {panel === 'export' && <Export close={close} />}
      {editing && <OpenDocument initial={panel === 'edit' ? doc : undefined} close={close} build={load} />}
    </div>
  );
}

const session = createSession(sampleDocument(initial.id));
if (params.get('hold') === '1') session.getState().setRunning(false);
createRoot(document.getElementById('root')!).render(<SessionProvider session={session}><Studio /></SessionProvider>);
