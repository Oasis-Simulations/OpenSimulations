/**
 * Graphic symbols after IEEE Std 315: breaker 9.4.1, drawout breaker 9.4.7, power breaker 9.4.4,
 * transformer 6.4.15. Each is drawn about 0,0 with the supply on top and turned by `dir`.
 * Strokes carry a class, not a colour: `ols-l` supply side, `ols-d` load side, `ols-k` body.
 */
import type { ReactNode } from 'react';
import type { SheetNode, SwitchPos } from '@openline3d/core';
import type { Glyph, Winding } from '@openline3d/layout';

export interface ArtProps {
  symbol: Glyph;
  dir: SheetNode['dir'];
  /** half width and half height as drawn on the sheet */
  hw: number;
  hh: number;
  position?: SwitchPos | null;
  /** winding marks, supply side first */
  windings?: readonly [Winding | null, Winding | null];
  /** taps on the supply and the load side, along the symbol, from its middle */
  ins?: readonly Tap[];
  outs?: readonly Tap[];
  /** selected input of a transfer switch, or null between positions */
  source?: string | null;
  upsMode?: 'inverter' | 'battery' | 'bypass' | 'off';
  /** a rack row or another load with two cords */
  rack?: boolean;
}
export interface Tap {
  /** port name of the input */
  port: string;
  at: number;
  /** tone of the wire that lands here, as a class */
  tone: string;
}

const TURN: Readonly<Record<SheetNode['dir'], number>> = { down: 0, left: 90, up: 180, right: -90 };

export function SymbolArt(p: ArtProps) {
  const turn = TURN[p.dir];
  return (
    <>
      <g transform={turn ? `rotate(${turn})` : undefined}>{draw(p)}</g>
      {p.symbol === 'mv-breaker' && (p.position === 'closed' ? <path className="ols-knock" d="M0 -4V4" /> : <circle className="ols-k" r={3.4} />)}
      {p.symbol === 'generator' && <Letter of="G" />}
      {p.symbol === 'motor' && <Letter of="M" />}
    </>
  );
}

/** The letter inside a round symbol is drawn, not written: as text it would be a part of the name of the item, "G GEN-1". */
const LETTERS = { G: 'M4.1 -3.1A4.9 4.9 0 1 0 4.6 2.4V.7H1', M: 'M-4.3 4.8V-4.8L0 1.6L4.3 -4.8V4.8' } as const;
const Letter = ({ of }: { of: keyof typeof LETTERS }) => <path className="ols-letter" d={LETTERS[of]} />;

function draw(p: ArtProps): ReactNode {
  switch (p.symbol) {
    case 'bus':
      return <rect className="ols-bar" x={-p.hw} y={-p.hh} width={2 * p.hw} height={2 * p.hh} rx={1} />;
    case 'breaker':
      return <Breaker position={p.position ?? 'closed'} lead={20} />;
    case 'drawout-breaker':
      return <Drawout position={p.position ?? 'closed'} />;
    case 'mv-breaker':
      return <Drawout position={p.position ?? 'closed'} square />;
    case 'starter':
      return <Starter position={p.position ?? 'closed'} />;
    case 'switch':
      return <Knife position={p.position ?? 'closed'} />;
    case 'fuse':
      return <Fuse position={p.position ?? 'closed'} />;
    case 'utility':
      return (
        <>
          <circle className="ols-l ols-fill" r={14} />
          <path className="ols-l" d="M-8 0q4 -9 8 0t8 0" />
        </>
      );
    case 'generator':
      return <circle className="ols-l ols-fill" r={14} />;
    case 'motor':
      return <circle className="ols-d ols-fill" r={14} />;
    case 'transformer':
      return <Transformer windings={p.windings} />;
    case 'battery':
      return (
        <>
          <path className="ols-l" d="M0 6V12" />
          <path className="ols-l ols-plate" d="M-10 -6H10M-10 2H10" />
          <path className="ols-l" d="M-5 -2H5M-5 6H5" />
        </>
      );
    case 'pdu':
      return (
        <>
          <rect className="ols-k ols-fill" x={-24} y={-24} width={48} height={48} />
          <path className="ols-l" d={`M0 -25V-6${humps(-12, -6, 3, 1)}`} />
          <path className="ols-d" d={`M0 25V6${humps(-12, 6, 3, -1)}`} />
        </>
      );
    case 'panel':
      return <Panel {...p} />;
    case 'load':
      return <path className="ols-d ols-solid" d="M0 -12V-1M-7 -1H7L0 12Z" />;
    case 'dual-load':
      return <DualLoad {...p} />;
    case 'ats':
      return <Transfer {...p} />;
    case 'sts':
      return <Transfer {...p} solid />;
    case 'ups':
      return <Ups {...p} />;
  }
}

