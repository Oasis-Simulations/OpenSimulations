/** Ambient occlusion, a restrained bloom on lamps only, a slight vignette, the ACES curve, edges. */
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, FXAA, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { Tier, Tiers } from './quality';
import { useView } from './view';

export const EXPOSURE = 0.95;

export function Post({ tier }: { tier: Tier }) {
  if (tier === 'low') return null;
  const high = tier === 'high';
  return (
    <EffectComposer key={tier} multisampling={0} enableNormalPass={false}>
      {high ? <N8AO aoRadius={0.6} intensity={2.1} distanceFalloff={1} quality="medium" halfRes color="#10161a" /> : <></>}
      <Bloom luminanceThreshold={1.6} luminanceSmoothing={0.2} intensity={high ? 0.32 : 0.25} radius={0.55} levels={5} mipmapBlur />
      <Vignette offset={0.32} darkness={0.26} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      {high ? <SMAA /> : <FXAA />}
    </EffectComposer>
  );
}

/** Reads the name of the graphics card, then times the settled scene once per tier. */
export function Probe({ tiers }: { tiers: Tiers }) {
  const gl = useThree((s) => s.gl);
  const view = useView();
  const st = useRef({ frames: 0, samples: [] as number[], done: false, last: 0, slow: true });
  useEffect(() => {
    let name = '';
    try {
      const ctx = gl.getContext();
      const ext = ctx.getExtension('WEBGL_debug_renderer_info');
      name = String(ctx.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : ctx.RENDERER));
    } catch {
      // a browser that hides the name gets the default tier and the measurement below
    }
    tiers.probe(name);
  }, [gl, tiers]);
  useFrame(() => {
    const s = st.current;
    const now = performance.now();
    const ms = now - s.last;
    s.last = now;
    // a gap means the loop was resting, not that a frame was slow. So does a frame that waited for its
    // turn while nothing moved, see pace.ts.
    const slow = s.slow;
    s.slow = !view.awake;
    if (slow) return;
    if (ms < 200) view.stats.frameMs += (ms - view.stats.frameMs) * 0.08;
    if (s.done || view.frozen || document.hidden || !tiers.automatic || ms > 200) return;
    // the measurement needs frames in a row
    view.wake(100);
    if (++s.frames < 90) return;
    s.samples.push(ms);
    if (s.samples.length < 90) return;
    s.samples.sort((a, b) => a - b);
    const again = tiers.measured(s.samples[45]!);
    st.current = { frames: 0, samples: [], done: !again, last: now, slow: true };
  });
  return null;
}
