/**
 * Reads the words on a one-line: voltages, ratings, breaker sizes, cable text and tags.
 *
 * A line is cut into numbers, words and marks, and small rules then try to match at each place.
 * What no rule takes is kept in `rest`, so a caller can tell "480 V, 3P" from a sentence that
 * has a number in it.
 */
import type { LoadKind, NodeType, OneLineNode } from '@openline3d/core';

type Rating = NonNullable<OneLineNode['rating']>;

export interface Reading {
  rating: Rating;
  /** horsepower, when the text gives it */
  hp?: number;
  /** "N.O." or "NORMALLY OPEN" */
  normal?: 'open' | 'closed';
  /** a current transformer ratio such as 1200/5 */
  ct?: boolean;
  /** share of the text that the rules took, 0 to 1 */
  share: number;
  /** words that no rule took */
  rest: string;
}

type Tok = { k: 'num'; v: number; s: string; glued?: boolean } | { k: 'word'; s: string } | { k: 'mark'; s: string };

const FIX: [RegExp, string][] = [
  [/[‐-―−]/g, '-'],
  [/[ØøΦφϕɸ∅]/g, ' PH '],
  [/[Δ∆]/g, ' DELTA '],
  [/\bA\.\s?I\.\s?C\.?/gi, 'AIC'],
  [/\bN\.\s?O\.?(?![A-Z0-9])/gi, 'NORMOPEN'],
  [/\bN\.\s?C\.?(?![A-Z0-9])/gi, 'NORMCLOSED'],
  [/\bNORMALLY[\s-]+OPEN(ED)?\b/gi, 'NORMOPEN'],
  [/\bNORMALLY[\s-]+CLOSED\b/gi, 'NORMCLOSED'],
  [/\bV\.?A\.?C\.?\b/gi, 'V'],
  [/(\d)\s?V\.?D\.?C\.?\b/gi, '$1VDC'],
];

function lex(input: string): Tok[] {
  let s = input;
  for (const [a, b] of FIX) s = s.replace(a, b);
  const out: Tok[] = [];
  const re = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)|([A-Za-z]+)|([^\sA-Za-z0-9])/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[1]) out.push({ k: 'num', v: Number(m[1].replace(/,/g, '')), s: m[1], glued: /[A-Za-z]/.test(s[m.index - 1] ?? '') });
    else if (m[2]) out.push({ k: 'word', s: m[2].toUpperCase() });
    else out.push({ k: 'mark', s: m[3]! });
  }
  return out;
}

const V_UNIT: Record<string, number> = { V: 1, VOLT: 1, VOLTS: 1, KV: 1000 };
const SYSTEM = [1.732, 2];
/** Two voltages of one system (480Y/277, 120/240), not the two sides of a transformer. */
const oneSystem = (a: number, b: number) => {
  const r = Math.max(a, b) / Math.min(a, b);
  return SYSTEM.some((x) => Math.abs(r - x) < 0.03) && Math.min(a, b) !== a ? Math.max(a, b) < 700 || Math.abs(r - 1.732) < 0.03 : SYSTEM.some((x) => Math.abs(r - x) < 0.03);
};

interface Volt {
  at: number;
  v: number;
  unit: number | null;
}

class Reader {
  readonly t: Tok[];
  readonly used: boolean[];
  /** a wye with its neutral, such as 480Y/277 */
  star = false;
  constructor(t: Tok[]) {
    this.t = t;
    this.used = t.map(() => false);
  }
  num(i: number): number | null {
    const t = this.t[i];
    return t?.k === 'num' ? t.v : null;
  }
  glued(i: number): boolean {
    const t = this.t[i];
    return t?.k === 'num' && !!t.glued;
  }
  word(i: number, ...any: string[]): boolean {
    const t = this.t[i];
    return t?.k === 'word' && any.includes(t.s);
  }
  mark(i: number, ...any: string[]): boolean {
    const t = this.t[i];
    return t?.k === 'mark' && any.includes(t.s);
  }
  take(a: number, b: number): void {
    for (let i = a; i < b; i++) this.used[i] = true;
  }

  /** One voltage: `480Y/277V`, `13.8 KV`, `277/480`. The unit may be missing and come later. */
  volt(i: number): Volt | null {
    const a = this.num(i);
    if (a === null) return null;
    let j = i + 1;
    let unit: number | null = null;
    const u = this.t[j];
    if (u?.k === 'word' && u.s in V_UNIT) {
      unit = V_UNIT[u.s]!;
      j++;
    }
    let wye = false;
    if (this.word(j, 'Y', 'GY', 'WYE', 'GRDY')) {
      wye = true;
      j++;
    }
    let v = a;
    if (this.mark(j, '/')) {
      const b = this.num(j + 1);
      if (b !== null) {
        const bu = this.t[j + 2];
        const k = bu?.k === 'word' && bu.s in V_UNIT ? V_UNIT[bu.s]! : null;
        const av = a * (unit ?? k ?? 1),
          bv = b * (k ?? unit ?? 1);
        if ((k !== null || unit !== null || wye) && (wye || oneSystem(av, bv))) {
          v = Math.max(av, bv) / (k ?? unit ?? 1);
          // both voltages of a wye stand there because its neutral is used
          if (wye && oneSystem(av, bv)) this.star = true;
          return { at: j + (k === null ? 2 : 3), v, unit: k ?? unit };
        }
      }
    }
    return { at: j, v, unit };
  }
}

const near = (a: number, list: number[]) => list.some((x) => Math.abs(a - x) / x < 0.02);
/** Voltages that are used as they are. A bare number counts as a voltage only when it is one of these. */
const USUAL = [
  120, 208, 220, 230, 240, 277, 347, 380, 400, 415, 480, 600, 690, 2400, 4160, 4800, 6600, 6900, 7200, 11000, 12000, 12470, 13200, 13800, 20000, 22000, 24900, 25000, 26400, 33000,
  34500, 46000, 69000, 115000, 138000,
];

