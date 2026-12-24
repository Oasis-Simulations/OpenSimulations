import { useMemo, useState, type ReactNode } from 'react';
import {
  Activity, ChevronDown, ChevronRight, CircleAlert, CirclePause, History as HistoryIcon, MousePointerClick,
  Search, X,
} from 'lucide-react';
import {
  amps, describe, GEN_FAILED, GEN_RUNNING, isDrawout, kw, type Command, type Model, type PlantState,
} from '@openline3d/core';
import { FEED_POSITION, TONES, useSession, useSessionStore, type NodeView, type Tone } from '@openline3d/session';
import { nodeName, typeWord } from '@openline3d/sheet';
import { Dialog } from './Dialog';

const tagOf = (model: Model, id: string) => model.nodes.get(id)?.tag ?? model.assemblies.get(id)?.tag ?? id;
export const timeOf = (t: number) => [t / 3600, (t / 60) % 60, t % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return <div className="metric"><dt>{label}</dt><dd>{children}</dd></div>;
}

function Overview({ find }: { find(): void }) {
  const views = useSession((s) => s.views);
  const loads = useMemo(() => Object.values(views).filter((v) => v.type === 'load'), [views]);
  const served = loads.filter((v) => v.tone === 'live' || v.tone === 'backfeed');
  const power = loads.every((v) => v.kwKnown) && loads.length ? kw(served.reduce((sum, v) => sum + v.kw, 0)) : 'Unknown';
  const generating = useSession((s) => Object.values(s.plant.state.generators).filter((g) => GEN_RUNNING.includes(g.state)).length);
  const generators = useSession((s) => Object.keys(s.plant.state.generators).length);
  const batteries = useSession((s) => Object.values(s.plant.state.ups).filter((u) => u.mode === 'battery').length);
  const ups = useSession((s) => Object.keys(s.plant.state.ups).length);
  const utilities = useSession((s) => Object.values(s.plant.state.utilities).filter(Boolean).length);
  const total = useSession((s) => Object.keys(s.plant.state.utilities).length);
  return (
    <div className="overview">
      <button className="intro" onClick={find} title="Find equipment">
        <MousePointerClick />
        <span><strong>System overview</strong><small>Select an item in either view</small></span>
      </button>
      <dl>
        <Metric label="Load served">{power}</Metric>
        <Metric label="Loads supplied">{loads.some((v) => v.tone === 'unknown') ? 'Unknown' : <>{served.length}<small> / {loads.length}</small></>}</Metric>
        {total > 0 && <Metric label="Utility feeds">{utilities}<small> / {total}</small></Metric>}
        {generators > 0 && <Metric label="Generators running">{generating}<small> / {generators}</small></Metric>}
        {ups > 0 && <Metric label="UPS on battery">{batteries}<small> / {ups}</small></Metric>}
      </dl>
    </div>
  );
}

function ToneLabel({ tone, view }: { tone: Tone; view?: NodeView }) {
  const split = tone === 'split' && view?.position;
  const word = view?.loadBackfed ? 'Load backfed' : split ? (view.lineState === 'live' ? 'Supply side live' : 'Load side live') : TONES[tone].word;
  return (
    <span className="tone" title={view ? nodeName(view) : undefined}>
      <i style={{ background: TONES[view?.loadBackfed ? 'backfeed' : tone].hex }} />{word}
    </span>
  );
}

const titleCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).replace(/[_-]/g, ' ');

function modeOf(v: NodeView, st: PlantState) {
  const id = v.id;
  if (!v.positionKnown) return 'Unknown';
  if (v.position) return titleCase(v.position);
  switch (v.type) {
    case 'utility': return st.utilities[id] ? 'On' : 'Off';
    case 'generator': return titleCase(st.generators[id].state);
    case 'ats': return titleCase(st.ats[id].position) + ' · ' + titleCase(st.ats[id].mode);
    case 'sts': return st.sts[id] === 's1' ? 'Source 1' : 'Source 2';
    case 'ups': return titleCase(st.ups[id].mode);
    case 'battery': return st.soc[id] == null ? null : Math.round(st.soc[id] * 100) + '% charged';
    default: return null;
  }
}

