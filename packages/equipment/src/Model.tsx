import { useEffect, useMemo } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as T from 'three';
import { GEN_RUNNING, type PlacedUnit } from '@openline3d/core';
import { assetUrl, HitBox, usePick, type UnitModelProps } from '@openline3d/scene-kit';
import { useSessionStore, type Session } from '@openline3d/session';
import { files, type Placement } from './catalog';
import { paintDisplay, screenKey } from './readout';

type State = ReturnType<Session['getState']>;
type Meter = [number, number, number, number, number];
type Print = [number, string, string, string, CanvasTextAlign, CanvasTextBaseline, number, number, number, number, number, number, number, number, number];

function labels(ctx: CanvasRenderingContext2D, words: Print[], unit: PlacedUnit, placement: Placement, s: State) {
  const asset = files.get(placement.file)!;
  const example = asset.uses.find(([doc, key, ids]) => doc === s.model.doc.id && key === unit.key && ids.length === placement.slots.length && ids.every((id,i) => id === placement.slots[i]));
  for (const [slot, text, font, color, align, baseline, a,b,c,d,e,f,x,y,max] of words) {
    let word = text;
    if (slot === -2) {
      if (!example) continue;
      if (unit.key !== asset.original) {
        if (asset.original.endsWith('-A') && unit.key.endsWith('-B')) word = word.replaceAll(/-A\b/g, '-B');
        else if (/[A-Z]+[-\d]+[A-Z]?/.test(text) && !/^\d/.test(text)) continue;
      }
    } else {
      const id = placement.slots[slot];
      const tag = slot === -1 ? unit.tag : id && s.model.nodes.get(id)?.tag;
      if (!tag) continue;
      const source = slot === -1 ? asset.original : asset.ids[slot]!;
      word = text.includes(source) ? text.replace(source, () => tag) : tag;
    }
    ctx.setTransform(a,b,c,d,e,f);
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillStyle = color;
    ctx.fillText(word,x,y,max);
  }
  ctx.resetTransform();
}