export function read(text: string): Reading {
  const r = new Reader(lex(text));
  const n = r.t.length;
  const rating: Rating = {};
  const out: Reading = { rating, share: 0, rest: '' };
  let switchA = false;

  const setVolts = (v: number, second: boolean) => {
    if (v < 24 || v > 800_000) return;
    if (!second) rating.v ??= v;
    else if (rating.v !== undefined) rating.vSecondary ??= v;
    else rating.vSecondary ??= v;
  };

  for (let i = 0; i < n; ) {
    const start = i;
    const x = r.num(i);
    if (x === null) {
      const w = r.t[i]!;
      if (r.word(i, 'NORMOPEN')) out.normal = 'open';
      else if (r.word(i, 'NORMCLOSED')) out.normal = 'closed';
      else if (r.word(i, 'PF', 'COS')) {
        let j = i + 1;
        while (r.mark(j, '=', ':') || r.word(j, 'PH', 'PHI', 'OF')) j++;
        const pf = r.num(j);
        const share = pf !== null && pf > 1 && pf <= 100 && r.mark(j + 1, '%');
        if (pf !== null && ((pf >= 0.3 && pf <= 1) || share)) {
          rating.pf ??= share ? pf / 100 : pf;
          i = j + (share ? 2 : 1);
          r.take(start, i);
          continue;
        }
        i++;
        continue;
      } else if (r.word(i, 'Z', 'IZ', 'IMP', 'IMPEDANCE') || (w.s === '%' && r.word(i + 1, 'Z', 'IZ', 'IMP'))) {
        let j = i + (w.s === '%' ? 2 : 1);
        while (r.mark(j, '=', ':', '%') || r.word(j, 'OF')) j++;
        const z = r.num(j);
        if (z !== null && z > 0 && z < 30 && (r.mark(j + 1, '%') || w.s === '%' || r.mark(i + 1, '='))) {
          rating.zPct ??= z;
          j++;
          if (r.mark(j, '%')) j++;
          r.take(start, j);
          i = j;
          continue;
        }
        i++;
        continue;
      } else {
        i++;
        continue;
      }
      r.take(start, i + 1);
      i++;
      continue;
    }
    if (x <= 0) {
      i++;
      continue;
    }

    // ---- voltages, one or a pair
    const a = r.volt(i);
    if (a) {
      let j = a.at;
      while (r.word(j, 'DELTA', 'D', 'WYE', 'Y', 'GRD', 'GND', 'L')) j++;
      const sep = r.mark(j, '-', '/', ':') || r.word(j, 'TO');
      const b = sep ? r.volt(j + 1) : null;
      // the unit may stand on the second one only: 13.8-4.16KV, 480-208Y/120V
      const bu = b?.unit ?? null;
      if (b && bu !== null) {
        const va = a.v * (a.unit ?? bu),
          vb = b.v * bu;
        const plausible = a.unit !== null || near(va, USUAL) || a.v * 1000 === va;
        if (plausible && va >= 100 && vb >= 24 && (near(va, USUAL) || a.unit !== null)) {
          if (oneSystem(va, vb) && r.mark(j, '/')) setVolts(Math.max(va, vb), false);
          else {
            setVolts(va, false);
            setVolts(vb, true);
          }
          r.take(start, b.at);
          i = b.at;
          continue;
        }
      }
      if (a.unit !== null) {
        if (rating.v === undefined) setVolts(a.v * a.unit, false);
        else if (rating.vSecondary === undefined && Math.abs(rating.v - a.v * a.unit) > 1 && !oneSystem(rating.v, a.v * a.unit)) setVolts(a.v * a.unit, true);
        r.take(start, a.at);
        i = a.at;
        continue;
      }
    }

    // ---- number, then unit
    let j = i + 1;
    if (r.mark(j, '-') && r.word(j + 1, 'P', 'POLE', 'PH', 'PHASE', 'WIRE', 'W', 'KVA', 'KW', 'A', 'AMP')) j++;
    if (r.mark(j, '/') && r.num(j + 1) !== null) {
      const b = r.num(j + 1)!;
      // 750/1000 KVA: a transformer with and without fans. The first is its own rating.
      const u = r.t[j + 2];
      if (u?.k === 'word' && ['KVA', 'MVA', 'KW'].includes(u.s) && b > x) {
        const k = u.s === 'MVA' ? 1000 : 1;
        if (u.s === 'KW') rating.kw ??= x;
        else rating.kva ??= x * k;
        r.take(start, j + 3);
        i = j + 3;
        continue;
      }
      if (b === 5 && x >= 25 && x % 5 === 0 && !r.word(j + 2, 'P', 'POLE')) {
        out.ct = true;
        r.take(start, j + 2);
        i = j + 2;
        continue;
      }
      // 600/3/400/N3R: amps, poles, fuse and case of a disconnect
      if (b >= 1 && b <= 4 && x >= 15 && x <= 6000 && x % 5 === 0 && r.mark(j + 2, '/')) {
        rating.a ??= x;
        rating.poles ??= b;
        const f = r.num(j + 3);
        let e = j + 2;
        if (f !== null && f >= 15 && f <= x) {
          if (f < x) {
            rating.frameA ??= x;
            rating.a = f;
          }
          e = j + 4;
        } else if (r.word(j + 3, 'NF', 'F')) e = j + 4;
        if (r.mark(e, '/')) {
          if (r.word(e + 1, 'NEMA', 'N')) e += 2;
          else if (r.num(e + 1) !== null) e += 1;
          if (r.num(e) !== null) e++;
          if (r.word(e, 'R', 'X')) e++;
        }
        r.take(start, e);
        i = e;
        continue;
      }
      // 400/3: amps and poles
      if (b >= 1 && b <= 4 && x >= 15 && x <= 6000 && x % 5 === 0 && (r.word(j + 2, 'P', 'POLE') || j + 2 >= n)) {
        rating.a ??= x;
        rating.poles ??= b;
        const e = r.word(j + 2, 'P', 'POLE') ? j + 3 : j + 2;
        r.take(start, e);
        i = e;
        continue;
      }
    }
    const u = r.t[j];
    let ok = false;
    if (u?.k === 'word') {
      ok = true;
      let e = j + 1;
      const after = (...w: string[]) => {
        let q = e;
        while (r.mark(q, '.', ',')) q++;
        if (!r.word(q, ...w)) return false;
        e = q + 1;
        return true;
      };
      switch (u.s) {
        case 'A':
        case 'AMP':
        case 'AMPS':
        case 'AMPERE':
        case 'AMPERES':
          // `MCC-XP2A` is a name; amperes do not start in the middle of a word
          if (x < 1 || (x < 15 && r.glued(start))) ok = false;
          else if (x >= 10_000 && r.word(e, 'IC')) rating.ka ??= x / 1000;
          else if (after('FRAME', 'FR')) rating.frameA ??= x;
          else if (after('AIC', 'SYM', 'RMS') && x >= 5000) rating.ka ??= x / 1000;
          else {
            after('TRIP', 'BUS', 'MCB', 'MLO', 'MAIN', 'MB', 'CB', 'FUSE');
            rating.a ??= x;
          }
          break;
        case 'AT':
          // `4 AT 12 FEET` is a sentence
          if (x < 10) ok = false;
          else rating.a = x;
          break;
        case 'AS':
          switchA = true;
          rating.frameA ??= x;
          break;
        case 'AF':
          // 200AS/150AF is a switch and its fuse; 1600AF/1200AT a frame and its trip
          if (switchA) rating.a = x;
          else rating.frameA ??= x;
          break;
        case 'KA':
        case 'KAIC':
        case 'KAICS':
          after('IC', 'AIC', 'SYM', 'RMS', 'SCCR', 'WITHSTAND', 'BRACING');
          rating.ka ??= x;
          break;
        case 'K':
          if (after('AIC')) rating.ka ??= x;
          else ok = false;
          break;
        case 'E':
          // 600E is a fuse size
          if (x < 5 || x > 1200 || r.word(e, 'O')) ok = false;
          else rating.a ??= x;
          break;
        case 'AIC':
          rating.ka ??= x >= 1000 ? x / 1000 : x;
          break;
        case 'KVA':
          rating.kva ??= x;
          break;
        case 'MVA':
          rating.kva ??= x * 1000;
          break;
        case 'KW':
          rating.kw ??= x;
          break;
        case 'MW':
          rating.kw ??= x * 1000;
          break;
        case 'HP':
          out.hp ??= x;
          break;
        case 'HZ':
          rating.hz ??= x;
          break;
        case 'P':
        case 'POLE':
        case 'POLES':
          if (Number.isInteger(x) && x <= 4) rating.poles ??= x;
          else ok = false;
          break;
        case 'PH':
        case 'PHASE':
          if (x === 1 || x === 3) rating.phases ??= x;
          else ok = false;
          break;
        case 'W':
        case 'WIRE':
          if (x === 2 || x === 3 || x === 4) rating.wires ??= x;
          else ok = false;
          break;
        case 'PF':
          if (x > 0 && x <= 1) rating.pf ??= x;
          else ok = false;
          break;
        case 'VDC':
          break;
        default:
          ok = false;
      }
      if (ok) {
        r.take(start, e);
        i = e;
        continue;
      }
    }
    if (r.mark(j, '%') && x >= 30 && x <= 100 && r.word(j + 1, 'PF')) {
      rating.pf ??= x / 100;
      r.take(start, j + 2);
      i = j + 2;
      continue;
    }
    if (r.mark(j, '%') && x < 30) {
      if (r.word(j + 1, 'Z', 'IZ', 'IMP', 'IMPEDANCE')) {
        rating.zPct ??= x;
        r.take(start, j + 2);
        i = j + 2;
        continue;
      }
    }
    i++;
  }

  if (r.star && rating.v !== undefined) {
    rating.phases ??= 3;
    if (rating.phases === 3) rating.wires ??= 4;
  }
  if (rating.frameA !== undefined && rating.a === undefined) {
    rating.a = rating.frameA;
    delete rating.frameA;
  } else if (rating.frameA === rating.a) delete rating.frameA;

  let took = 0,
    all = 0;
  const rest: string[] = [];
  r.t.forEach((t, i) => {
    if (t.k === 'mark') return;
    all += t.s.length;
    if (r.used[i]) took += t.s.length;
    else rest.push(t.s);
  });
  out.share = all ? took / all : 0;
  out.rest = rest.join(' ');
  return out;
}

