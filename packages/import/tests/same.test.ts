/** The comparison that the round trips rest on has to see what is lost, what is invented and what is joined. */
import type { OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { plant } from './plants';
import { compare } from './same';

const changed = (d: OneLine, change: (copy: OneLine) => void): OneLine => {
  const copy = structuredClone(d);
  change(copy);
  return copy;
};
const at = (d: OneLine, id: string) => d.nodes.find((n) => n.id === id)!;

describe('the comparison of two one-lines', () => {
  it('sees two lineups that became one, and takes a lineup under another id', () => {
    const a = plant('double-ended');
    const move = (from: string, to: string) => (d: OneLine) => {
      for (const n of d.nodes) if (n.in === from) n.in = to;
    };
    const merged = changed(a, (d) => {
      move('SUB-2', 'SUB-1')(d);
      d.assemblies = d.assemblies.filter((x) => x.id !== 'SUB-2');
    });
    expect(compare(a, merged, 'csv').faults).toContainEqual(expect.stringMatching(/belongs to SUB-2 .* came back in SUB-1/));
    const renamed = changed(a, (d) => {
      move('SUB-2', 'LINEUP-9')(d);
      d.assemblies.find((x) => x.id === 'SUB-2')!.id = 'LINEUP-9';
    });
    expect(compare(a, renamed, 'csv').faults).toEqual([]);
  });

  it.each(['pdf', 'dxf', 'csv'] as const)('sees a rating that was invented or lost (%s)', (kind) => {
    const a = plant('one-panel');
    const volts = changed(a, (d) => (at(d, 'LP-M').rating = { ...at(d, 'LP-M').rating, v: 480 }));
    expect(compare(a, volts, kind).faults).toEqual(['LP-M: v was undefined and came back as 480']);
    // the words beside a breaker on paper leave its voltage out
    expect(compare(volts, a, kind).faults).toEqual(kind === 'pdf' ? [] : ['LP-M: v was 480 and came back as undefined']);
    const bare = changed(a, (d) => {
      delete at(d, 'LP-M').rating!.poles;
      delete at(d, 'LP-M').rating!.ka;
    });
    const more = changed(bare, (d) => Object.assign(at(d, 'LP-M').rating!, { poles: 3, ka: 99 }));
    for (const [x, y] of [[bare, more], [more, bare]] as const) expect(compare(x, y, kind).faults).toEqual(expect.arrayContaining([expect.stringContaining('3P'), expect.stringContaining('LP-M: ka was')])); // prettier-ignore
  });

  it('lets a bus gain the ratings of its own lineup on a drawing, and nothing else', () => {
    const a = plant('double-ended');
    const home = a.assemblies.find((x) => x.rating?.ka && a.nodes.some((n) => n.type === 'bus' && n.in === x.id && n.rating?.ka === undefined))!;
    const bus = a.nodes.find((n) => n.type === 'bus' && n.in === home.id)!;
    const gain = (ka: number) => changed(a, (d) => (at(d, bus.id).rating = { ...bus.rating, ka }));
    expect(compare(a, gain(home.rating!.ka!), 'dxf').faults).toEqual([]);
    expect(compare(a, gain(home.rating!.ka! + 1), 'dxf').faults).not.toEqual([]);
    expect(compare(a, gain(home.rating!.ka!), 'csv').faults).not.toEqual([]);
  });

  it('counts connections that run side by side', () => {
    const a = plant('one-panel');
    const two = changed(a, (d) => d.edges.push({ ...d.edges[0]!, id: 'second' }));
    expect(compare(two, two, 'pdf').faults).toEqual([]);
    expect(compare(a, two, 'pdf').faults).toEqual([expect.stringMatching(/^extra connection/)]);
    expect(compare(two, a, 'pdf').faults).toEqual([expect.stringMatching(/^missing connection/)]);
  });

  it('sees two notes that became one', () => {
    const a = plant('two-generators');
    expect(a.drawing!.notes!.length).toBeGreaterThan(1);
    const joined = changed(a, (d) => (d.drawing!.notes = [d.drawing!.notes!.join(' / ')]));
    expect(compare(a, joined, 'pdf').faults).toEqual([expect.stringMatching(/^notes were/)]);
    expect(compare(a, joined, 'csv').faults).toEqual([]);
  });
});