/** A row of winding turns that starts at x, y. `way` 1 bulges down, -1 up. */
const humps = (x: number, y: number, n: number, way: 1 | -1, r = 4) => `M${x} ${y}${`a${r} ${r} 0 0 ${way > 0 ? 0 : 1} ${2 * r} 0`.repeat(n)}`;

function Breaker({ position, lead, reach = 7 }: { position: SwitchPos; lead: number; reach?: number }) {
  const closed = position === 'closed';
  const r = reach * 1.32;
  return (
    <>
      <path className="ols-l" d={`M0 ${-lead}V${-reach}`} />
      <path className="ols-d" d={`M0 ${reach}V${lead}`} />
      <path className={closed ? 'ols-l ols-blade' : 'ols-k ols-blade'} transform={closed ? undefined : `rotate(30 0 ${reach})`} d={`M0 ${-reach}A${r} ${r} 0 0 1 0 ${reach}`} />
      <circle className={closed ? 'ols-l ols-dot' : 'ols-l ols-fill'} cy={-reach} r={2} />
      <circle className={closed ? 'ols-d ols-dot' : 'ols-d ols-fill'} cy={reach} r={2} />
      {position === 'tripped' && <path className="ols-trip" d="M-9 -4l6 8M-3 -4l-6 8" />}
    </>
  );
}

function Drawout({ position, square }: { position: SwitchPos; square?: boolean }) {
  const out = position === 'racked-out';
  const closed = position === 'closed';
  // the fixed contact and the moving one: together when racked in, apart when racked out
  const gap = out ? 9 : 4;
  return (
    <>
      <path className="ols-l" d="M0 -25V-20M-5 -15L0 -20L5 -15" />
      <path className="ols-d" d="M0 25V20M-5 15L0 20L5 15" />
      <path className={out ? 'ols-k' : 'ols-l'} d={`M-5 ${-15 + gap}L0 ${-20 + gap}L5 ${-15 + gap}M0 ${-20 + gap}V${square ? -7 : -6}`} />
      <path className={out ? 'ols-k' : 'ols-d'} d={`M-5 ${15 - gap}L0 ${20 - gap}L5 ${15 - gap}M0 ${20 - gap}V${square ? 7 : 6}`} />
      {square ? (
        <>
          <rect className={closed ? 'ols-l ols-dot' : 'ols-k ols-fill'} x={-7} y={-7} width={14} height={14} />
          {position === 'tripped' && <path className="ols-trip" d="M-16 -4l6 8M-10 -4l-6 8" />}
        </>
      ) : (
        <Breaker position={out ? 'open' : position} lead={6} reach={6} />
      )}
    </>
  );
}

/** Combination starter: breaker or motor circuit protector, contactor, overload relay. */
function Starter({ position }: { position: SwitchPos }) {
  return (
    <>
      <g transform="translate(0 -20)">
        <Breaker position={position} lead={15} />
      </g>
      <path className="ols-d" d="M0 -5V-3M-6 -3H6M-6 3H6M0 3V9A4 4 0 0 0 0 17A4 4 0 0 1 0 25V35" />
    </>
  );
}

function Knife({ position }: { position: SwitchPos }) {
  const closed = position === 'closed';
  return (
    <>
      <path className="ols-l" d="M0 -20V-10" />
      <path className="ols-d" d="M0 10V20" />
      <path className={closed ? 'ols-l ols-blade' : 'ols-k ols-blade'} d={closed ? 'M0 10V-10' : 'M0 10L12 -7'} />
      <path className="ols-l" d="M-5 -10H5" />
      <circle className="ols-d ols-dot" cy={10} r={2.2} />
    </>
  );
}

function Fuse({ position }: { position: SwitchPos }) {
  const closed = position === 'closed';
  return (
    <>
      <path className="ols-l" d="M0 -20V-11" />
      <path className="ols-d" d="M0 11V20" />
      <g transform={closed ? undefined : 'rotate(40 0 11)'}>
        <rect className={closed ? 'ols-l ols-fill' : 'ols-k ols-fill'} x={-4.5} y={-11} width={9} height={22} />
        <path className={closed ? 'ols-l' : 'ols-k'} d="M0 -11V11" />
      </g>
    </>
  );
}