function Operations({ v }: { v: NodeView }) {
  const { id } = v;
  const apply = useSession((s) => s.apply);
  const model = useSession((s) => s.model);
  const load = useSession((s) => s.plant.state.loads[id]);
  const utility = useSession((s) => s.plant.state.utilities[id]);
  const gen = useSession((s) => s.plant.state.generators[id]?.state);
  const source = useSession((s) => s.plant.state.sts[id]);
  const ats = useSession((s) => s.plant.state.ats[id]?.position);
  const want = useSession((s) => s.plant.state.ups[id]?.want);
  const action = (label: string, cmd: Command, disabled = false) => (
    <button className="tool outline" disabled={disabled} onClick={() => apply(cmd)}>{label}</button>
  );
  if (v.operate === 'feed') return <span>{FEED_POSITION}</span>;
  if (!v.operate || !v.positionKnown) return null;
  switch (v.position) {
    case 'closed':
      return <>
        {action('Open', { cmd: 'switch.set', id, to: 'open' })}
        {v.type === 'breaker' && action('Trip', { cmd: 'switch.trip', id })}
      </>;
    case 'tripped': return action('Reset trip', { cmd: 'switch.reset', id });
    case 'racked-out': return action('Rack in', { cmd: 'switch.rack', id, to: 'in' });
    case 'open':
      return <>
        {v.closeRefused ? <span className="interlock">{v.closeRefused}</span> : action('Close', { cmd: 'switch.set', id, to: 'closed' })}
        {isDrawout(model, id) && action('Rack out', { cmd: 'switch.rack', id, to: 'out' })}
      </>;
  }
  switch (v.type) {
    case 'utility': return action(utility ? 'Simulate loss' : 'Restore feed', { cmd: 'utility.set', id, on: !utility });
    case 'generator': {
      const canStop = GEN_RUNNING.includes(gen) || ['start_delay', 'cranking', 'rest'].includes(gen);
      return <>
        {GEN_FAILED.includes(gen) ? action('Reset alarm', { cmd: 'gen.reset', id }) :
          canStop ? action('Stop', { cmd: 'gen.stop', id }) : action('Start', { cmd: 'gen.start', id })}
        {action('Auto', { cmd: 'gen.auto', id })}
      </>;
    }
    case 'ats':
      return v.automatic ? action('Manual mode', { cmd: 'ats.mode', id, to: 'manual' }) : <>
        {action('Auto', { cmd: 'ats.mode', id, to: 'auto' })}
        {action('Normal', { cmd: 'ats.transfer', id, to: 'normal' }, ats === 'normal')}
        {action('Emergency', { cmd: 'ats.transfer', id, to: 'emergency' }, ats === 'emergency')}
      </>;
    case 'sts':
      return <>
        {action('Source 1', { cmd: 'sts.transfer', id, to: 's1' }, source === 's1')}
        {action('Source 2', { cmd: 'sts.transfer', id, to: 's2' }, source === 's2')}
      </>;
    case 'ups':
      return <>
        {action('Inverter', { cmd: 'ups.set', id, to: 'inverter' }, want === 'inverter')}
        {action('Bypass', { cmd: 'ups.set', id, to: 'bypass' }, want === 'bypass')}
        {action('Off', { cmd: 'ups.set', id, to: 'off' }, want === 'off')}
      </>;
    case 'load':
      return (
        <form className="load-set" onSubmit={(e) => {
          e.preventDefault();
          apply({ cmd: 'load.set', id, kw: Number(new FormData(e.currentTarget).get('kw')) });
        }}>
          <input key={load} aria-label="Load in kilowatts" name="kw" type="number" min="0" step="any" defaultValue={load} required /> kW
          <button className="tool outline">Set load</button>
        </form>
      );
    default: return null;
  }
}

function Selection({ id }: { id: string }) {
  const model = useSession((s) => s.model);
  const select = useSession((s) => s.select);
  const view = useSession((s) => s.views[id]);
  const edge = useSession((s) => s.edges[id]);
  const group = useSession((s) => s.groups[id]);
  const mode = useSession((s) => s.views[id] ? modeOf(s.views[id], s.plant.state) : null);
  const info = describe(model, id);
  const wire = model.edges.get(id);
  const equipment = model.assemblies.get(id);
  const description = info ? [info.title, ...info.ratings].join(' · ') : 'Connection';
  const label = info?.tag ?? (wire ? tagOf(model, wire.from) + ' → ' + tagOf(model, wire.to) : id);
  const meter = view ?? edge;
  return (
    <div className="selection">
      <div className="identity">
        <button className="tool square" title="Clear selection (Esc)" aria-label="Clear selection" onClick={() => select(null)}><X /></button>
        <div><strong title={label}>{label}</strong><small title={description}>{description}</small></div>
      </div>
      <dl>
        <Metric label="Model state"><ToneLabel tone={(view ?? edge ?? group).tone} view={view} /></Metric>
        {mode && <Metric label={view.position ? 'Position' : 'Mode'}>{mode}</Metric>}
        {meter && <Metric label="Power">{meter.kwKnown ? kw(meter.kw) : 'Unknown'}</Metric>}
        {view && <Metric label="Current">{view.loadKnown ? amps(view.amps) : 'Unknown'}</Metric>}
        {group && <Metric label="Live terminals">{group.live} / {group.total}</Metric>}
      </dl>
      {view?.operate && <div className="operations"><Operations v={view} /></div>}
      {wire && <div className="operations">
        <button className="tool outline" onClick={() => select(wire.from)}>From {tagOf(model, wire.from)}</button>
        <button className="tool outline" onClick={() => select(wire.to)}>To {tagOf(model, wire.to)}</button>
      </div>}
      {equipment && (
        <label className="choice inside">
          <select aria-label="Find equipment in this assembly" value="" onChange={(e) => select(e.target.value)}>
            <option disabled value="">View equipment</option>
            {[...equipment.buses, ...equipment.devices].map((x) => <option key={x} value={x}>{tagOf(model, x)}</option>)}
          </select>
          <ChevronDown />
        </label>
      )}
    </div>
  );
}

