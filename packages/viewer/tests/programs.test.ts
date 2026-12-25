import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { whenReady } from '../src/units/programs';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('the wait for the programs of the graphics card', () => {
  it('ends when the last one is there', () => {
    const ready = new Set(['a']);
    const done = vi.fn();
    whenReady(['a', 'b'], (m) => ({ isReady: () => ready.has(m) }), done);
    vi.advanceTimersByTime(200);
    expect(done).not.toHaveBeenCalled();
    ready.add('b');
    vi.advanceTimersByTime(20);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('does not stumble over a material that was thrown away meanwhile', () => {
    const programs = new Map([
      ['a', { isReady: () => true }],
      ['b', { isReady: () => false }],
    ]);
    const done = vi.fn();
    whenReady(['a', 'b'], (m) => programs.get(m), done);
    vi.advanceTimersByTime(50);
    expect(done).not.toHaveBeenCalled();
    programs.delete('b');
    expect(() => vi.advanceTimersByTime(20)).not.toThrow();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('stops when the room is gone', () => {
    const done = vi.fn();
    const look = vi.fn(() => ({ isReady: () => true }));
    whenReady(['a'], look, done)();
    vi.advanceTimersByTime(100);
    expect(look).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });
});
