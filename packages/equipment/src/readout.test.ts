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

function screen(s: Session, id: string, width = 640, height = 420) {
  const text: string[] = [];
  const ctx = {
    fillText(word: string, x: number, y: number) {
      if (!(x >= 0 && x <= width && y >= 0 && y <= height)) throw new Error('Outside the screen');
      text.push(word);
    },
    save() {}, restore() {}, fillRect() {}, moveTo() {}, lineTo() {}, arc() {}, beginPath() {}, fill() {}, stroke() {},
  };
  paintDisplay(ctx as unknown as CanvasRenderingContext2D, width, height, s.getState(), id, 'meter');
  return text.join(' ');
}

describe('equipment screens', () => {
  it('shows a standby controller, then follows the engine and transfer', () => {
    const s = session('server-room');
    const key = () => screenKey(s.getState(), 'GEN-1', 'generator');
    const idle = key();
    s.getState().advance(2);
    expect(key()).toBe(idle);
    expect(screen(s, 'GEN-1')).toContain('Standby');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    s.getState().advance(1.2);
    expect(key()).not.toBe(idle);
    expect(screen(s, 'UPS-1')).toContain('On battery');
    expect(screen(s, 'CRAH-1')).toBe('');
    expect(screen(s, 'ATS-1')).toContain('Start signal');
    const cranking = key();
    s.getState().advance(.2);
    expect(key()).not.toBe(cranking);
    s.getState().advance(45);
    expect(screen(s, 'GEN-1')).toContain('1800 rpm');
    expect(screen(s, 'ATS-1')).toContain('On emergency');
    expect(screen(s, 'UPS-1')).toContain('On inverter');
    expect(screen(s, 'CRAH-1')).toContain('Running');
    expect(screen(s, 'STS-1')).toContain('On source 1');
    expect(screen(s, 'PDU-1')).toContain('208 V');
  });

  it('expires an ATS reserve after 180 model seconds and resets it on restoration', () => {
    const s = session('server-room');
    s.getState().apply({ cmd: 'switch.set', id: 'GCB', to: 'open' });
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    s.getState().advance(179.9);
    expect(screen(s, 'ATS-1')).toContain('On reserve');
    s.getState().advance(.1);
    expect(screen(s, 'ATS-1')).toBe('');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: true });
    expect(s.getState().plant.atsUnpoweredSeconds('ATS-1')).toBe(0);
    expect(screen(s, 'ATS-1')).toContain('On normal');
  });

  it('removes old readings when data goes stale or becomes uncertain', () => {
    const s = session('data-hall-2n');
    expect(screen(s, 'BAT-A')).toContain('100 %');
    s.getState().feed({ '52-M-A': { position: 'open', stale: true }, 'UPS-A': { state: 'unknown' } });
    expect(screen(s, '52-M-A')).toBe('52-M-A State not known');
    expect(screen(s, 'UPS-A')).toBe('UPS-A State not known');
    expect(screen(s, 'BAT-A')).not.toContain('100 %');
  });

  it('follows the battery contact and rectifier', () => {
    const s = session('data-hall-2n');
    const read = () => screen(s, 'BAT-A');
    expect(read()).toContain('Fully charged');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL-A', on: false });
    s.getState().advance(3);
    expect(read()).toContain('Discharging');
    s.getState().advance(36);
    expect(read()).toContain('Charging');
    s.getState().apply({ cmd: 'switch.set', id: 'BCB-A', to: 'open' });
    expect(read()).toContain('Not connected');
    expect(screen(s, 'UPS-A')).toContain('Battery disconnected');
  });

  it('keeps backup meters on and blanks withdrawn breakers', () => {
    const s = session('industrial-mv');
    for (const id of ['UTIL-1', 'UTIL-2']) s.getState().apply({ cmd: 'utility.set', id, on: false });
    expect(screen(s, '52-M1', 480, 100)).toContain('0 A');
    s.getState().apply({ cmd: 'switch.set', id: '52-M1', to: 'open' });
    s.getState().apply({ cmd: 'switch.rack', id: '52-M1', to: 'out' });
    expect(screen(s, '52-M1')).toBe('');
  });

  it('names a static switch input loss and goes dark when both inputs disappear', () => {
    const s = session('server-room');
    s.getState().apply({ cmd: 'ups.set', id: 'UPS-1', to: 'off' });
    expect(screen(s, 'STS-1')).toMatch(/On source 2.*Source 1 lost/);
    s.getState().apply({ cmd: 'ups.set', id: 'UPS-2', to: 'off' });
    expect(screen(s, 'STS-1')).toBe('');
  });

  it('leaves unavailable readings blank instead of estimating zero', () => {
    const data = parseOneLine({
      schema: 'open-line-3d/1', id: 'test', name: 'Pump',
      nodes: [{ id: 'A', type: 'utility' }, { id: 'P', type: 'load', load: 'pump', rating: { kw: 32 } }],
      edges: [{ id: 'wire', from: 'A', to: 'P' }],
    });
    if (!data.ok) throw new Error('Invalid document');
    const s = createSession(data.doc);
    expect(screen(s, 'P')).toMatch(/32 kW.*-- A.*-- V/);
    s.getState().apply({ cmd: 'load.set', id: 'P', kw: 0 });
    expect(screen(s, 'P')).toContain('No load');
  });
});