// ------------------------------------------------------------------ cable

export interface Cable {
  sets?: number;
  /** wires in one set, without the ground */
  count?: number;
  size: string;
}
const SIZE = String.raw`(?:#\s?\d{1,2}\/0|#\s?\d{1,4}(?:\s?(?:KCMIL|MCM))?|\d\/0(?:\s?AWG)?|\d{3,4}\s?-?(?:KCMIL|MCM)|#?\s?\d{1,2}\s?AWG)`;

/** `4 sets 4#600 kcmil`, `(4) 3-1/C #500 MCM`, `3 #2/0 + 1 #6 GND IN 2" C`. Null when it is not cable text. */
export function cable(text: string): Cable | null {
  const s = text.toUpperCase().replace(/[‐-―]/g, '-').replace(/\s+/g, ' ');
  const size = new RegExp(SIZE).exec(s);
  if (!size) return null;
  const bare = /^#\s?\d+$/.test(size[0]);
  const mark = /KCMIL|MCM|AWG|\d\/0|\bSETS?\b|\bGND?\b|"\s?C\b|\/C\b|\bCOND|\bXHHW|\bTHWN|\bTHHN|\bCU\b|\bAL\b|\bEPR\b|\bMV-?105|\d\s?C\s?#/.test(s);
  const counted = /(^|[^A-Z0-9])\(?\d{1,2}\)?\s?-?\s?#/.test(s);
  // `#3` alone is a number of something, not a wire
  if (bare && !mark && !counted) return null;
  const out: Cable = { size: size[0].replace(/\s+/g, '') };
  const sets = /\(?(\d{1,2})\)?\s?-?\s?(?:SETS?|RUNS?|PARALLEL)\b/.exec(s);
  if (sets) out.sets = Number(sets[1]);
  const lead = /^\((\d{1,2})\)\s?(\d{1,2})\s?-?\s?(?:#|\/|\d\/C)/.exec(s);
  if (!sets && lead) out.sets = Number(lead[1]);
  const before = s.slice(0, size.index);
  const c = /(\d{1,2})\)?\s?(?:-\s?\d\/C|\/C|C|-)?\s?$/.exec(before);
  if (c) out.count = Number(c[1]);
  return out;
}

// ------------------------------------------------------------------ tags and what they mean

export interface Hint {
  type: NodeType;
  load?: LoadKind;
  /** 0 to 1 */
  sure: number;
}

