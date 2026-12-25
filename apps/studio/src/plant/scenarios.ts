/** Plain commands that make the plant do something worth watching. */
import { SWITCHING, type Command, type Model, type Plant } from '@openline3d/core';
import type { Session, SessionState } from '@openline3d/session';

export interface Scenario {
  id: string;
  title: string;
  /** what to watch, in one line */
  watch: string;
  commands: Command[];
  /** item to stand in front of while it happens */
  focus: string;
}

const BY_SAMPLE: Record<string, Scenario[]> = {
  'data-hall-2n': [
    {
      id: 'lose-a',
      title: 'Lose utility A',
      watch: 'The UPS holds the racks while generator A starts and the transfer switches move.',
      commands: [{ cmd: 'utility.set', id: 'UTIL-A', on: false }],
      focus: 'ATS1-A',
    },
    {
      id: 'restore-a',
      title: 'Restore utility A',
      watch: 'The transfer switches wait 20 s, then go back to utility.',
      commands: [{ cmd: 'utility.set', id: 'UTIL-A', on: true }],
      focus: 'ATS1-A',
    },
    {
      id: 'open-mib-a',
      title: 'Open the UPS A output breaker',
      watch: 'The A cords lose power. Every rack row runs on its B cord.',
      commands: [{ cmd: 'switch.set', id: 'MIB-A', to: 'open' }],
      focus: 'MIB-A',
    },
    {
      id: 'close-mbb-a',
      title: 'Close the maintenance bypass against the inverter',
      watch: 'UPS A is on inverter, so two sources meet at the output bus. The model reports it.',
      commands: [{ cmd: 'switch.set', id: 'MBB-A', to: 'closed' }],
      focus: 'MBB-A',
    },
  ],
  'commercial-service': [
    {
      id: 'lose',
      title: 'Lose the utility',
      watch: 'The generator starts and the emergency panel comes back.',
      commands: [{ cmd: 'utility.set', id: 'UTIL', on: false }],
      focus: 'ATS-1',
    },
    {
      id: 'restore',
      title: 'Restore the utility',
      watch: 'The transfer switch waits, then goes back to normal.',
      commands: [{ cmd: 'utility.set', id: 'UTIL', on: true }],
      focus: 'ATS-1',
    },
    {
      id: 'open-main',
      title: 'Open the main breaker',
      watch: 'The line side stays live. The board behind it does not.',
      commands: [{ cmd: 'switch.set', id: 'M1', to: 'open' }],
      focus: 'M1',
    },
  ],
  'industrial-mv': [
    { id: 'lose-1', title: 'Lose utility line 1', watch: 'After 2 s main 1 opens and the tie closes.', commands: [{ cmd: 'utility.set', id: 'UTIL-1', on: false }], focus: '52-T' },
    {
      id: 'restore-1',
      title: 'Restore utility line 1',
      watch: 'After 10 s the tie opens and main 1 closes.',
      commands: [{ cmd: 'utility.set', id: 'UTIL-1', on: true }],
      focus: '52-T',
    },
    {
      id: 'tie',
      title: 'Feed low-voltage bus 1 through the tie',
      watch: 'Main LM1 opens first, because the key interlock allows two of the three. The tie then feeds the bus from line 2.',
      commands: [
        { cmd: 'switch.set', id: 'LM1', to: 'open' },
        { cmd: 'switch.set', id: 'LT', to: 'closed' },
      ],
      focus: 'LT',
    },
  ],
  'server-room': [
    {
      id: 'ups-1-off',
      title: 'Turn UPS 1 off',
      watch: 'The static switch moves the servers to UPS 2 at once.',
      commands: [{ cmd: 'ups.set', id: 'UPS-1', to: 'off' }],
      focus: 'STS-1',
    },
    { id: 'ups-1-on', title: 'Turn UPS 1 on', watch: 'Both sources are ready again.', commands: [{ cmd: 'ups.set', id: 'UPS-1', to: 'inverter' }], focus: 'STS-1' },
    {
      id: 'lose',
      title: 'Lose the building service',
      watch: 'Both UPS go to battery. With the generator on the board, they take their input again one after the other.',
      commands: [{ cmd: 'utility.set', id: 'UTIL', on: false }],
      focus: 'ATS-1',
    },
    {
      id: 'restore',
      title: 'Restore the building service',
      watch: 'The transfer switch waits, then goes back to normal.',
      commands: [{ cmd: 'utility.set', id: 'UTIL', on: true }],
      focus: 'ATS-1',
    },
  ],
};

export function scenariosFor(model: Model): Scenario[] {
  const fixed = model.doc.origin?.kind === 'sample' ? BY_SAMPLE[model.doc.id] : undefined;
  if (fixed) return fixed;
  const out: Scenario[] = [];
  const nodes = [...model.nodes.values()];
  for (const { node, tag } of nodes.filter((n) => n.node.type === 'utility' && model.outgoing.get(n.node.id)?.length).slice(0, 2)) {
    out.push({
      id: `lose-${node.id}`,
      title: `Lose ${tag}`,
      watch: 'See what stays live, and from where.',
      commands: [{ cmd: 'utility.set', id: node.id, on: false }],
      focus: node.id,
    });
    out.push({
      id: `restore-${node.id}`,
      title: `Restore ${tag}`,
      watch: 'See what comes back, and when.',
      commands: [{ cmd: 'utility.set', id: node.id, on: true }],
      focus: node.id,
    });
  }
  const main = nodes.find((n) => n.role === 'main' && SWITCHING.has(n.node.type));
  if (main)
    out.push({
      id: `open-${main.node.id}`,
      title: `Open ${main.tag}`,
      watch: 'The line side stays live. What it feeds does not.',
      commands: [{ cmd: 'switch.set', id: main.node.id, to: 'open' }],
      focus: main.node.id,
    });
  return out;
}

/** False when the plant is already where the scenario would take it. */
export function changesSomething(plant: Plant, s: Scenario): boolean {
  return s.commands.some((c) =>
    c.cmd === 'utility.set'
      ? plant.state.utilities[c.id] !== c.on
      : c.cmd === 'switch.set'
        ? plant.state.switches[c.id] !== c.to
        : c.cmd === 'ups.set'
          ? plant.state.ups[c.id]?.want !== c.to
          : true,
  );
}

/** False when the plant would refuse it for certain: a device that is racked out, tripped, held open by an interlock, not known, or that a feed moves. */
export function canRun({ plant, views }: Pick<SessionState, 'plant' | 'views'>, s: Scenario): boolean {
  return s.commands.every((c, i) => {
    const v = views[c.id];
    if (!v || v.operate === 'feed') return false;
    if (c.cmd !== 'switch.set') return true;
    // an interlock looks at what the commands before have left
    const free = c.to === 'open' ? v.position === 'closed' : v.position === 'open' && (i > 0 || plant.whyNotClose(c.id) === null);
    return v.positionKnown && free;
  });
}

/** Run every command. Stops at the first one the plant refuses and gives its reason. */
export function runScenario(session: Session, s: Scenario): { ok: boolean; reason?: string } {
  session.getState().select(s.focus);
  if (!session.getState().running) session.getState().setRunning(true);
  for (const c of s.commands) {
    const r = session.getState().apply(c);
    if (!r.ok) return r;
  }
  return { ok: true };
}