export function Inspector({ open }: { open(p: 'find' | 'events' | 'findings'): void }) {
  const selected = useSession((s) => s.selected);
  const events = useSession((s) => s.events.length);
  const count = useSession((s) => s.solution.findings.length + s.issues.length + s.model.unchecked.length);
  const warn = useSession((s) => s.solution.findings.some((f) => f.severity !== 'info') || s.issues.some((i) => i.severity !== 'info') || s.model.unchecked.length > 0);
  return (
    <section className="inspector" aria-label="Simulation inspector">
      {selected ? <Selection id={selected} key={selected} /> : <Overview find={() => open('find')} />}
      <div className="logs">
        <button className="tool" onClick={() => open('events')}><HistoryIcon />Events <span>{events}</span></button>
        <button className={'tool' + (warn ? ' caution' : '')} onClick={() => open('findings')}><CircleAlert />Findings <span>{count}</span></button>
      </div>
    </section>
  );
}

export function Latest({ open }: { open(): void }) {
  const last = useSession((s) => s.events.at(-1));
  const refused = useSession((s) => s.refused);
  const running = useSession((s) => s.running);
  const label = useSession((s) => last ? tagOf(s.model, last.id) : '');
  const message = refused?.reason ?? (last ? [timeOf(last.t), label, last.text].filter(Boolean).join(' · ') : '');
  return (
    <button className="latest" onClick={open} aria-label="Open event log">
      {message && <span title={message} className={refused ? 'caution' : ''} aria-live="polite">{message}</span>}
      {running ? <Activity /> : <CirclePause />} {running ? 'Running' : 'Paused'}
    </button>
  );
}

export function Finder({ close }: { close(): void }) {
  const [text, setText] = useState('');
  const model = useSession((s) => s.model);
  const store = useSessionStore();
  const items = useMemo(() => [
    ...Array.from(model.nodes, ([id, n]) => ({ id, tag: n.tag, type: typeWord(n.node.type), name: n.node.name })),
    ...Array.from(model.assemblies, ([id, a]) => ({ id, tag: a.tag, type: 'Assembly', name: a.name })),
  ], [model]);
  const query = text.trim().toLowerCase();
  const results = items.filter(({ id, tag, type, name }) => [id, tag, type, name].join(' ').toLowerCase().includes(query));
  const choose = (id: string) => { store.getState().select(id); close(); };
  return (
    <Dialog title="Find equipment" close={close}>
      <label className="search">
        <Search />
        <input type="search" aria-label="Search by tag, name or type" placeholder="Tag, name or type" value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) choose(results[0].id);
          }} />
      </label>
      <div className="entries">
        {!results.length && <p>No matching equipment. Try a shorter tag.</p>}
        {results.map(({ id, tag, type, name }) => (
          <button key={id} onClick={() => choose(id)}>
            <b>{tag}</b><span>{name || type}</span><ChevronRight />
          </button>
        ))}
      </div>
    </Dialog>
  );
}

type Log = 'events' | 'findings';
export function History({ initial, close }: { initial: Log; close(): void }) {
  const [list, setList] = useState(initial);
  const events = useSession((s) => s.events);
  const issues = useSession((s) => s.issues);
  const findings = useSession((s) => s.solution.findings);
  const model = useSession((s) => s.model);
  const select = useSession((s) => s.select);
  const rows = list === 'events' ?
    events.slice().reverse().map((e) => ({ label: timeOf(e.t), text: e.text, kind: e.kind, ids: [e.id] })) :
    [...findings, ...issues, ...model.unchecked.map((item) => ({
      ids: [item.id], severity: 'warning', text: 'Unconfirmed reading. Check this item in the diagram editor.',
    }))].map((f) => ({ label: titleCase(f.severity), text: f.text, kind: f.severity, ids: f.ids }));
  return (
    <Dialog title="Simulation log" close={close}>
      <div className="tabs">
        <button className="tool" aria-pressed={list === 'events'} onClick={() => setList('events')}>Events</button>
        <button className="tool" aria-pressed={list === 'findings'} onClick={() => setList('findings')}>Findings</button>
      </div>
      <div className="entries" key={list}>
        {!rows.length && <p>{list === 'events' ? 'No events yet. Changes to the simulation will appear here.' : 'No findings in the current model.'}</p>}
        {rows.map(({ label, text, kind, ids }, i) => {
          const target = ids.find((x) => model.nodes.has(x) || model.assemblies.has(x) || model.edges.has(x));
          return (
            <button key={i} disabled={!target} onClick={() => { if (target) { select(target); close(); } }}>
              <b data-kind={kind}>{label}</b>
              <span>{target && <strong>{tagOf(model, target)} </strong>}{text}</span>
              {target && <ChevronRight />}
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
