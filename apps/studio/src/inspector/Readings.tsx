import { kw, type Model, type OneLineNode } from '@openline3d/core';
import { useNode, useSession } from '@openline3d/session';
import { useStudio } from '../app/studio';
import { ATS_TIMERS, list, tagOf } from '../plant/words';
import { batteryOf, minutesText, wouldLast } from './battery-time';
import { currentText, noVoltage, outputVolts } from './load';

export function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="row">
      <dt>{name}</dt>
      <dd className="num">{children}</dd>
    </div>
  );
}

/** Percent as a bar. With `limit` the bar runs to 125 and has a mark at 100. */
export function Meter({ pct, name, limit }: { pct: number; name: string; limit?: boolean }) {
  const top = limit ? 125 : 100;
  return (
    <span
      className="meter"
      role="meter"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={top}
      aria-valuenow={Math.min(top, Math.round(pct))}
      aria-valuetext={`${Math.round(pct)}%`}
      data-limit={limit || undefined}
      data-over={(limit && pct > 100.5) || undefined}
    >
      <i style={{ width: `${Math.min(100, (pct / top) * 100)}%` }} />
    </span>
  );
}

/** "Disconnected, BCB-A is open" */
const apartText = (model: Model, open: readonly string[]) => `Disconnected, ${list(open.map((x) => tagOf(model, x)))} ${open.length > 1 ? 'are' : 'is'} open`;

/** What this kind of item has besides power: sources, timers, charge. What it is on stands with the controls. */
function Special({ node }: { node: OneLineNode }) {
  const { session } = useStudio();
  // timers and meters move without a new view, so follow the plant's own counter
  useSession((s) => s.tick);
  const s = session.getState();
  const { plant, model } = s;
  const st = plant.state;
  const id = node.id;
  if (node.type === 'generator') {
    const g = st.generators[id]!;
    if (!plant.positionKnown(id)) return <Row name="Speed, output, fuel">not known</Row>;
    return (
      <>
        <Row name="Mode">
          {g.mode === 'auto' ? 'Automatic' : 'Not in automatic'}
          {g.timer > 0 && `, ${g.timer.toFixed(1)} s left`}
        </Row>
        <Row name="Output">
          {outputVolts(g.v, model.nodes.get(id)!.vLoad)}, {g.hz.toFixed(1)} Hz
        </Row>
        <Row name="Fuel">{plant.fuelKnown(id) ? `${g.fuelPct.toFixed(0)}%` : 'not known'}</Row>
      </>
    );
  }
  if (node.type === 'ats') {
    const a = st.ats[id]!;
    const ends = plant.solution.nodes[id]!.terminals;
    const source = (k: 'normal' | 'emergency', ok: boolean) => (ends[k]!.unknown ? 'not known' : ok ? 'Good' : 'Not available');
    const known = plant.positionKnown(id);
    return (
      <>
        <Row name="Normal source">{source('normal', a.s1Ok)}</Row>
        <Row name="Emergency source">{source('emergency', a.s2Ok)}</Row>
        {known && a.timer && <Row name={ATS_TIMERS[a.timer.name]}>{a.timer.remaining.toFixed(1)} s</Row>}
        {known && a.startSignal && <Row name="Engine start signal">On</Row>}
      </>
    );
  }
  if (node.type === 'ups') {
    const u = st.ups[id]!;
    const b = batteryOf(s, id);
    if (b.is === 'apart') return <Row name="Battery">{apartText(model, b.open)}</Row>;
    if (b.is === 'unknown') return <Row name="Battery">not known</Row>;
    return (
      <>
        <Row name={u.mode === 'battery' ? 'Battery time' : 'Would last'}>
          {(u.mode === 'battery' ? minutesText : wouldLast)(b.minutes)}
          {b.typical && b.minutes !== null && ', typical'}
        </Row>
        <Row name="Battery">
          {b.charge === null ? (
            'charge not known'
          ) : (
            <>
              <Meter pct={b.charge * 100} name="Battery charge" /> {(b.charge * 100).toFixed(b.charge < 0.995 ? 1 : 0)}%
            </>
          )}
        </Row>
      </>
    );
  }
  if (node.type === 'battery') {
    const b = batteryOf(s, id);
    return (
      <>
        {b.is === 'apart' && <Row name="UPS">{apartText(model, b.open)}</Row>}
        {b.charge === null ? (
          <Row name="Charge">not known</Row>
        ) : (
          <Row name="Charge">
            <Meter pct={b.charge * 100} name="Battery charge" /> {(b.charge * 100).toFixed(1)}%
          </Row>
        )}
        {b.minutes !== null && (
          <Row name="At this load">
            {wouldLast(b.minutes)}
            {b.typical && ', typical'}
          </Row>
        )}
      </>
    );
  }
  return null;
}

export function Readings({ node }: { node: OneLineNode }) {
  const v = useNode(node.id)!;
  return (
    <dl className="rows">
      <Special node={node} />
      {v.tone === 'unknown' || !v.kwKnown ? (
        <Row name="Current, power">not known</Row>
      ) : (
        node.type !== 'battery' && (
          <>
            <Row name="Current, power">
              {currentText(v)}, {kw(v.kw)}
            </Row>
            {/* a share of a rating in amperes needs a current */}
            {v.pct !== null && !(noVoltage(v) && v.pct === 0) && (
              <Row name="Of rating">
                <Meter pct={v.pct} name="Percent of rating" limit /> {v.pct < 10 ? v.pct.toFixed(1) : Math.round(v.pct)}%
              </Row>
            )}
          </>
        )
      )}
    </dl>
  );
}
