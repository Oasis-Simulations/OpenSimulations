import { useEffect, useMemo } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as T from 'three';
import { GEN_RUNNING, type PlacedUnit } from '@openline3d/core';
import { assetUrl, HitBox, usePick, type UnitModelProps } from '@openline3d/scene-kit';
import { useSessionStore, type Session } from '@openline3d/session';
import { files, type Placement } from './catalog';
import { ModelLoader } from './loader';
import { finish } from './openings';
import { plateOwner, plateText } from './plates';
import { paintDisplay, screenKey } from './readout';

type State = ReturnType<Session['getState']>;
type Meter = [number, number, number, number, number];
type Print = [number, string, string, string, CanvasTextAlign, CanvasTextBaseline, number, number, number, number, number, number, number, number, number, owner?: number];

/** Prints the plates of a unit with the words of the open drawing. */
function labels(ctx: CanvasRenderingContext2D, words: Print[], unit: PlacedUnit, placement: Placement, s: State) {
  const asset = files.get(placement.file)!;
  const { doc, nodes } = s.model;
  const example = asset.uses.find(
    ([name, key, ids]) => name === doc.id && key === unit.key && ids.length === placement.slots.length && ids.every((id, i) => id === placement.slots[i]),
  );
  const untouched = example && doc.origin?.kind === 'sample';
  const ownerOf = plateOwner(words, placement.slots, unit.assembly ?? unit.key);
  for (const print of words) {
    const [slot, text, font, color, align, baseline, a, b, c, d, e, f, x, y, max] = print;
    let word: string | null = text;
    if (slot === -2) {
      if (!untouched || unit.key !== asset.original) {
        const id = ownerOf(print);
        word = id ? plateText(text, s.model, id) : null;
        if (word === null && untouched) {
          if (asset.original.endsWith('-A') && unit.key.endsWith('-B')) word = text.replaceAll(/-A\b/g, '-B');
          else if (!/[A-Z]+[-\d]+[A-Z]?/.test(text) || /^\d/.test(text)) word = text;
        }
        if (!word) continue;
      }
    } else {
      const id = placement.slots[slot];
      const tag = slot === -1 ? unit.tag : id && nodes.get(id)?.tag;
      if (!tag) continue;
      const source = slot === -1 ? asset.original : asset.ids[slot]!;
      word = text.includes(source) ? text.replace(source, () => tag) : tag;
    }
    ctx.setTransform(a, b, c, d, e, f);
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillStyle = color;
    ctx.fillText(word, x, y, max);
  }
  ctx.resetTransform();
}

