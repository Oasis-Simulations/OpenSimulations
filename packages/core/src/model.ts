/**
 * The document with everything derived from it once: adjacency, roles, assemblies, nominal
 * voltages, sides and electrical terminals. Building it never changes the document.
 */
import {
  uncheckedOf,
  type Assembly,
  type AssemblyKind,
  type DeviceRole,
  type Issue,
  type NodeType,
  type OneLine,
  type OneLineEdge,
  type OneLineNode,
  type OneLineRating,
  type Unchecked,
} from './schema';

export const SWITCHING: ReadonlySet<NodeType> = new Set<NodeType>(['breaker', 'switch', 'fuse']);
/** Above this line-to-line voltage a system is medium voltage here (NEC and IEEE draw the line at 1000 V). */
export const MV_LIMIT = 1000;

export interface AssemblyInfo extends Omit<Assembly, 'tag' | 'name'> {
  tag: string;
  name: string;
  /** made here because the document did not name one */
  inferred: boolean;
  buses: string[];
  /** mains, generator breakers, ties, then feeders in document order */
  devices: string[];
  volts: number;
}

export interface NodeInfo {
  /** as in the document. A bus also has `ka`, `phases` and `wires` of its lineup, because those are what is printed beside it. */
  node: OneLineNode;
  /** the rating with what the lineup says for everything inside it: `ka`, `phases` and `wires`, where the item says nothing else */
  rating: OneLineRating;
  tag: string;
  role: DeviceRole | null;
  assembly: string | null;
  side: string | null;
  /** nominal line-to-line volts on the supply side and the load side */
  vLine: number;
  vLoad: number;
  /** 1 on a single-phase circuit, else 3. From the document, or worked out from what the node feeds or is fed by. */
  phases: 1 | 3;
  /** volt-amperes for one ampere in each line, on both sides: V on a single-phase circuit, 1.73 V on a three-phase one */
  vaLine: number;
  vaLoad: number;
  /** steps from the nearest source in the normal direction */
  depth: number;
}

/** An edge with the electrical terminals it lands on. */
export interface Link {
  edge: OneLineEdge;
  a: string;
  b: string;
}

export interface Model {
  doc: OneLine;
  nodes: Map<string, NodeInfo>;
  assemblies: Map<string, AssemblyInfo>;
  edges: Map<string, OneLineEdge>;
  incoming: Map<string, OneLineEdge[]>;
  outgoing: Map<string, OneLineEdge[]>;
  links: Link[];
  /** terminals of each node, supply side first */
  terminals: Map<string, string[]>;
  issues: Issue[];
  /** readings of an importer that nobody has confirmed. The one place to count them. */
  unchecked: Unchecked[];
}

export const T = (id: string, end: string) => `${id}#${end}`;
export const terminalNode = (t: string) => t.slice(0, t.lastIndexOf('#'));

/** Tag text used to sort: numbers inside tags sort as numbers. */
export const byTag = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

const ROLE_ORDER: Record<string, number> = { main: 0, generator: 1, tie: 2, isolation: 3, bypass: 4, feeder: 5, battery: 6 };