function Transformer({ windings }: { windings?: ArtProps['windings'] }) {
  return (
    <>
      <path className="ols-l" d={`M0 -25V-6${humps(-16, -6, 4, 1)}`} />
      <path className="ols-d" d={`M0 25V6${humps(-16, 6, 4, -1)}`} />
      {windings?.[0] && <Mark kind={windings[0]} y={-17} side="ols-l" />}
      {windings?.[1] && <Mark kind={windings[1]} y={17} side="ols-d" />}
    </>
  );
}
function Mark({ kind, y, side }: { kind: Winding; y: number; side: string }) {
  return (
    <g transform={`translate(-12 ${y})`}>
      {kind === 'delta' ? <path className={`${side} ols-thin`} d="M-4 3.5H4L0 -3.5Z" /> : <path className={`${side} ols-thin`} d="M0 0V4M0 0L-4 -3.5M0 0L4 -3.5" />}
      {kind === 'wye-g' && <path className={`${side} ols-thin`} d="M0 0H-5M-5 -2V2M-6.6 -1.1V1.1" />}
    </g>
  );
}

function Panel({ hw, hh, ins = [], outs = [] }: ArtProps) {
  const all = [...ins, ...outs].map((t) => t.at);
  const lo = Math.min(-8, ...all) - 3;
  const hi = Math.max(8, ...all) + 3;
  return (
    <>
      <rect className="ols-k ols-fill" x={-hw + 0.75} y={-hh + 0.75} width={2 * hw - 1.5} height={2 * hh - 1.5} />
      {ins.map((t, i) => (
        // two wires may land on one spot
        <path key={`i${i}`} className={t.tone} d={`M${t.at} ${-hh}V0`} />
      ))}
      {outs.map((t, i) => (
        <path key={`o${i}`} className="ols-l" d={`M${t.at} 0V${hh}`} />
      ))}
      <path className="ols-l ols-rail" d={`M${lo} 0H${hi}`} />
    </>
  );
}

function DualLoad({ hw, hh, ins = [], rack }: ArtProps) {
  return (
    <>
      <rect className="ols-k ols-fill" x={-hw + 0.75} y={-hh + 0.75} width={2 * hw - 1.5} height={2 * hh - 1.5} />
      {ins.map((t, i) => (
        <path key={i} className={`${t.tone} ols-solid`} d={`M${t.at} ${-hh}V${-hh + 4}M${t.at - 5} ${-hh + 4}h10l-5 8Z`} />
      ))}
      {rack && <path className="ols-k ols-thin" d={`M${-hw + 6} 4H${hw - 6}M${-hw + 6} 8H${hw - 6}`} />}
    </>
  );
}

const PORT_LETTER: Readonly<Record<string, string>> = { normal: 'N', emergency: 'E', s1: '1', s2: '2' };

/** Transfer switch. Mechanical: a blade between two contacts. Static: a pair of thyristors in each leg. */
function Transfer({ dir, ins = [], source, solid, symbol }: ArtProps & { solid?: boolean }) {
  const names = symbol === 'ats' ? ['normal', 'emergency'] : ['s1', 's2'];
  const legs = [-20, 20].map((at) => ins.find((t) => t.at === at));
  // an input that is not wired is still a pole of the switch
  const missing = names.filter((n) => !legs.some((l) => l?.port === n));
  const poles = legs.map((l, i) => ({ at: i ? 20 : -20, port: l?.port ?? missing.shift() ?? '', tone: l?.tone ?? 'ols-k' }));
  const on = poles.find((q) => q.port === source);
  return (
    <>
      <rect className="ols-k ols-fill" x={-34} y={-24} width={68} height={48} />
      {poles.map((q) => {
        const live = q === on;
        return (
          <g key={q.at}>
            {solid ? (
              <>
                <path className={q.tone} d={`M${q.at} -25V-16`} />
                <path className={`${q.tone} ${live ? 'ols-solid' : 'ols-fill'}`} d={`M${q.at - 5} -16h10l-5 8ZM${q.at - 5} -8h10`} />
                <path className={live ? q.tone : 'ols-k ols-thin'} d={`M${q.at} -8V8H0`} strokeDasharray={live ? undefined : '2 3'} />
              </>
            ) : (
              <>
                <path className={q.tone} d={`M${q.at} -25V-11`} />
                <circle className={`${q.tone} ${live ? 'ols-dot' : 'ols-fill'}`} cx={q.at} cy={-9} r={2.4} />
              </>
            )}
            <text
              className="ols-port"
              x={q.at + (q.at < 0 ? 11 : -11)}
              y={-13.5}
              transform={TURN[dir] ? `rotate(${-TURN[dir]} ${q.at + (q.at < 0 ? 11 : -11)} -16)` : undefined}
              aria-hidden
            >
              {PORT_LETTER[q.port]}
            </text>
          </g>
        );
      })}
      {!solid && <path className={`${on ? on.tone : 'ols-k'} ols-blade`} d={on ? `M0 11L${on.at * 0.93} -8` : 'M0 11V-10'} />}
      <path className="ols-d" d={solid ? 'M0 8V25' : 'M0 11V25'} />
      <circle className="ols-d ols-dot" cy={solid ? 8 : 11} r={2.2} />
    </>
  );
}