function bind(source: T.Object3D, unit: PlacedUnit, placement: Placement, session: Session) {
  const root = source.clone(true);
  const dispose: (T.Material|T.Texture)[] = [];
  const update: ((s: State) => void)[] = [];
  const animate: ((dt:number) => void)[] = [];
  const initial = session.getState();
  const seen = new Map<T.Material,T.Material>();
  const slots = placement.slots;
  const kind = files.get(placement.file)!.kind;
  function texture(map: T.Texture, copy: boolean) {
    const canvas = document.createElement('canvas');
    const image = map.image as ImageBitmap;
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    if (copy) {
      ctx.setTransform(1,0,0,-1,0,canvas.height);
      ctx.drawImage(image,0,0);
      ctx.resetTransform();
    }
    const paint = new T.CanvasTexture(canvas);
    paint.offset.copy(map.offset);
    paint.repeat.copy(map.repeat);
    paint.colorSpace = T.SRGBColorSpace;
    paint.anisotropy = 8;
    dispose.push(paint);
    return {ctx,paint};
  }
  function screen(m: T.MeshStandardMaterial, id: string, meters?: Meter[]) {
    const {ctx,paint} = texture(m.emissiveMap!,false);
    m.emissiveMap = paint;
    const {width,height} = ctx.canvas;
    ctx.fillStyle = '#081116';
    ctx.fillRect(0,0,width,height);
    const tiles: Meter[] = meters ?? [[-1,0,0,width,height]];
    for (const [slot,x,y,w,h] of tiles) {
      const key = slot < 0 ? id : slots[slot];
      if (!key) continue;
      let previous: string | undefined;
      update.push(s => {
        const value = screenKey(s,key,kind);
        if (value === previous) return;
        previous = value;
        ctx.save();
        ctx.translate(x,y);
        ctx.beginPath();
        ctx.rect(0,0,w,h);
        ctx.clip();
        paintDisplay(ctx,w,h,s,key,kind);
        ctx.restore();
        paint.needsUpdate = true;
      });
    }
  }
  function motion(o: T.Object3D, id:string) {
    const {role,axis,rate,span,state,slot} = o.userData;
    if (role === 'pose') {
      const device = slots[slot];
      o.visible = false;
      if (!device) return;
      let last: string | undefined;
      update.push(s => {
        const v = s.views[device];
        const pos = v?.positionKnown ? v.position ?? 'open' : 'unknown';
        o.visible = state === pos;
        if (o.visible && last && last !== pos) {
          if (pos === 'racked-out') o.position.z = -.12;
          else if (last === 'racked-out') o.position.z = .12;
        }
        last = pos;
      });
      animate.push(dt => { if (o.visible) o.position.z = T.MathUtils.damp(o.position.z,0,9,dt); });
      return;
    }
    if (role === 'fan' || role === 'shaft') {
      let speed = 0, target = 0;
      update.push(s => {
        const v = s.views[id]!;
        const on = v.positionKnown && v.loadState === 'live' && (v.type !== 'load' || (v.kwKnown && v.kw > 0));
        target = on ? (rate ?? 1) * 14 : 0;
      });
      animate.push(dt => {
        speed = T.MathUtils.damp(speed,target,2,dt);
        if (speed < .01) return;
        if (role === 'shaft') {
          if (axis === 'z') o.rotation.z -= speed * dt;
          else o.rotation.x += speed * dt;
        } else if (o.children.length > 1) {
          for (const blade of o.children) blade.rotation.y += speed * dt;
        } else o.rotation.y += speed * dt;
      });
    }
    if (!['selector','lever','fuel','stack','gauge'].includes(role)) return;
    const around = role === 'lever' ? 'x' : 'z';
    let target: number | undefined;
    update.push(s => {
      const v = s.views[id]!;
      const g = s.plant.state.generators[id];
      const known = v.positionKnown && !v.stale;
      const load = v.kwKnown && v.loadState === 'live' ? Math.min(1,(v.pct ?? 100)/100) : 0;
      const first = target === undefined;
      switch (role) {
        case 'selector': target = !known ? 0 : v.automatic ? .7 : -.7; break;
        case 'lever': target = !known || v.position === 'tripped' ? 0 : (v.position === 'closed' ? -1 : 1)*(span ?? .5); break;
        case 'gauge': target = .55 * Math.PI - 1.75 * load * load; break;
        case 'fuel': o.visible = known && s.plant.fuelKnown(id); target = (50-g!.fuelPct)*Math.PI*.0135; break;
        case 'stack': target = !known ? -.45 : GEN_RUNNING.includes(g!.state) ? -.95 : 0; break;
      }
      if (first) o.rotation[around] = target!;
    });
    animate.push(dt => {o.rotation[around] = T.MathUtils.damp(o.rotation[around],target!,role === 'lever' ? 21 : 7,dt);});
  }
  function visit(o:T.Object3D, parentSlot: number, effect?: T.Object3D) {
    const slot = o.userData.slot ?? parentSlot;
    const id = slots[slot] ?? unit.ids[0]!;
    if (o.userData.role) {
      effect = o;
      if (slot >= 0 && !slots[slot] && !['pose','display'].includes(o.userData.role)) o.visible = false;
      else motion(o,id);
    }
    if (o instanceof T.Mesh) {
      const src: T.MeshStandardMaterial = o.material;
      o.castShadow = o.receiveShadow = !src.transparent;
      const {role,index,color,terminal} = effect?.userData ?? {};
      const {meters,print} = src.userData;
      const lamp = ['pilot','status','feed','rack','tip'].includes(role);
      if (meters || print || lamp || role === 'display' || role === 'flag') {
        if (seen.has(src) && !effect) o.material = seen.get(src);
        else {
          const m = src.clone();
          o.material = m;
          dispose.push(m);
          if (!effect) seen.set(src,m);
          if (print && src.map) {
            const {ctx,paint} = texture(src.map,true);
            labels(ctx,print,unit,placement,initial);
            m.map = paint;
          }
          if ((meters || role === 'display') && m.emissiveMap) screen(m,id,meters);
          if (role === 'flag' && m.map) {
            const {ctx,paint} = texture(m.map,false);
            m.map = paint;
            let last = '';
            update.push(s => {
              const v = s.views[id]!;
              const value = v.positionKnown ? v.position ?? '?' : '?';
              if (value === last) return;
              last = value;
              const {width:w,height:h} = ctx.canvas;
              ctx.fillStyle = value === 'closed' ? '#b91e20' : value === 'open' ? '#157544' : '#5e6267';
              ctx.fillRect(0,0,w,h);
              ctx.fillStyle = '#fff';
              ctx.textAlign = 'center';
              ctx.font = 'bold '+h*.8+'px Arial';
              ctx.fillText(value.toUpperCase(),w/2,h*.8,w*.92);
              paint.needsUpdate = true;
            });
          }
          if (lamp) {
            let lit = false, time = 0;
            update.push(s => {
              const v = s.views[id]!;
              const a = s.plant.state.ats[id];
              const ends = s.solution.nodes[id]!.terminals;
              const known = v.positionKnown && !v.stale && v.tone !== 'unknown';
              lit = known && v.loadState === 'live';
              if (role === 'pilot' && a) lit = known && [ends.normal?.live, a.position === 'normal', ends.emergency?.live, a.position === 'emergency', a.startSignal][index] === true;
              if (role === 'feed') lit = known && (ends['feed'+terminal]?.live ?? lit);
              if (role === 'tip') { m.color.set(known ? 0x171a1e : 0x8e9297); return; }
              if (role === 'rack' || role === 'feed') {
                m.color.copy(src.color).multiplyScalar(lit ? 1 : .45);
                m.emissiveIntensity = lit ? src.emissiveIntensity : 0;
              } else {
                const hue = color ?? (s.plant.state.ups[id]?.mode === 'battery' ? '#f6ad21' : '#46c96b');
                m.color.set(known ? hue : '#979ba0').multiplyScalar(lit ? 1 : .24);
                m.emissive?.set(hue);
                m.emissiveIntensity = lit ? 1.4 : 0;
              }
            });
            if (role === 'rack') animate.push(dt => {
              time += dt;
              if (lit) m.emissiveIntensity = src.emissiveIntensity*(.85+.15*Math.sin(17*time));
            });
          }
        }
      }
    }
    for (const child of o.children) visit(child,slot,effect);
  }
  visit(root,0);
  let last: State | undefined;
  function refresh() {
    const s = session.getState();
    if (s !== last && s.model === initial.model) for (const change of update) change(s);
    last = s;
  }
  refresh();
  return { root, step(dt:number) { refresh(); for (const move of animate) move(Math.min(.1,dt)); },
    dispose() {for (const resource of dispose) resource.dispose();} };
}

function Equipment({unit,placement}: UnitModelProps & {placement:Placement}) {
  const session = useSessionStore();
  const source = useLoader(GLTFLoader,assetUrl('equipment/'+placement.file+'.glb'));
  const item = useMemo(() => bind(source.scene,unit,placement,session),[source,unit,placement,session]);
  useEffect(() => () => item.dispose(),[item]);
  useFrame((_,dt) => item.step(dt));
  return <primitive object={item.root} position-x={placement.x} dispose={null} />;
}

export function Model({unit}: UnitModelProps) {
  const pick = usePick(unit.key);
  const placements = unit.props!.placements as Placement[];
  return <group {...pick}>
    {placements.map((p,i) => <Equipment key={i} placement={p} unit={unit} />)}
    {unit.parts.filter(p => p.part === 'cell').map((p,i) => <HitBox key={i} id={p.id} size={p.size} position={p.center} />)}
  </group>;
}