export function buildModel(doc: OneLine): Model {
  const issues: Issue[] = [];
  const incoming = new Map<string, OneLineEdge[]>();
  const outgoing = new Map<string, OneLineEdge[]>();
  const byId = new Map<string, OneLineNode>();
  const declared = new Map(doc.assemblies.map((a) => [a.id, a]));
  for (const n of doc.nodes) {
    byId.set(n.id, n.type === 'bus' ? inLineup(n, declared) : n);
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of doc.edges) {
    outgoing.get(e.from)?.push(e);
    incoming.get(e.to)?.push(e);
  }
  const type = (id: string) => byId.get(id)!.type;
  const up = (id: string) => incoming.get(id)!.map((e) => e.from);
  const down = (id: string) => outgoing.get(id)!.map((e) => e.to);
  const tagOf = (id: string) => byId.get(id)!.tag ?? id;

  // ---------------------------------------------------------------- roles
  const roles = new Map<string, DeviceRole | null>();
  /** what a generator feeds, with nothing else in between but devices */
  const onGenerator = fedBy('generator', (t) => (t === 'utility' || t === 'bus' ? 'none' : 'all'));
  for (const n of doc.nodes) {
    if (!SWITCHING.has(n.type)) {
      roles.set(n.id, n.role ?? null);
      continue;
    }
    const ups = up(n.id).map(type);
    const downs = down(n.id).map(type);
    let r: DeviceRole;
    if (n.role) r = n.role;
    else if (ups.includes('battery') || downs.includes('battery')) r = 'battery';
    else if (ups.length && up(n.id).every((x) => onGenerator.has(x))) r = 'generator';
    else if (ups.includes('bus') && downs.includes('bus') && n.normal === 'open') r = 'tie';
    else if (ups.includes('bus')) r = 'feeder';
    else if (downs.includes('bus')) r = 'main';
    else r = 'feeder';
    roles.set(n.id, r);
  }

  // ---------------------------------------------------------------- nominal volts
  const volts = new Map<string, { line: number; load: number }>();
  const isXfmr = (n: OneLineNode) =>
    n.type === 'transformer' || (n.type === 'pdu' && n.rating?.vSecondary !== undefined) || (n.type === 'ups' && n.rating?.vSecondary !== undefined);
  let queue: string[] = [];
  const setV = (id: string, end: 'line' | 'load', v: number) => {
    const n = byId.get(id)!;
    const cur = volts.get(id);
    const two = isXfmr(n);
    if (cur?.[end]) return;
    if (two) {
      const line = n.rating?.v ?? (end === 'line' ? v : (cur?.line ?? 0));
      const load = n.rating?.vSecondary ?? (end === 'load' ? v : (cur?.load ?? 0));
      volts.set(id, { line, load });
    } else volts.set(id, { line: n.rating?.v ?? v, load: n.rating?.v ?? v });
    queue.push(id);
  };
  for (const n of doc.nodes) {
    const v = n.type === 'bus' && !n.rating?.v && n.in ? declared.get(n.in)?.rating?.v : undefined;
    if (v) setV(n.id, 'line', v);
  }
  for (const n of doc.nodes) if (n.rating?.v || n.rating?.vSecondary) setV(n.id, n.rating.v ? 'line' : 'load', n.rating.v ?? n.rating.vSecondary!);
  // First with the power flow, then against it: a load between one line and the neutral has a lower
  // voltage than the panel, and must not hand it to the breaker above.
  for (const back of [false, true]) {
    queue = back ? [...volts.keys()] : queue;
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!;
      if (type(id) === 'battery') continue;
      const v = volts.get(id)!;
      for (const e of outgoing.get(id)!) if (v.load && e.port !== 'dc') setV(e.to, 'line', v.load);
      if (back) for (const e of incoming.get(id)!) if (v.line && e.port !== 'dc' && type(e.from) !== 'battery') setV(e.from, 'load', v.line);
    }
  }
  /** the poles of the last device before an item that says how many it has */
  const polesAbove = along<number | undefined>((id) => {
    const poles = SWITCHING.has(type(id)) ? byId.get(id)!.rating?.poles : undefined;
    const next = SWITCHING.has(type(id)) ? up(id)[0] : undefined;
    return poles !== undefined || !next ? { is: poles } : { next };
  });
  /** false where the system is known to have no neutral */
  const neutralAt = along<boolean>((id) => {
    const r = byId.get(id)!.rating;
    if (r?.wires) return { is: r.wires === 4 || (r.wires === 3 && r.phases === 1) };
    const next = isXfmr(byId.get(id)!) ? undefined : up(id)[0];
    return next ? { next } : { is: true };
  });
  // A load at 120 V on 208Y/120 V or at 277 V on 480Y/277 V stands between one line and the neutral.
  // Behind a three-pole device it is spread over the three lines, else it is on one of them.
  const oneLine = new Set<string>();
  const spread = new Map<string, number>();
  for (const e of doc.edges) {
    const a = volts.get(e.from)?.load;
    const b = volts.get(e.to)?.line;
    const n = byId.get(e.to)!;
    if (!a || !b || e.port === 'dc' || (n.type !== 'load' && n.type !== 'transformer') || n.rating?.phases || !lineToNeutral(a, b)) continue;
    if (n.type === 'load' && (polesAbove(e.from) ?? 1) >= 3) spread.set(e.to, a);
    else oneLine.add(e.to);
  }
  const single = singlePhase(doc, incoming, outgoing, byId, oneLine);
  for (const e of doc.edges) {
    const a = volts.get(e.from)?.load;
    const b = volts.get(e.to)?.line;
    if (!a || !b || e.port === 'dc' || type(e.from) === 'battery' || Math.abs(a - b) / Math.max(a, b) <= 0.06) continue;
    const ids = [e.id, e.from, e.to];
    if (!((single.has(e.to) || spread.has(e.to)) && lineToNeutral(a, b)))
      issues.push({
        severity: 'warning',
        code: 'voltage-mismatch',
        ids,
        text: `${tagOf(e.from)} is ${a} V but ${tagOf(e.to)} is ${b} V, and nothing between them changes the voltage.`,
      });
    else if (!neutralAt(e.from))
      issues.push({
        severity: 'warning',
        code: 'no-neutral',
        ids,
        text: `${tagOf(e.to)} is ${b} V, which is one line to the neutral of a ${a} V system, but ${tagOf(e.from)} has no neutral.`,
      });
  }
  const noV = doc.nodes.filter((n) => !volts.has(n.id) && n.type !== 'battery' && roles.get(n.id) !== 'battery').map((n) => n.id);
  if (noV.length)
    issues.push({
      severity: 'warning',
      code: 'no-voltage',
      ids: noV,
      text: `No voltage is given or can be worked out for ${noV.length === 1 ? tagOf(noV[0]!) : `${noV.length} items`}.`,
    });

  // ---------------------------------------------------------------- assemblies
  const assemblies = new Map<string, AssemblyInfo>();
  for (const a of doc.assemblies)
    assemblies.set(a.id, { ...a, tag: a.tag ?? a.id, name: a.name ?? a.tag ?? a.id, inferred: false, buses: [], devices: [], volts: a.rating?.v ?? 0 });
  const home = new Map<string, string | null>();
  for (const n of doc.nodes) if (n.in) home.set(n.id, n.in);
  for (const n of doc.nodes) {
    if (n.type !== 'bus' || home.has(n.id)) continue;
    const v = volts.get(n.id)?.line ?? 480;
    let id = `${n.id}:gear`;
    while (byId.has(id) || assemblies.has(id)) id += '_';
    const tag = n.tag ?? n.id;
    assemblies.set(id, {
      id,
      kind: guessAssembly(n, v),
      tag,
      name: n.name ?? tag,
      side: n.side,
      rating: n.rating,
      room: n.room,
      model: n.model,
      inferred: true,
      buses: [],
      devices: [],
      volts: v,
    });
    home.set(n.id, id);
  }
  // The document says where a device is mounted, or nobody does. A guess never puts one into a lineup
  // that the document describes; beside a bus without a lineup it stays with the bus, and is listed.
  const guessed = new Map<string, string[]>();
  const alone: string[] = [];
  for (const n of doc.nodes) {
    if (home.has(n.id) || !SWITCHING.has(n.type)) continue;
    const role = roles.get(n.id);
    const busUp = up(n.id).find((x) => type(x) === 'bus');
    const busDown = down(n.id).find((x) => type(x) === 'bus');
    const wantsDown = role === 'main' || role === 'generator';
    const bus = wantsDown ? (busDown ?? busUp) : (busUp ?? busDown);
    const gear = bus ? home.get(bus)! : null;
    const mine = gear !== null && assemblies.get(gear)!.inferred;
    home.set(n.id, mine ? gear : null);
    if (mine) guessed.set(gear, [...(guessed.get(gear) ?? []), n.id]);
    else if (gear !== null) alone.push(n.id);
  }
  if (guessed.size) {
    const count = [...guessed.values()].reduce((sum, x) => sum + x.length, 0);
    const where = [...guessed].map(([gear, x]) => `${x.length} at ${assemblies.get(gear)!.tag}`);
    issues.push({
      severity: 'info',
      code: 'lineup-guessed',
      ids: [...guessed.keys()],
      text: `Assumed: the one-line does not say in which lineup ${count === 1 ? 'one device is' : `${count} devices are`} mounted. ${count === 1 ? 'It is' : 'They are'} shown in one cabinet with the bus: ${some(where)}.`,
    });
  }
  if (alone.length)
    issues.push({
      severity: 'info',
      code: 'stands-alone',
      ids: alone,
      text: `${some(alone.map(tagOf))} ${alone.length === 1 ? 'is connected to a lineup but not built into it, so it stands' : 'are connected to a lineup but not built into it, so they stand'} in ${alone.length === 1 ? 'an enclosure of its own' : 'enclosures of their own'}.`,
    });
  for (const n of doc.nodes) {
    const a = home.get(n.id) ? assemblies.get(home.get(n.id)!) : undefined;
    if (!a) continue;
    if (n.type === 'bus') a.buses.push(n.id);
    else a.devices.push(n.id);
    if (!a.volts) a.volts = volts.get(n.id)?.line ?? 0;
    if (!a.side && n.side) a.side = n.side;
  }
  for (const a of assemblies.values()) {
    const index = new Map(a.devices.map((d, i) => [d, i]));
    a.devices.sort((x, y) => (ROLE_ORDER[roles.get(x) ?? 'feeder'] ?? 9) - (ROLE_ORDER[roles.get(y) ?? 'feeder'] ?? 9) || index.get(x)! - index.get(y)!);
    if (!a.buses.length && !a.devices.length) issues.push({ severity: 'warning', code: 'empty-assembly', ids: [a.id], text: `${a.tag} has no devices.` });
  }

  // ---------------------------------------------------------------- sides
  const side = new Map<string, string | null>();
  for (const n of doc.nodes) side.set(n.id, n.side ?? (n.in ? (assemblies.get(n.in)?.side ?? null) : null));
  spreadSides(doc.nodes, side, up, down);

  // ---------------------------------------------------------------- depth
  const depth = new Map<string, number>();
  const q = doc.nodes.filter((n) => n.type === 'utility' || n.type === 'generator').map((n) => n.id);
  if (!q.length) q.push(...doc.nodes.filter((n) => incoming.get(n.id)!.length === 0).map((n) => n.id));
  for (const s of q) depth.set(s, 0);
  for (let i = 0; i < q.length; i++) {
    const x = q[i]!;
    for (const y of down(x))
      if (!depth.has(y)) {
        depth.set(y, depth.get(x)! + 1);
        q.push(y);
      }
  }
  if (!doc.nodes.some((n) => n.type === 'utility' || n.type === 'generator'))
    issues.push({ severity: 'warning', code: 'no-source', ids: [], text: 'The one-line has no utility or generator, so nothing can be energized.' });

  // ---------------------------------------------------------------- terminals and links
  const terminals = new Map<string, string[]>();
  const links: Link[] = [];
  const inputTerminal = new Map<string, string>();
  const toGenerator = fedBy('generator', (t) => (t === 'utility' ? 'none' : 'all'));
  // a breaker drawn beside the battery, or a DC bus that nothing but batteries feed
  const toBattery = fedBy('battery', (t) => (SWITCHING.has(t) ? 'any' : t === 'bus' ? 'all' : 'none'));
  for (const n of doc.nodes) {
    const ins = incoming.get(n.id)!;
    const t = (end: string) => T(n.id, end);
    switch (n.type) {
      case 'utility':
      case 'generator':
      case 'battery':
        terminals.set(n.id, [t('out')]);
        for (const e of ins) inputTerminal.set(e.id, t('out'));
        break;
      case 'bus':
      case 'panel':
        terminals.set(n.id, [t('bus')]);
        for (const e of ins) inputTerminal.set(e.id, t('bus'));
        break;
      case 'load': {
        // each cord has a terminal of its own, or one supply would feed back into the other through the load
        const taken = new Set<string>(ins.flatMap((e) => (e.port ? [e.port] : [])));
        let next = 0;
        const free = () => {
          for (;;) {
            const name = next < 2 ? ['feedA', 'feedB'][next]! : `feed${next + 1}`;
            next++;
            if (!taken.has(name)) return name;
          }
        };
        const ts = ins.map((e) => t(e.port ?? free()));
        ins.forEach((e, i) => inputTerminal.set(e.id, ts[i]!));
        terminals.set(n.id, ts.length ? [...new Set(ts)] : [t('feedA')]);
        if (!hasLoadRating(n)) issues.push({ severity: 'info', code: 'no-load-rating', ids: [n.id], text: `No power is given for ${n.tag ?? n.id}, so its load is not known.` });
        break;
      }
      case 'ats':
      case 'sts': {
        const names = n.type === 'ats' ? (['normal', 'emergency'] as const) : (['s1', 's2'] as const);
        terminals.set(n.id, [t(names[0]), t(names[1]), t('load')]);
        const free = names.filter((k) => !ins.some((e) => e.port === k)) as string[];
        const loose = ins.filter((e) => !e.port);
        // on an ATS the input that leads to a generator is the emergency side
        if (n.type === 'ats') loose.sort((x, y) => Number(toGenerator.has(x.from)) - Number(toGenerator.has(y.from)));
        for (const e of ins) if (e.port) inputTerminal.set(e.id, t(e.port));
        for (const e of loose) inputTerminal.set(e.id, t(free.shift() ?? names[1]));
        if (ins.length < 2)
          issues.push({ severity: 'warning', code: 'one-input', ids: [n.id], text: `${n.tag ?? n.id} is a transfer switch with ${ins.length === 1 ? 'one input' : 'no input'}.` });
        break;
      }
      case 'ups': {
        if (!describesBattery(n))
          issues.push({
            severity: 'info',
            code: 'no-battery-time',
            ids: [n.id],
            text: `${givesKw(n) ? 'No battery time is' : 'No power in kW is'} given for ${n.tag ?? n.id}, so a typical battery is assumed.`,
          });
        terminals.set(n.id, [t('input'), t('bypass'), t('dc'), t('load')]);
        let acSeen = ins.some((e) => e.port === 'input');
        for (const e of ins) {
          let p = e.port as string | undefined;
          if (!p) {
            if (toBattery.has(e.from)) p = 'dc';
            else {
              p = acSeen ? 'bypass' : 'input';
              acSeen = true;
            }
          }
          inputTerminal.set(e.id, t(p));
        }
        break;
      }
      default:
        terminals.set(n.id, [t('line'), t('load')]);
        for (const e of ins) inputTerminal.set(e.id, t('line'));
    }
  }
  for (const e of doc.edges) {
    const ts = terminals.get(e.from)!;
    if (type(e.from) === 'load') issues.push({ severity: 'warning', code: 'load-feeds', ids: [e.id, e.from], text: `${tagOf(e.from)} is a load but feeds ${tagOf(e.to)}.` });
    links.push({ edge: e, a: ts[ts.length - 1]!, b: inputTerminal.get(e.id)! });
  }
  for (const n of doc.nodes) {
    if (n.type !== 'load' && n.type !== 'ats' && n.type !== 'sts' && n.type !== 'ups') continue;
    const count = new Map<string, number>();
    for (const e of incoming.get(n.id)!) count.set(inputTerminal.get(e.id)!, (count.get(inputTerminal.get(e.id)!) ?? 0) + 1);
    for (const [t, c] of count)
      if (c > 1) {
        const name = t.slice(n.id.length + 1);
        issues.push({
          severity: 'warning',
          code: 'input-shared',
          ids: [n.id],
          text: `${c} connections land on the ${name === 'dc' ? 'battery' : name} input of ${n.tag ?? n.id}, so they are joined there.`,
        });
      }
  }

  const nodes = new Map<string, NodeInfo>();
  /** a single-phase breaker or switch carries the current of its load, which may stand at line-to-neutral voltage */
  const carried = along<string>((id) => {
    const d = single.has(id) && SWITCHING.has(type(id)) ? down(id)[0] : undefined;
    return d && single.has(d) ? { next: d } : { is: id };
  });
  const perAmp = (id: string, end: 'line' | 'load'): number => {
    const x = carried(id) ?? id;
    return (spread.get(id) ?? volts.get(x)?.[x === id ? end : 'line'] ?? 0) * (single.has(id) ? 1 : Math.sqrt(3));
  };
  for (const n of doc.nodes) {
    const v = volts.get(n.id);
    const phases = single.has(n.id) ? 1 : 3;
    nodes.set(n.id, {
      node: byId.get(n.id)!,
      rating: (SWITCHING.has(n.type) || n.type === 'ats' || n.type === 'sts' ? inLineup(n, declared, phases) : byId.get(n.id)!).rating ?? {},
      tag: n.tag ?? n.id,
      role: roles.get(n.id) ?? null,
      assembly: home.get(n.id) ?? null,
      side: side.get(n.id) ?? null,
      vLine: v?.line ?? 0,
      vLoad: v?.load ?? 0,
      phases,
      vaLine: perAmp(n.id, 'line'),
      vaLoad: perAmp(n.id, 'load'),
      depth: depth.get(n.id) ?? 0,
    });
    if (!incoming.get(n.id)!.length && !outgoing.get(n.id)!.length)
      issues.push({ severity: 'warning', code: 'not-connected', ids: [n.id], text: `${n.tag ?? n.id} is not connected to anything.` });
  }
  return { doc, nodes, assemblies, edges: new Map(doc.edges.map((e) => [e.id, e])), incoming, outgoing, links, terminals, issues, unchecked: uncheckedOf(doc) };

  /**
   * What `source` feeds. For each kind of item: is it fed by the source when `all` that feeds it is,
   * when `any` is, or never (`none`), because something else feeds it or it stands for itself.
   */
  function fedBy(source: NodeType, rule: (t: NodeType) => 'all' | 'any' | 'none'): Set<string> {
    const out = new Set(doc.nodes.filter((n) => n.type === source).map((n) => n.id));
    const left = new Map<string, number>();
    for (const x of out)
      for (const e of outgoing.get(x)!) {
        const need = rule(type(e.to));
        if (need === 'none' || out.has(e.to)) continue;
        const n = (left.get(e.to) ?? incoming.get(e.to)!.length) - 1;
        left.set(e.to, n);
        if (need === 'any' || n === 0) out.add(e.to);
      }
    return out;
  }
}