/** Rectifier, inverter, static switch and the line to the battery, the way a UPS block is drawn. */
function Ups({ hw, ins = [], upsMode }: ArtProps) {
  const ac = ins.filter((t) => t.port !== 'dc' || Math.abs(t.at) < hw);
  const input = ac.find((t) => t.port === 'input') ?? ac.find((t) => t.port !== 'bypass');
  const bypass = ac.find((t) => t.port === 'bypass');
  const dc = ins.find((t) => t.port === 'dc' && t !== input);
  const xi = input && Math.abs(input.at) > 15 ? input.at : bypass ? -Math.sign(bypass.at || 1) * 40 : -30;
  const xb = bypass ? bypass.at : -xi;
  const inTone = input?.tone ?? 'ols-k';
  const byTone = bypass?.tone ?? inTone;
  const onBypass = upsMode === 'bypass';
  const inverting = upsMode === 'inverter' || upsMode === 'battery';
  const dcTone = inverting ? 'ols-d' : 'ols-k';
  const side = dc ? Math.sign(dc.at) : 0;
  return (
    <>
      <rect className="ols-k ols-fill" x={-hw + 0.75} y={-34} width={2 * hw - 1.5} height={68} />
      <path className={inTone} d={input ? `M${input.at} -35V${input.at === xi ? -24 : -29}${input.at === xi ? '' : `H${xi}V-24`}` : ''} />
      <path className={byTone} d={bypass ? `M${xb} -35V-17` : `M${input?.at ?? 0} -29H${xb}V-17`} />
      {dc && Math.abs(dc.at) >= hw && <path className={dc.tone} d={`M${side * hw} 0H${xi + side * 1}`} />}
      <path className={dcTone} d={`M${xi} -7V7`} />
      <Converter x={xi} y={-15.5} from="ac" />
      <Converter x={xi} y={15.5} from="dc" />
      <path className={inverting ? 'ols-d' : 'ols-k'} d={`M${xi} 24V29H0`} />
      <path className={onBypass ? 'ols-d' : 'ols-k'} d={`M${xb} -8V29H0`} strokeDasharray={onBypass ? undefined : '3 3'} />
      <path className={`${byTone} ${onBypass ? 'ols-solid' : 'ols-fill'}`} d={`M${xb - 5.5} -17h11l-5.5 9ZM${xb - 5.5} -8h11`} />
      <path className="ols-d" d="M0 29V35" />
      <circle className="ols-d ols-dot" cy={29} r={2} />
    </>
  );
}
function Converter({ x, y, from }: { x: number; y: number; from: 'ac' | 'dc' }) {
  const wave = (cx: number, cy: number) => `M${cx - 4} ${cy}q2 -4 4 0t4 0`;
  const flat = (cx: number, cy: number) => `M${cx - 4} ${cy - 1.5}h8M${cx - 4} ${cy + 1.5}h8`;
  return (
    <>
      <path className="ols-k ols-fill ols-thin" d={`M${x - 14} ${y - 8.5}h28v17h-28ZM${x - 14} ${y + 8.5}l28 -17`} />
      <path className="ols-k ols-thin" d={from === 'ac' ? wave(x - 7, y - 3.5) + flat(x + 7, y + 4) : flat(x - 7, y - 4) + wave(x + 7, y + 4)} />
    </>
  );
}
