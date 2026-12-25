import { readFileSync } from 'node:fs';
import { parseOneLine } from '@openline3d/core';
import { createSession, type Session } from '@openline3d/session';
import { describe, expect, it } from 'vitest';
import { paintDisplay, screenKey } from './readout';

function session(name: string) {
  const file = new URL('../../../samples/' + name + '.json', import.meta.url);
  const parsed = parseOneLine(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.ok) throw new Error('Invalid sample ' + name);
  return createSession(parsed.doc);
}

function screen(s: Session, id: string, kind = '', width = 640, height = 420) {
  const text: string[] = [];
  // the drawings move the origin and scale, so the double follows both
  let at = { x: 0, y: 0, sx: 1, sy: 1 };
  const stack: (typeof at)[] = [];
  const own = {
    save: () => void stack.push({ ...at }),
    restore: () => void (at = stack.pop() ?? at),
    translate: (x: number, y: number) => void (at = { ...at, x: at.x + x * at.sx, y: at.y + y * at.sy }),
    scale: (x: number, y: number) => void (at = { ...at, sx: at.sx * x, sy: at.sy * y }),
    measureText: (word: string) => ({ width: word.length * 5 }),
    fillText(word: string, x: number, y: number) {
      const [px, py] = [at.x + x * at.sx, at.y + y * at.sy];
      if (!(px >= 0 && px <= width && py >= 0 && py <= height)) throw new Error('Outside the screen');
      text.push(word);
    },
  };
  // every other call of the canvas draws lines, which this double ignores
  const ctx = new Proxy(own, { get: (o, k) => (k in o ? o[k as keyof typeof o] : () => undefined) });
  paintDisplay(ctx as unknown as CanvasRenderingContext2D, width, height, s.getState(), id, kind);
  return text.join(' ');
}

describe('equipment screens', () => {
  it('shows a standby controller, then follows the engine and transfer', () => {
    const s = session('server-room');
    const key = () => screenKey(s.getState(), 'GEN-1', 'generator');
    const idle = key();
    s.getState().advance(2);
    expect(key()).toBe(idle);
    expect(screen(s, 'GEN-1')).toContain('READY, IN AUTO');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    s.getState().advance(1.2);
    expect(key()).not.toBe(idle);
    expect(screen(s, 'UPS-1')).toContain('On battery');
    expect(screen(s, 'CRAH-1')).toBe('');
    expect(screen(s, 'ATS-1')).toContain('Engine start Called');
    const cranking = key();
    s.getState().advance(0.2);
    expect(key()).not.toBe(cranking);
    s.getState().advance(45);
    expect(screen(s, 'GEN-1')).toContain('1800 rpm');
    expect(screen(s, 'ATS-1')).toContain('On emergency');
    expect(screen(s, 'UPS-1')).toContain('On inverter');
    expect(screen(s, 'CRAH-1')).toContain('Running');
    expect(screen(s, 'STS-1')).toContain('Load on source 1');
    expect(screen(s, 'PDU-1')).toContain('208 V');
  });

  it('expires an ATS reserve after 180 model seconds and resets it on restoration', () => {
    const s = session('server-room');
    s.getState().apply({ cmd: 'switch.set', id: 'GCB', to: 'open' });
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    s.getState().advance(179.9);
    expect(screen(s, 'ATS-1')).toContain('No source, on battery');
    s.getState().advance(0.1);
    expect(screen(s, 'ATS-1')).toBe('');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: true });
    expect(s.getState().plant.atsUnpoweredSeconds('ATS-1')).toBe(0);
    expect(screen(s, 'ATS-1')).toContain('On normal');
  });

  it('removes old readings when data goes stale or becomes uncertain', () => {
    const s = session('data-hall-2n');
    expect(screen(s, 'BAT-A')).toContain('100 %');
    s.getState().feed({ '52-M-A': { position: 'open', stale: true }, 'UPS-A': { state: 'unknown' } });
    expect(screen(s, '52-M-A')).toBe('NOT KNOWN');
    expect(screen(s, 'UPS-A')).toMatch(/^UPS-A.*Not known/i);
    expect(screen(s, 'BAT-A')).not.toContain('100 %');
  });

  it('follows the battery contact and rectifier', () => {
    const s = session('data-hall-2n');
    const read = () => screen(s, 'BAT-A');
    expect(read()).toContain('Ready');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL-A', on: false });
    s.getState().advance(3);
    expect(read()).toContain('Discharging');
    s.getState().advance(36);
    expect(read()).toContain('Charging');
    s.getState().apply({ cmd: 'switch.set', id: 'BCB-A', to: 'open' });
    expect(read()).toContain('Breaker open');
    expect(screen(s, 'UPS-A')).toContain('Battery disconnected');
  });

  it('keeps relays on a station battery lit without a source', () => {
    const s = session('industrial-mv');
    for (const id of ['UTIL-1', 'UTIL-2']) s.getState().apply({ cmd: 'utility.set', id, on: false });
    expect(screen(s, '52-M1', 'mv-switchgear', 480, 240)).toContain('0 A');
  });

  it('goes dark with a breaker that is racked out', () => {
    const s = session('data-hall-2n');
    expect(screen(s, '52-M-A', 'lv-switchgear')).toContain('480 V');
    s.getState().apply({ cmd: 'switch.set', id: '52-M-A', to: 'open' });
    s.getState().apply({ cmd: 'switch.rack', id: '52-M-A', to: 'out' });
    expect(screen(s, '52-M-A', 'lv-switchgear')).toBe('');
  });

  it('names a static switch input loss and goes dark when both inputs disappear', () => {
    const s = session('server-room');
    s.getState().apply({ cmd: 'ups.set', id: 'UPS-1', to: 'off' });
    expect(screen(s, 'STS-1')).toMatch(/Load on source 2.*Source 1 lost/);
    s.getState().apply({ cmd: 'ups.set', id: 'UPS-2', to: 'off' });
    expect(screen(s, 'STS-1')).toBe('');
  });

  it('leaves unavailable readings blank instead of estimating zero', () => {
    const data = parseOneLine({
      schema: 'open-line-3d/1',
      id: 'test',
      name: 'Pump',
      nodes: [
        { id: 'A', type: 'utility' },
        { id: 'P', type: 'load', load: 'pump', rating: { kw: 32 } },
      ],
      edges: [{ id: 'wire', from: 'A', to: 'P' }],
    });
    if (!data.ok) throw new Error('Invalid document');
    const s = createSession(data.doc);
    expect(screen(s, 'P')).toMatch(/Power Not known/);
    s.getState().apply({ cmd: 'load.set', id: 'P', kw: 0 });
    expect(screen(s, 'P')).toContain('No load');
  });
});