/** Up to four of them by name, then how many more. */
const some = (x: string[]) => (x.length > 5 ? `${x.slice(0, 4).join(', ')} and ${x.length - 4} more` : x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x.join());

/**
 * An answer that lies some steps along a chain of items. Every item on the way remembers it, so that
 * a long chain costs its length once. undefined on a ring that has no answer.
 */
function along<T>(step: (id: string) => { is: T } | { next: string }): (id: string) => T | undefined {
  const known = new Map<string, T | undefined>();
  return (start) => {
    const way = new Set<string>();
    let id = start;
    let is: T | undefined;
    for (;;) {
      if (known.has(id)) {
        is = known.get(id);
        break;
      }
      if (way.has(id)) break;
      way.add(id);
      const s = step(id);
      if ('is' in s) {
        is = s.is;
        break;
      }
      id = s.next;
    }
    for (const x of way) known.set(x, is);
    return is;
  };
}

/**
 * The node with what its lineup says for everything inside: short-circuit rating, phases and wires.
 * A device with one or two poles says something else about its phases, and so does one that feeds a
 * single-phase load.
 */
function inLineup(n: OneLineNode, lineups: ReadonlyMap<string, Assembly>, phases?: 1 | 3): OneLineNode {
  const r = n.in ? lineups.get(n.in)?.rating : undefined;
  if (!r) return n;
  const same = phases === undefined || (r.phases ?? 3) === phases;
  const more = {
    ...(r.ka !== undefined ? { ka: r.ka } : {}),
    ...(same && r.phases !== undefined ? { phases: r.phases } : {}),
    ...(same && r.wires !== undefined ? { wires: r.wires } : {}),
  };
  return Object.keys(more).every((k) => n.rating?.[k as 'ka'] !== undefined) ? n : { ...n, rating: { ...more, ...n.rating } };
}