const WORDS: [RegExp, Hint][] = [
  [/\b(AUTOMATIC|MANUAL|EMERGENCY)?\s*TRANSFER\s+SW(ITCH)?\b(?!GEAR)|\b[AM]TS\b/, { type: 'ats', sure: 0.95 }],
  [/\bSTATIC\s+(TRANSFER\s+)?SWITCH\b|\bSTS\b|\bSSTS\b/, { type: 'sts', sure: 0.95 }],
  [/\bUPS\b|\bUNINTERRUPT[AI]BLE\b/, { type: 'ups', sure: 0.95 }],
  [/\bPDU\b|\bPOWER\s+DISTRIBUTION\s+UNIT\b/, { type: 'pdu', sure: 0.95 }],
  [/\bRPP\b|\bREMOTE\s+POWER\s+PANEL\b/, { type: 'panel', sure: 0.95 }],
  [/\bBATTER(Y|IES)\b|\bBATT\b/, { type: 'battery', sure: 0.85 }],
  [/\bGEN(ERATOR|SET)?\b|\bGENSET\b|\bENGINE\s+GEN/, { type: 'generator', sure: 0.8 }],
  [/\bXFMR\b|\bTRANSF(ORMER)?\b|\bXFORMER\b/, { type: 'transformer', sure: 0.85 }],
  [/\bUTILITY\b|\bSERVICE\s+(ENTRANCE|DROP|LATERAL)\b|\bUTIL\b|\bPOWER\s+CO(MPANY)?\b|\b(EXISTING|INCOMING)\s+(UTILITY|SERVICE)\b/, { type: 'utility', sure: 0.8 }],
  [/\b(CHILLER|CHLR)\b/, { type: 'load', load: 'chiller', sure: 0.85 }],
  [/\b(CRAH|CRAC|CRAHU|AHU|AIR\s+HANDL\w*)\b/, { type: 'load', load: 'crah', sure: 0.85 }],
  [/\bPUMPS?\b/, { type: 'load', load: 'pump', sure: 0.8 }],
  [/\b(ELEVATOR|ELEV|ESCALATOR)\b/, { type: 'load', load: 'elevator', sure: 0.85 }],
  [/\b(EV|VEHICLE)\s*(CHARG\w*|STATION)\b|\bEVSE\b/, { type: 'load', load: 'ev-charger', sure: 0.85 }],
  [/\bLOAD\s*BANK\b/, { type: 'load', load: 'load-bank', sure: 0.9 }],
  [/\b(LIGHTING|LTG|LIGHTS?|LUMINAIRE)\b(?!.*\bPANEL)/, { type: 'load', load: 'lighting', sure: 0.7 }],
  [/\b(RACK|CABINET)\s*ROW\b|\bRACKS?\b|\bIT\s+LOAD\b/, { type: 'load', load: 'rack-row', sure: 0.8 }],
  [/\b(MOTOR|FAN|COMPRESSOR|BLOWER|CONVEYOR|CRUSHER)\b/, { type: 'load', load: 'motor', sure: 0.75 }],
  // `UPS input switchboard` and `generator switchgear` are lineups, so these win over the words above
  [/\bPARALLELING\s+(SWITCH)?GEAR\b/, { type: 'bus', sure: 0.96 }],
  [/\bSWITCH(GEAR|BOARD)\b|\bSWGR\b|\bSWBD\b|\bMOTOR\s+CONTROL\s+CENT(ER|RE)\b/, { type: 'bus', sure: 0.96 }],
  [/\bMCC\b|\bSUBSTATION\b|\bBUS(WAY|DUCT)?\b/, { type: 'bus', sure: 0.7 }],
  [/\bCONTROL\s+PANEL\b/, { type: 'panel', sure: 0.88 }],
  [/\bPANEL(BOARD)?S?\b|\bPNL\b|\bLOAD\s*CENTER\b/, { type: 'panel', sure: 0.85 }],
  [/\bDISCONNECT\b|\bDISC\b|\bSAFETY\s+SWITCH\b|\bLOAD\s*BREAK\b/, { type: 'switch', sure: 0.7 }],
  [/\bBREAKER\b|\bBKR\b|\bMCCB\b|\bMCB\b|\bACB\b|\bVCB\b|\bC\/B\b/, { type: 'breaker', sure: 0.75 }],
  [/\bFUSE[SD]?\b/, { type: 'fuse', sure: 0.6 }],
  [/\b(POINT\s+OF\s+(SERVICE|DELIVERY|(INTER)?CONNECTION)|(INTER)?CONNECTION\s+POINT|RISER\s+POLE|POWER\s+GRID)\b/, { type: 'utility', sure: 0.7 }],
  [/^(MAIN\s+)?SUPPLY\b(?!\s+(FAN|AIR))|^MAINS$/, { type: 'utility', sure: 0.6 }],
  [/\bBI-?FUEL\b/, { type: 'generator', sure: 0.7 }],
  [/\bINVERTER\b|^AC\s*\/?\s*DC$|^DC\s*\/?\s*AC$/, { type: 'ups', sure: 0.6 }],
  [/\bSOCKETS?\b|\b(WATER\s*)?HEATER\b/, { type: 'load', load: 'generic', sure: 0.55 }],
  // the same words on sheets in Spanish, Portuguese, French and German
  [/\bACOMETIDA\b|\bSUMINISTRO\b|\bRED\s+(EL[EÉ]CTRICA|P[UÚ]BLICA)\b|\bNETZEINSPEISUNG\b/, { type: 'utility', sure: 0.8 }],
  [/\bTABLEROS?\b|\bCUADRO\b|\bQUADRO\b|\bTABLEAU\b|\bVERTEILER\b/, { type: 'panel', sure: 0.8 }],
  [/\bTRANSFORMADOR\b|\bTRANSFORMATEUR\b|\bTRANSFORMATOR\b|\bTRAFO\b/, { type: 'transformer', sure: 0.85 }],
  [/\bGENERADOR\b|\bGERADOR\b|\bGROUPE\s+[EÉ]LECTROG[EÈ]NE\b/, { type: 'generator', sure: 0.8 }],
  [/\bINTERRUPTOR\b|\bDISJUNTOR\b|\bDISJONCTEUR\b/, { type: 'breaker', sure: 0.75 }],
  [/\bILUMINACI[OÓ]N\b|\bILUMINA[CÇ][AÃ]O\b|\b[EÉ]CLAIRAGE\b|\bBELEUCHTUNG\b/, { type: 'load', load: 'lighting', sure: 0.7 }],
  [/\bTOMACORRIENTES?\b|\bTOMADAS?\b|\bSTECKDOSEN?\b|\bAIRE\s+ACONDICIONADO\b/, { type: 'load', load: 'generic', sure: 0.6 }],
  [/\bBOMBAS?\b/, { type: 'load', load: 'pump', sure: 0.7 }],
  [/\b(SPACE\s+)?HEATERS?\b|\bRECEPTACLES?\b|\bEQUIPMENT\b|\bLOADS?\b|\bROOF[ -]?TOP\b|\bRTU\b/, { type: 'load', load: 'generic', sure: 0.5 }],
];
const PREFIX: [RegExp, Hint][] = [
  [/^(ATS|MTS|TS)[-_ .]?[A-Z]?\d/, { type: 'ats', sure: 0.95 }],
  [/^(STS|SSTS)[-_ .]?[A-Z]?\d/, { type: 'sts', sure: 0.95 }],
  [/^UPS([-_ .]|\d)/, { type: 'ups', sure: 0.95 }],
  [/^PDU([-_ .]|\d)/, { type: 'pdu', sure: 0.95 }],
  [/^RPP([-_ .]|\d)/, { type: 'panel', sure: 0.95 }],
  [/^(BAT|BATT|BATTERY)([-_ .]|\d|$)/, { type: 'battery', sure: 0.85 }],
  [/^(GEN|GENSET|EG|DG|G)[-_ .]?\d/, { type: 'generator', sure: 0.75 }],
  [/^(XFMR|XFR|TX|TR|TRF|T|SST|PMT)[-_ .]?[A-Z]?\d/, { type: 'transformer', sure: 0.8 }],
  [/^(CB|BKR|ACB|VCB|MCCB|MCB|52|HCB|GCB)[-_ .]?[A-Z0-9]/, { type: 'breaker', sure: 0.85 }],
  [/^(DS|DISC|SW|LIS|LBS|MOD)[-_ .]?\d/, { type: 'switch', sure: 0.75 }],
  [/^(FU|F)[-_ .]?\d/, { type: 'fuse', sure: 0.4 }],
  [/^(MSB|SWBD|SWGR|MSG|USS|SUB|MVS|MCC|DSB|BUS)([-_ .]|\d|$)/, { type: 'bus', sure: 0.7 }],
  [/^(LP|PP|DP|HP|RP|EP|MDP|SDP|PNL|PB|LC|DPH|HDP|LDP|EMDP|MP|CP|EDP|UDP)[-_ .]?[A-Z]?\d/, { type: 'panel', sure: 0.75 }],
  [/^(CH|CHLR)([-_ .]?\d|-[A-Z]\d?$)/, { type: 'load', load: 'chiller', sure: 0.7 }],
  [/^(CHWP|CWP|HWP|CDWP|PMP)([-_ .]?\d|-[A-Z]\d?$)/, { type: 'load', load: 'pump', sure: 0.65 }],
  [/^(P|SEP|FP|BP|SP)[-_ .]?\d/, { type: 'load', load: 'pump', sure: 0.55 }],
  [/^(CRAH|CRAC|AHU|MAU|FCU|CRU)[-_ .]?\d/, { type: 'load', load: 'crah', sure: 0.85 }],
  [/^(ELV|ELEV)[-_ .]?\d/, { type: 'load', load: 'elevator', sure: 0.85 }],
  [/^(EV|EVSE)[-_ .]?\d/, { type: 'load', load: 'ev-charger', sure: 0.7 }],
  [/^LB[-_ .]?\d/, { type: 'load', load: 'load-bank', sure: 0.7 }],
  [/^(M|MTR|CMP|EF|SF|RF|FAN|BLR|CT)[-_ .]?\d/, { type: 'load', load: 'motor', sure: 0.5 }],
  [/^(ROW|RACK)[-_ .]?[A-Z]?\d/, { type: 'load', load: 'rack-row', sure: 0.75 }],
  [/^(RTU|UH|EUH|WH|HTR)[-_ .]?\d/, { type: 'load', load: 'generic', sure: 0.6 }],
  [/^(UTIL|UTILITY)([-_ .]|\d|$)(?!.*\b(TRANSFORMER|XFMR)\b)/, { type: 'utility', sure: 0.85 }],
];