const FLAGS: Record<string, [text: string, ground: string, ink: string]> = {
  closed: ['I  CLOSED', '#c4261d', '#fff'],
  tripped: ['TRIPPED', '#e8701a', '#1a1208'],
  unknown: ['NOT KNOWN', '#7d858c', '#101214'],
};
/** The flag of a breaker. One that is racked out shows the same flag as an open one. */
function paintFlag(g: CanvasRenderingContext2D, position: string) {
  const { width: w, height: h } = g.canvas;
  const [text, ground, ink] = FLAGS[position] ?? ['O  OPEN', '#1f8a4c', '#fff'];
  g.fillStyle = '#101112';
  g.fillRect(0, 0, w, h);
  g.fillStyle = ground;
  g.fillRect(w * 0.04, h * 0.1, w * 0.92, h * 0.8);
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `800 ${h * 0.6}px Arial, Helvetica, sans-serif`;
  g.fillText(text, w / 2, h * 0.53, w * 0.84);
}
/** The mark on the end of a handle: on, off, or neither. */
function paintTip(g: CanvasRenderingContext2D, position: string) {
  const { width: w, height: h } = g.canvas;
  const mark = position === 'closed' ? 'I' : position === 'open' ? 'O' : '';
  g.fillStyle = mark === 'I' ? '#c62828' : mark ? '#2f8f5b' : '#3a3f43';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${h * 0.7}px Arial, Helvetica, sans-serif`;
  g.fillText(mark, w / 2, h * 0.53);
}

function bind(source: T.Object3D, unit: PlacedUnit, placement: Placement, session: Session) {
  const root = source.clone(true);
  const dispose: (T.Material | T.Texture)[] = [];
  const update: ((s: State) => void)[] = [];
  const animate: ((dt: number) => void)[] = [];
  const initial = session.getState();
  const seen = new Map<T.Material, T.Material>();
  const slots = placement.slots;
  const kind = files.get(placement.file)!.kind;
  function texture(map: T.Texture, copy: boolean) {
    const canvas = document.createElement('canvas');
    const image = map.image as ImageBitmap;
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    if (copy) {
      ctx.setTransform(1, 0, 0, -1, 0, canvas.height);
      ctx.drawImage(image, 0, 0);
      ctx.resetTransform();
    }
    const paint = new T.CanvasTexture(canvas);
    paint.offset.copy(map.offset);
    paint.repeat.copy(map.repeat);
    paint.colorSpace = T.SRGBColorSpace;
    paint.anisotropy = 8;
    dispose.push(paint);
    return { ctx, paint };
  }
  function screen(m: T.MeshStandardMaterial, id: string, meters?: Meter[]) {
    const { ctx, paint } = texture(m.emissiveMap!, false);
    m.emissiveMap = paint;
    const { width, height } = ctx.canvas;
    ctx.fillStyle = '#081116';
    ctx.fillRect(0, 0, width, height);
    const tiles: Meter[] = meters ?? [[-1, 0, 0, width, height]];
    for (const [slot, x, y, w, h] of tiles) {
      const key = slot < 0 ? id : slots[slot];
      if (!key) continue;
      let previous: string | undefined;
      update.push((s) => {
        const value = screenKey(s, key, kind);
        if (value === previous) return;
        previous = value;
        ctx.save();
        ctx.translate(x, y);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        paintDisplay(ctx, w, h, s, key, kind);
        ctx.restore();
        paint.needsUpdate = true;
      });
    }
  }
  function motion(o: T.Object3D, id: string) {
    const { role, axis, rate, span, state, slot } = o.userData;
    if (role === 'pose') {
      const device = slots[slot];
      o.visible = false;
      if (!device) return;
      let last: string | undefined;
      update.push((s) => {
        const v = s.views[device];
        const pos = v?.positionKnown ? (v.position ?? 'open') : 'unknown';
        o.visible = state === pos;
        if (o.visible && last && last !== pos) {
          if (pos === 'racked-out') o.position.z = -0.12;
          else if (last === 'racked-out') o.position.z = 0.12;
        }
        last = pos;
      });
      animate.push((dt) => {
        if (o.visible) o.position.z = T.MathUtils.damp(o.position.z, 0, 9, dt);
      });
      return;
    }
    if (role === 'fan' || role === 'shaft') {
      let speed = 0,
        target = 0;
      update.push((s) => {
        const v = s.views[id]!;
        const on = v.positionKnown && v.loadState === 'live' && (v.type !== 'load' || (v.kwKnown && v.kw > 0));
        target = on ? (rate ?? 1) * 14 : 0;
      });
      animate.push((dt) => {
        speed = T.MathUtils.damp(speed, target, 2, dt);
        if (speed < 0.01) return;
        if (role === 'shaft') {
          if (axis === 'z') o.rotation.z -= speed * dt;
          else o.rotation.x += speed * dt;
        } else if (o.children.length > 1) {
          for (const blade of o.children) blade.rotation.y += speed * dt;
        } else o.rotation.y += speed * dt;
      });
    }
    if (!['selector', 'lever', 'fuel', 'stack', 'gauge'].includes(role)) return;
    const around = role === 'lever' ? 'x' : 'z';
    let target: number | undefined;
    update.push((s) => {
      const v = s.views[id]!;
      const g = s.plant.state.generators[id];
      const known = v.positionKnown && !v.stale;
      const load = v.kwKnown && v.loadState === 'live' ? Math.min(1, (v.pct ?? 100) / 100) : 0;
      const first = target === undefined;
      switch (role) {
        case 'selector':
          target = !known ? 0 : v.automatic ? 0.7 : -0.7;
          break;
        case 'lever':
          target = !known || v.position === 'tripped' ? 0 : (v.position === 'closed' ? -1 : 1) * (span ?? 0.5);
          break;
        case 'gauge':
          target = 0.55 * Math.PI - 1.75 * load * load;
          break;
        case 'fuel':
          o.visible = known && s.plant.fuelKnown(id);
          target = (50 - g!.fuelPct) * Math.PI * 0.0135;
          break;
        case 'stack':
          target = !known ? -0.45 : GEN_RUNNING.includes(g!.state) ? -0.95 : 0;
          break;
      }
      if (first) o.rotation[around] = target!;
    });
    animate.push((dt) => {
      o.rotation[around] = T.MathUtils.damp(o.rotation[around], target!, role === 'lever' ? 21 : 7, dt);
    });
  }
  function visit(o: T.Object3D, parentSlot: number, effect?: T.Object3D) {
    const slot = o.userData.slot ?? parentSlot;
    const id = slots[slot] ?? unit.ids[0]!;
    if (o.userData.role) {
      effect = o;
      if (slot >= 0 && !slots[slot] && !['pose', 'display'].includes(o.userData.role)) o.visible = false;
      else motion(o, id);
    }
    if (o instanceof T.Mesh) {
      const src: T.MeshStandardMaterial = o.material;
      finish(src);
      o.castShadow = o.receiveShadow = !src.transparent;
      const { role, index, color, terminal } = effect?.userData ?? {};
      const { meters, print } = src.userData;
      const lamp = ['pilot', 'status', 'feed', 'rack'].includes(role);
      if (meters || print || lamp || role === 'display' || role === 'flag' || role === 'tip') {
        if (seen.has(src) && !effect) o.material = seen.get(src);
        else {
          const m = src.clone();
          o.material = m;
          dispose.push(m);
          if (!effect) seen.set(src, m);
          if (print && src.map) {
            const { ctx, paint } = texture(src.map, true);
            labels(ctx, print, unit, placement, initial);
            m.map = paint;
          }
          if ((meters || role === 'display') && m.emissiveMap) screen(m, id, meters);
          if ((role === 'flag' || role === 'tip') && m.map) {
            const { ctx, paint } = texture(m.map, false);
            m.map = paint;
            let last: string | undefined;
            update.push((s) => {
              const v = s.views[id]!;
              const value = v.positionKnown ? (v.position ?? 'open') : 'unknown';
              if (value === last) return;
              last = value;
              (role === 'flag' ? paintFlag : paintTip)(ctx, value);
              paint.needsUpdate = true;
            });
          }
          if (lamp) {
            let lit = false,
              time = 0;
            update.push((s) => {
              const v = s.views[id]!;
              const a = s.plant.state.ats[id];
              const ends = s.solution.nodes[id]!.terminals;
              const known = v.positionKnown && !v.stale && v.tone !== 'unknown';
              lit = known && v.loadState === 'live';
              if (role === 'pilot' && a)
                lit = known && [ends.normal?.live, a.position === 'normal', ends.emergency?.live, a.position === 'emergency', a.startSignal][index] === true;
              if (role === 'feed') lit = known && (ends['feed' + terminal]?.live ?? lit);
              if (role === 'rack' || role === 'feed') {
                m.color.copy(src.color).multiplyScalar(lit ? 1 : 0.45);
                m.emissiveIntensity = lit ? src.emissiveIntensity : 0;
              } else {
                const hue = color ?? (s.plant.state.ups[id]?.mode === 'battery' ? '#f6ad21' : '#46c96b');
                m.color.set(known ? hue : '#979ba0').multiplyScalar(lit ? 1 : 0.24);
                m.emissive?.set(hue);
                m.emissiveIntensity = lit ? 1.4 : 0;
              }
            });
            if (role === 'rack')
              animate.push((dt) => {
                time += dt;
                if (lit) m.emissiveIntensity = src.emissiveIntensity * (0.85 + 0.15 * Math.sin(17 * time));
              });
          }
        }
      }
    }
    for (const child of o.children) visit(child, slot, effect);
  }
  visit(root, 0);
  let last: State | undefined;
  function refresh() {
    const s = session.getState();
    if (s !== last && s.model === initial.model) for (const change of update) change(s);
    last = s;
  }
  refresh();
  return {
    root,
    step(dt: number) {
      refresh();
      for (const move of animate) move(Math.min(0.1, dt));
    },
    dispose() {
      for (const resource of dispose) resource.dispose();
    },
  };
}

function Equipment({ unit, placement }: UnitModelProps & { placement: Placement }) {
  const session = useSessionStore();
  const source = useLoader(ModelLoader, assetUrl('equipment/' + placement.file + '.glb'));
  const item = useMemo(() => bind(source.scene, unit, placement, session), [source, unit, placement, session]);
  useEffect(() => () => item.dispose(), [item]);
  useFrame((_, dt) => item.step(dt));
  return <primitive object={item.root} position-x={placement.x} dispose={null} />;
}

export function Model({ unit }: UnitModelProps) {
  const pick = usePick(unit.key);
  const placements = unit.props!.placements as Placement[];
  return (
    <group {...pick}>
      {placements.map((p, i) => (
        <Equipment key={i} placement={p} unit={unit} />
      ))}
      {unit.parts
        .filter((p) => p.part === 'cell')
        .map((p, i) => (
          <HitBox key={i} id={p.id} size={p.size} position={p.center} />
        ))}
    </group>
  );
}