/**
 * A node without a side takes the one side that feeds it, or the one side that it feeds. Goes through
 * the document again and again in its order, and each time looks only at nodes beside a change.
 */
function spreadSides(nodes: readonly OneLineNode[], side: Map<string, string | null>, up: (id: string) => string[], down: (id: string) => string[]): void {
  const at = new Map(nodes.map((n, i) => [n.id, i]));
  const near = (ids: string[]) => new Set(ids.map((x) => side.get(x)).filter((x): x is string => !!x));
  let round: number[] = nodes.map((_, i) => i);
  while (round.length) {
    const heap = new Heap(round);
    const waiting = new Set(round);
    const next = new Set<number>();
    for (let i = heap.pop(); i !== undefined; i = heap.pop()) {
      waiting.delete(i);
      const { id } = nodes[i]!;
      if (side.get(id)) continue;
      const u = near(up(id));
      const d = u.size ? u : near(down(id));
      if (d.size !== 1) continue;
      side.set(id, [...d][0]!);
      for (const x of [...up(id), ...down(id)]) {
        const k = at.get(x)!;
        if (side.get(x)) continue;
        if (k < i) next.add(k);
        else if (!waiting.has(k)) {
          waiting.add(k);
          heap.push(k);
        }
      }
    }
    round = [...next];
  }
}

