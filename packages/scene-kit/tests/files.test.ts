import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSurface, onMissingFile } from '../src/files';

afterEach(() => vi.restoreAllMocks());

describe('texture files', () => {
  it('hands out a plain surface for a file that does not arrive, and says so once', async () => {
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockRejectedValue(new Error('404'));
    const heard: string[] = [];
    const end = onMissingFile((file) => heard.push(file));
    const [a, b] = await Promise.all([loadSurface('textures/lost/normal.jpg', 'normal'), loadSurface('textures/lost/normal.jpg', 'normal')]);
    expect(a).toBe(b);
    expect(load).toHaveBeenCalledTimes(1);
    expect(heard).toEqual(['/textures/lost/normal.jpg']);
    // a flat normal, so that the light on the sheet stays even
    expect([...(a.image as { data: Uint8Array }).data]).toEqual([128, 128, 255, 255]);
    end();
    await loadSurface('textures/lost/color.jpg', 'color');
    expect(heard).toHaveLength(1);
  });
  it('hands out the file when it is there', async () => {
    const file = new THREE.Texture();
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockResolvedValue(file as Awaited<ReturnType<THREE.TextureLoader['loadAsync']>>);
    const heard: string[] = [];
    const end = onMissingFile((f) => heard.push(f));
    expect(await loadSurface('textures/there/color.jpg', 'color')).toBe(file);
    expect(heard).toEqual([]);
    end();
  });
});