/** What kind of item a text names. */
export function hint(text: string): Hint | null {
  const s = text
    .toUpperCase()
    .replace(/[()"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const bare = s.replace(/^\(?(E|EX|N|R|EXIST|EXISTING|NEW)\)?[\s.]+/, '');
  let best: Hint | null = null;
  // `TO PANEL LP-1` names what comes next, which is still what stands at the end of that wire
  for (const [re, h] of PREFIX)
    if (re.test(bare)) {
      best = h;
      break;
    }
  for (const [re, h] of WORDS) if (re.test(s) && (!best || h.sure > best.sure)) best = h;
  return best;
}

const KIND_TAGS: [RegExp, NodeType][] = [
  [/^(GENERATOR|GEN[- ]?SET|GEN|EG|DG)/, 'generator'],
  [/^(XFMR|XFORMER|XFR|TRF|TRANSFORMER)/, 'transformer'],
  [/^UPS/, 'ups'],
  [/^(ATS|MTS)/, 'ats'],
  [/^(STS|SSTS)/, 'sts'],
  [/^(MCC|MSB|SWBD|SWGR|SWITCHBOARD|SWITCHGEAR)/, 'bus'],
  [/^(PNL|PANEL|PANELBOARD)/, 'panel'],
];

/**
 * The kind of equipment that a tag names: `GEN-L01`, `XFMR 2`, `PNL-L010`. Null for a tag that only
 * hints at one (`T-1`, `G-3`), and for a part of the equipment (`GEN-CB1`, `UPS-1 BYPASS`).
 */
export function tagKind(tag: string): NodeType | null {
  const up = tag.toUpperCase().trim();
  for (const [re, type] of KIND_TAGS) {
    const m = re.exec(up);
    if (!m) continue;
    const own = up.slice(m[0].length);
    if (!/^([-_.]+[A-Z0-9]|\d)[A-Z0-9#/-]{0,8}$|^[ #]+(NO\.? ?)?#?(\d[A-Z0-9-]{0,6}|[A-Z]{0,4}-?\d[A-Z0-9-]{0,4}|[A-Z])$/.test(own)) return null;
    return /(CB|BKR|BRKR|DISC|DS|SW|BUS|PNL|PANEL|FDR|MAIN|TIE|BYP|BATT?|CHGR|TB|LB)\d*$|^[-_. #]*(CB|BKR|DISC|SW|BUS|TO|ROOM|PNL|TAP)\b/.test(own) ? null : type;
  }
  return null;
}

/** Ratings that a kind of equipment does not have: a transformer in kW, a generator with two voltages. */
export function misfit(type: NodeType, r: Rating): string | null {
  if (type === 'transformer' && r.kw !== undefined && r.kva === undefined && r.vSecondary === undefined) return 'its size is in kW, and a transformer is rated in kVA';
  if (type === 'generator' && r.kva !== undefined && r.v !== undefined && r.vSecondary !== undefined) return 'it has two voltages, like a transformer';
  return null;
}

const STOP =
  /\b(THE|AND|OR|OF|FOR|WITH|SEE|NOTE|SHALL|BE|IS|ARE|TYPICAL|TYP|PER|BY|OTHERS|FROM|TO|EXISTING|REFER|SHEET|DWG|DETAIL|SCALE|CONDUIT|PROVIDED|CONNECT|ONLY|INCLUDE|DRAWN|CHECKED|DATE|REV|REVISION|APPROVED|TITLE|PROJECT|LEGEND|GROUND|ROUTING|INCOMING|CABLES|PROVIDE|MOUNT|INSTALL|REMOVE|RELOCATE|VERIFY|MANUFACTURER|FURNISHED?|MIN|MAX)\b/;

/** What stands on a label and is no name: `480-VOLT`, `3Ø, 4W`, `2500AAF`, `800AS/800AF (ELEV)`, `# PANELS 9 EA`, `30" MIN`. */
const SIZE_FIRST =
  /^((\(\d{1,2}\)\s?|\d{1,2}\s?[-X]\s?)?\d[\d.,/]*\s?-?\s?(K?V|K?VOLTS?|VAC|VDC|M?A|AMPS?|AA?[FST]|K?VA|MVA|[KM]VARS?|KW|KWH|HP|HZ|KA|KAIC|KJ|FLA|MCA|MOCP|LRA|RPM|GPM|CFM|BTUH?|TONS?|LBS|CYCLES|SEC|HRS?)(?![A-Z0-9-])|\d+[- ]?P\s?[-/]\s?\d+\s?A\b|(120|208|240|277|480|600|2400|4160|12470|13200|13800)\s?[-/ ]\s?(120|208|240|277|480|600)(Y?\/\d{3})?(?![A-Z0-9-])|\d+[- ]?(POLES?|WAY|CIRCUITS?|CKTS?|SPACES?)$|\d+(\s+\d+)+\s?A\b|[123]\s?-?(Ø|PH(ASE)?|W(IRE)?|P(OLE)?)(?![A-Z0-9-])|#\s*[A-Z]+\s+\d|\d+\s*=|\d+\s?("|FT\b|FEET\b|MM\b))/;

const STARTER = String.raw`(NEMA|STARTER|COMB(INATION|\.)?|MOTOR|MAGNETIC|CONTACTOR|FVNR|FVR|RVNR|RVSS|2S[12]W|MS)`;
/** `SIZE 1`, `NEMA SIZE 00 STARTER`, `FVNR SZ. 2`: how large a starter is, never which one. */
const STARTER_SIZE = new RegExp(String.raw`^(\(\w\)\s*)?(${STARTER}[\s,]+)*(SIZE|SZ)\.?\s?[-#:]?\s?(00|[0-9])(\s?1\/2)?([\s,]+${STARTER})*$`);
const STARTER_WORDS = new RegExp(String.raw`\b(SIZE|SZ)\.?\s?[-#:]?\s?(00|[0-9])\b|\b(FVNR|FVR|RVNR|RVSS|MOTOR STARTER|COMB(INATION|\.)? STARTER)\b`);

/** The words beside a breaker say that it starts a motor. */
export const saysStarter = (text: string): boolean => STARTER_WORDS.test(text.toUpperCase()) && !/\b(CONDUIT|CABLE|WIRE|FRAME|FUSE)S?\b/i.test(text);

/** What stands on a sheet with a number in it and is a size, a place, a rule or a count, whatever is drawn beside it. */
const NOTE_LIKE: readonly RegExp[] = [
  STARTER_SIZE,
  // the case of a device
  /^(NEMA\s?)?(1|3RX?|4X?|4SS|4XSS|12K?|7|9)(\s?(ENCL(OSURE)?|SS|NEMA))?$/,
  // the floor on which it stands
  /^((\d{1,2}(ST|ND|RD|TH)|FIRST|SECOND|THIRD|FOURTH|UPPER|LOWER|GROUND|TYP(ICAL)?)\s*)?(SUB-?\s?)?(FLOORS?|FLR|LEVEL|LVL|BASEMENT|BSMT|PENTHOUSE|MEZZANINE|MEZZ)\.?(\s?[A-Z]?\d{0,2})?$/,
  /^\d{1,2}(ST|ND|RD|TH|X)$/,
  // the rule that it follows
  /^(NEC|CEC|UL|IEEE|ANSI|NFPA|CSA|IEC|UBC|IBC|CBC|ASTM|OSHA|ASHRAE)[-\s]?(ART(ICLE|\.)?\s?|C)?\d{2,}[A-Z0-9.()-]*$/,
  // how many of it there are
  /^[A-Z]+\s+X\s?\d+$/,
  /^(QTY|QUANTITY)\b/,
  /^(ADD|DEDUCT)?\s?ALT(ERNATE)?\b.*\b(ITEM|BID|NO)\b/,
  /^(KEY)?NOTES?\b/,
  // what a bar is made of
  /^(BUS(BAR)?|BARRAS?)\s+(CU|AL|COPPER|ALUM(INUM)?)\b/,
];

const noted = (up: string): boolean => NOTE_LIKE.some((x) => x.test(up));

/** A size, a place, a rule or a count: no name for an item, also not where nothing better stands beside it. */
export const isNote = (text: string): boolean => {
  const up = text.toUpperCase().trim();
  return SIZE_FIRST.test(up) || noted(up);
};

/** How much a text looks like an equipment tag, 0 to 1, and the tag without its trimmings. */
export function asTag(text: string): { tag: string; sure: number } {
  let s = text.replace(/[‐-―]/g, '-').trim();
  s = s
    .replace(/^\((E|EX|N|R)\)\s*/i, '')
    // `E P-5`: the letter says that the panel exists
    .replace(/^(E|EX|N|R)\s+(?=[A-Z]{1,6}-?\d)/, '')
    // `PANEL "L"`: the marks around a name are no part of it. An inch sign stands behind a digit.
    .replace(/(^|[^\d])["“”]/g, '$1')
    .replace(/(^|\s)['‘’]|['‘’](?=\s|$)/g, '$1')
    .replace(/[:;,]+$/, '')
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .replace(/([A-Za-z]{2})\.$/, '$1')
    // `A.T.S.` is ATS
    .replace(/(?<![A-Z.])(?:[A-Z]\.){3,}/g, (m) => m.replace(/\./g, ''))
    .trim();
  const none = { tag: s, sure: 0 };
  // the vector group of a transformer: `Dyn11`, `YNd1`
  if (/^([DY]N?(yn|zn|d|y|z)\d{1,2}|(DYN|YYN|YNYN|YND|DZN)\d{1,2})$/.test(s)) return none;
  // `480Y/277`, `208GY/120V` and `12.47Y/7.2` are the voltages of a system
  if (/^\d{1,5}(\.\d+)?\s?(G|GRD)?Y\s?\/\s?\d{1,4}(\.\d+)?\s?(K?V)?\b/i.test(s)) return none;
  // `(MDP-1) 480V`: a name in brackets with its ratings behind it
  const held = /^\(([A-Z][A-Z0-9]*(?:[-_.][A-Z0-9]+)*)\)\s+(.+)$/i.exec(s);
  if (held && /\d/.test(held[1]!) && s.length < 80 && read(held[2]!).share > 0.85 && asTag(held[1]!).sure > 0.9) return { tag: held[1]!, sure: 0.88 };
  // `MSB-A 4000A 480V 65kAIC`: a tag with its ratings behind it on the same line
  const lead = /^([A-Z0-9]+(?:[-_./][A-Z0-9]+)*)[,:;]?\s+(.+)$/i.exec(s);
  if (lead && s.length < 160 && /[A-Z]/i.test(lead[1]!) && /\d|-/.test(lead[1]!) && read(lead[1]!).share < 0.9 && !cable(s) && read(lead[2]!).share > 0.6) {
    const t = asTag(lead[1]!);
    if (t.sure > 0.8) return { tag: t.tag, sure: 0.88 };
  }
  // `MSB 2000A 480V`: letters alone in front of nothing but ratings
  const head = /^([A-Z]{2,5})[,:]?\s+(\d.*)$/.exec(s);
  if (head && s.length < 80 && read(head[2]!).share > 0.85 && Object.keys(read(head[2]!).rating).some((k) => k === 'a' || k === 'v' || k === 'kva') && !isTypeWord(head[1]!))
    return { tag: head[1]!, sure: 0.8 };
  if (!s || s.length > 40) return none;
  const up = s.toUpperCase();
  if (SIZE_FIRST.test(up) || NO_NAME.test(up) || noted(up)) return none;
  // the first word of `TO PANEL LP-2`, when the rest stands on the next line
  if (/^(TO|FROM|AND|OR|FOR|OF|THE|WITH|VIA|PER)$/.test(up)) return none;
  const words = up.split(/\s+/);
  if (words.length > 5 || !/[A-Z]/.test(up)) return /^#\s?\d+$/.test(up) ? { tag: s, sure: 0.2 } : none;
  if (cable(s)) return none;
  // `600/3/600/N3R`: amps, poles, fuse and case
  if (/^\d{2,4}\/[1-4]P?(\/[A-Z0-9]+)*$/.test(up)) return none;
  // kinds of cable: `TECK 90`, `RW90`, `MC-HL`
  if (/^(ACWU|TECK|T?RWU?|XLPE|XHHW|THHN|THWN)[- ]?(75|90|105)?(-2)?$|^MC-HL$/.test(up)) return none;
  const r = read(s);
  if (r.share > 0.85) return none;
  if (/^(NEMA|IP|NOTE|SEE|TYPE|FORM|CLASS|PHASE|SECTION|SHEET)[-_ .]?\d+[A-Z]?$/.test(up)) return none;
  if (
    /^(3PH|3P|2P|1P|FVNR|FVR|[BFGMT]PR|RVSS|RVNR|SSRV|VFD|HOA|MLO|MCB|LSI|LSIG|LSI\/G|GFI|GF|ST|EO|DO|AF|AT|NO|NC|N\.O\.?|N\.C\.?|LOAD|LINE|KVA|KV|KW|TYP\.?|WYE|DELTA|[A-Z])$/.test(
      up,
    )
  )
    return none;
  const code = /^[A-Z0-9]+([-_./#][A-Z0-9]+)*$/.test(up);
  const digit = /\d/.test(up);
  if (words.length === 1 && code) {
    if (digit && /[A-Z]/.test(up)) return { tag: s, sure: up.length <= 24 ? 0.95 : 0.6 };
    if (/^[A-Z]{2,}(-[A-Z0-9]+)+$/.test(up)) return { tag: s, sure: 0.85 };
    return { tag: s, sure: up.length <= 6 && s === up ? 0.5 : 0.25 };
  }
  if (STOP.test(up) || /^ALL\b/.test(up)) return none;
  // `PANEL 801`, `Transformer 1`, `MVS bus 2`, `MAIN NO.1`
  if (words.length <= 4 && digit && /(^|\s)(NO\.?\s?|#\s?)?[A-Z]{0,4}-?\d+[A-Z]{0,2}"?$/.test(up)) return { tag: s, sure: hint(up) ? 0.85 : 0.6 };
  if (words.length <= 3 && hint(up)) return { tag: s, sure: 0.4 };
  return { tag: s, sure: words.length <= 3 ? 0.2 : 0.1 };
}

/** Parts of a building, states and control words: these name no equipment, whatever stands around them. */
const NO_NAME =
  /^(WALL|ROOM|FLOOR|ROOF|GRADE|FINISHED GRADE|APRON|POLE|GROUND|GND|SIGNAL|SCADA|SPARE|SPACE|EXISTING|NEW|FUTURE|TYPICAL|INPUT|OUTPUT|OPEN|CLOSED?|(ACTIVE|PREFERRED|ALTERNATE) SOURCE)$/;

/** English words that stand on drawings in capitals, as short as a tag. */
const PLAIN_WORD =
  /^(WALL|MAIN|MAINS|IN|OUT|INPUT|OUTPUT|LOAD|LINE|GROUND|GND|SIGNAL|SCADA|METER|NORMAL|EMERGENCY|SPARE|SPACE|EXISTING|NEW|FUTURE|TYPICAL|SPD|TVSS|ROOM|FLOOR|ROOF|BLOWER|PUMP|FAN|MOTOR|HEATER|LIGHTS?|LIGHTING|APRON|POLE|GRADE|PAD|TIE|BYPASS|OPEN|CLOSED?|ON|OFF|AUTO|HAND|TRIP|ALARM|TEST|DG|GEN|GENSET|ATS|STS|UPS|PDU|RPP|MTS|BUS|PNL|XFMR|TX|CB|BKR|VCB|ACB|SOURCE|UTILITY|SERVICE|SITE|AREA|EAST|WEST|NORTH|SOUTH|TO|PULL|DOOR|WATER|FIRE|VALVE|ENERGY|PULSE|PURGE|DIST|PRI|SEC|KWH|STAGE|UNIT|TANK|LOCAL|REMOTE|START|STOP|RUN)$/;

/**
 * Why a tag may be no tag, or null when it has the shape of one: a code with a number, a letter at
 * its end (`TX-A`, `Main switchboard B`), or a short code of capitals that is no plain word.
 */
export function tagDoubt(tag: string): string | null {
  const up = tag.toUpperCase().trim();
  if ((up.match(/\d/g) ?? []).length >= 8 && up.length > 14) return 'it looks like the number of a drawing or a part';
  // `600S`, `225N`: amperes and a letter for the kind of circuit, as feeders are marked
  const feeder = /^(\d{2,4})[GNS]$/.exec(up);
  if (feeder && Number(feeder[1]) % 5 === 0) return 'it reads like the size of a feeder';
  if (/\d/.test(up)) {
    const own = up.split(/\s+/).filter((w) => /\d/.test(w) && !/^\d+(TP|P|DP|SP)$/.test(w));
    if (own.length && own.length <= 2 && !SIZE_FIRST.test(up)) return null;
    return 'it reads like a size or like several names';
  }
  if (/^[A-Z]{1,8}(-[A-Z]{1,8})+$/.test(up) && !up.split('-').every((w) => PLAIN_WORD.test(w) && w.length > 2)) return null;
  if (/\s[A-Z]{1,3}$/.test(up) && !PLAIN_WORD.test(up.split(/\s+/).pop()!) && hint(up)) return null;
  if (/^[A-Z]{2,5}$/.test(up) && up === tag.trim() && !PLAIN_WORD.test(up) && !isTypeWord(up)) return null;
  return 'it reads like a description';
}

const GENERIC =
  /^(MCCB|MCB|ACB|VCB|SF6|LVPCB|ICCB|RCCB|RCBO|ELCB|RCD|CB|BKR|BREAKER|CIRCUIT|SWITCH|SW|DISCONNECT|DISC|FUSED?|FUSES|FUSIBLE|NON-?FUSED|NF|LBS|SFU|TRIP|FRAME|AF|AT|SP|DP|TP|FP|SPN|TPN|SPST|DPST|TPST|POLES?|EDO|MDO|DRAW-?OUT|FIXED|MOUNTED|ELECTRICALLY|MANUALLY|OPERATED|LSI?G?|LS|ETU|STR|TMD|TM|SHUNT|MOLDED|MOULDED|CASE|VACUUM|AIR|POWER|INSULATED|HD|NEMA|IP|TYPE|CLASS|SIZE|RATED|TYP|TYPICAL|SPARE|SPACE|FUTURE|NEW|EXISTING|WITH|AND|IN|RMU|KVAR)$/i;

/** `K40`, `20T`, `65E`, `RK5`: the link in a fuse and its class. */
export const isFuseLink = (text: string): boolean => /^(\d{1,3}\s?[EKTX]|[KT]-?\d{1,3}|(CLASS\s+)?(RK-?[15]|CC|[JLT]))(\s+(LINK|FUSE)S?)?$/.test(text.toUpperCase().trim());

/** The bare name of a kind of equipment, which says nothing about which one it is. */
const KIND_ONLY =
  /^(THE\s+)?(TRANSFORMERS?|XFMR|XFORMER|GENERATOR|GENSET|MOTOR|LOAD|LOADS|PANEL|PANELBOARD|SUBPANEL|SWITCHBOARD|SWITCHGEAR|BREAKER|CIRCUIT BREAKER|FUSE|FUSES|SWITCH|DISCONNECT|DISCONNECT SWITCH|SAFETY SWITCH|BUS|BUSBAR|EQUIPMENT|PUMP|FAN|BATTERY|BATTERIES)$/i;

/** `MCCB TP`, `ACB 500 A, 4P`: what kind of device it is, not which one. A number of its own makes it a tag. */
export function isTypeWord(text: string): boolean {
  if (KIND_ONLY.test(text.trim())) return true;
  const rest = read(text)
    .rest.split(/\s+/)
    .filter((w) => /[A-Za-z]/.test(w));
  const own = text.split(/[\s,;/()]+/).some((w) => /\d/.test(w) && /[A-Za-z]/.test(w) && read(w).share < 0.6 && !/^(SF6|\d+(TP|P|DP|SP))$/i.test(w));
  const number = /\b(NO\.?|#)\s?\d+\b|\b\d+$/i.test(text) && read(text).share < 0.2;
  return !own && !number && rest.length > 0 && rest.every((w) => GENERIC.test(w));
}

/**
 * The one tag inside a longer text. CAD programs hand over a label of several lines as one
 * string: `PUMP CONTROL PANEL PCP-1 (BY VENDOR)`.
 */
export function innerTag(text: string): string {
  const words = text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[,;:]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length < 3 || words.length > 24) return '';
  const found = new Set<string>();
  words.forEach((x, i) => {
    if (
      !/^([A-Z]{1,6}-?\d{1,4}[A-Z]?|[A-Z]{2,6}-(?=\w*\d)[A-Z0-9]{2,5})$/i.test(x) ||
      /^(SHEET|SEE|NOTE|NEMA|TYPE|DWG|DETAIL|PER|CLASS|IP|DIV\w*|ZONE|TO|FROM|AND|&)$/i.test(words[i - 1] ?? '')
    )
      return;
    if (read(x).share > 0.5 || asTag(x).sure < 0.9) return;
    found.add(x);
  });
  return found.size === 1 ? [...found][0]! : '';
}

/** `MAIN LT PANEL (MLTP): 415 V, 3PH, 800 A busbar, 25 kA`: a bus with everything about it on one line. */
export function longBusLabel(text: string): { name: string; tag: string } | null {
  const m = /^([^:.;]{2,50}):\s/.exec(text);
  const h = m && hint(m[1]!);
  if (!h || !m || (h.type !== 'bus' && h.type !== 'panel') || text.length > 200) return null;
  const r = read(text).rating;
  if (r.a === undefined || r.v === undefined) return null;
  const short = /\(([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)\)\s*$/.exec(m[1]!)?.[1];
  const whole = asTag(m[1]!);
  return { name: m[1]!, tag: short ?? (whole.sure > 0.5 ? whole.tag : '') };
}

/** A sentence, a note or a title rather than a label. */
export const isProse = (text: string) => !longBusLabel(text) && wordy(text);
const wordy = (text: string) => (text.split(/\s+/).length >= 9 || (text.length > 60 && !cable(text))) && !(text.length < 120 && read(text).share > 0.4);

/** Ratings of a line without its tag, so that `SWGR-100A` is not a hundred amps. */
export function readPast(text: string): Reading {
  const t = asTag(text);
  return read(t.sure > 0.8 && /[A-Za-z].*-|-.*[A-Za-z]/.test(t.tag) ? text.replace(t.tag, ' ') : text);
}