/** The smallest number first. */
class Heap {
  private readonly a: number[];
  constructor(values: readonly number[]) {
    // a sorted list is a heap
    this.a = [...values].sort((x, y) => x - y);
  }
  push(v: number): void {
    const { a } = this;
    let i = a.push(v) - 1;
    for (let p = (i - 1) >> 1; i > 0 && a[p]! > v; p = (i - 1) >> 1) {
      a[i] = a[p]!;
      i = p;
    }
    a[i] = v;
  }
  pop(): number | undefined {
    const { a } = this;
    const top = a[0];
    const v = a.pop();
    if (v === undefined || !a.length) return top;
    let i = 0;
    for (let c = 1; c < a.length; c = 2 * i + 1) {
      if (c + 1 < a.length && a[c + 1]! < a[c]!) c++;
      if (a[c]! >= v) break;
      a[i] = a[c]!;
      i = c;
    }
    a[i] = v;
    return top;
  }
}

/** Whether the document says what a UPS may carry in kW: 100 kVA alone may be 80 kW or 100. */
const givesKw = (n: OneLineNode): boolean => !!(n.rating?.kw || (n.rating?.kva && n.rating.pf));
/** Whether the document says how long the battery of a UPS lasts: a time, and the power that the time is for. */
export const describesBattery = (n: OneLineNode): boolean => Number(n.params?.runtimeMin) > 0 && givesKw(n);

