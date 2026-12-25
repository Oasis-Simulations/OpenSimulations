import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeAll, expect, it } from 'vitest';
import { labelSheet } from '../src/shared/sheet';
import { fakeCanvas } from './canvas';

beforeAll(() => fakeCanvas());
const sheet = (key: string) => labelSheet(key, { tag: { w: 0.1, h: 0.05, draw: () => {} } });

it('a label sheet stays while its material is in use, and goes when nothing uses it', async () => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const { material } = sheet('used');
  const lost = new WeakRef(sheet('lost'));
  await new Promise((r) => setTimeout(r, 10));
  gc();
  expect(sheet('used').material).toBe(material);
  expect(lost.deref()).toBeUndefined();
});
