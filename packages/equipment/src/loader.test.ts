import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ModelLoader } from './loader';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The first `lost` requests fail. */
function load(lost: number) {
  let asked = 0;
  vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation((_url, onLoad, _progress, onError) => {
    if (++asked <= lost) onError?.(new Error('Failed to fetch'));
    else onLoad({} as never);
  });
  const [done, failed] = [vi.fn(), vi.fn()];
  new ModelLoader().load('/equipment/ups-1.glb', done, undefined, failed);
  vi.runAllTimers();
  return { asked, done: done.mock.calls.length, failed: failed.mock.calls.length };
}

it('asks again for a model that did not arrive', () => {
  expect(load(0)).toEqual({ asked: 1, done: 1, failed: 0 });
  expect(load(2)).toEqual({ asked: 3, done: 1, failed: 0 });
});
it('gives up after three tries and says so once', () => {
  expect(load(9)).toEqual({ asked: 3, done: 0, failed: 1 });
});