const hasLoadRating = (n: OneLineNode) => !!(n.rating?.kw || n.rating?.kva || n.rating?.a);

/** 120 on 208, 277 on 480, 120 on 240: one line to the neutral of the system above. */
const lineToNeutral = (system: number, load: number) => (system < 260 ? [Math.sqrt(3), 2] : [Math.sqrt(3)]).some((f) => Math.abs(system / load - f) / f < 0.06);

/** Nodes on a single-phase circuit: as the document says, by the poles of the device, by its voltage, by what it feeds, or by what feeds it. */
function singlePhase(
  doc: OneLine,
  incoming: Map<string, OneLineEdge[]>,
  outgoing: Map<string, OneLineEdge[]>,
  byId: Map<string, OneLineNode>,
  oneLine: ReadonlySet<string>,
): Set<string> {
  const known = new Map<string, 1 | 3>();
  for (const n of doc.nodes) {
    const poles = SWITCHING.has(n.type) ? n.rating?.poles : undefined;
    const p = byId.get(n.id)!.rating?.phases ?? (oneLine.has(n.id) ? 1 : poles === undefined ? undefined : poles <= 2 ? 1 : 3);
    if (p) known.set(n.id, p);
  }
  const all = (ids: string[]) => ids.length > 0 && ids.every((x) => known.get(x) === 1);
  const above = (id: string) =>
    incoming
      .get(id)!
      .map((e) => e.from)
      .filter((x) => byId.get(x)?.type !== 'battery');
  const below = (id: string) => outgoing.get(id)!.map((e) => e.to);
  const look = doc.nodes.map((n) => n.id);
  const waiting = new Set(look);
  // each new answer can only help its neighbours to one
  for (let i = 0; i < look.length; i++) {
    const id = look[i]!;
    waiting.delete(id);
    if (known.has(id) || !((SWITCHING.has(byId.get(id)!.type) && all(below(id))) || all(above(id)))) continue;
    known.set(id, 1);
    for (const x of [...above(id), ...below(id)]) {
      if (known.has(x) || waiting.has(x)) continue;
      waiting.add(x);
      look.push(x);
    }
  }
  return new Set([...known].filter(([, p]) => p === 1).map(([id]) => id));
}

function guessAssembly(n: OneLineNode, v: number): AssemblyKind {
  const text = `${n.tag ?? ''} ${n.name ?? ''} ${n.id}`.toUpperCase();
  if (/\bMCC\b|MOTOR CONTROL/.test(text)) return 'mcc';
  if (v > MV_LIMIT) return 'mv-switchgear';
  if (/PARALLEL|\bGEN(ERATOR)?[ -]?BUS\b|\bPSG\b/.test(text)) return 'paralleling-switchgear';
  if (/SWGR|SWITCHGEAR|\bUSS\b/.test(text)) return 'lv-switchgear';
  if (/BYPASS|\bMBP\b/.test(text)) return 'bypass-cabinet';
  if (/SWITCHBOARD|\bMSB\b|\bSWBD\b/.test(text)) return 'switchboard';
  return (n.rating?.a ?? 0) > 800 ? 'switchboard' : 'panelboard';
}
