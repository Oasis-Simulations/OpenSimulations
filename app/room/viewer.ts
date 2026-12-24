import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TONES, type Session } from '@openline3d/session';
import { roomParts } from './equipment';
import type { Plan } from './plan';
import { routes } from './routes';

const V = T.Vector3;
const clamp = T.MathUtils.clamp;

export function makeViewer(host: HTMLDivElement, tags: HTMLDivElement, session: Session, plan: Plan, mode: (walk: boolean) => void) {
  const model = session.getState().model;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(25, 1, .055, 1000);
  const renderer = new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label','Electrical room. Drag to orbit, scroll to zoom, click equipment to inspect.');
  host.append(canvas);
  const controls = new OrbitControls(camera,canvas);
  controls.maxPolarAngle = Math.PI * .49;
  controls.minDistance = .95;
  controls.zoomSpeed = 1.08;
  controls.rotateSpeed = .65;

  const size = Math.max(plan.width, plan.length);
  const sun = new T.DirectionalLight(0xfff7e9,2.04);
  sun.position.set(-.48,1,.52).multiplyScalar(size);
  sun.castShadow = true;
  const extent = size * .8 + 2;
  Object.assign(sun.shadow.camera, {left:-extent, right:extent, top:extent,bottom:-extent,far:size*3+10});
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias = .023;
  sun.shadow.radius = 3;
  const rim = new T.DirectionalLight(0xe0f1ff, .73);
  rim.position.set(1,.45,-.8);
  scene.add(new T.HemisphereLight(0xf0f8ff,0xe0e5ed,1.63),sun,rim);
  const {parts, points} = roomParts(plan);
  const equipment = parts.build(scene,model);
  const links = routes(plan, model);
  scene.add(...links.meshes);
  const marker = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry()), new T.LineBasicMaterial({color:0x008a91,depthTest:false}));
  marker.renderOrder = 4;
  marker.visible = false;
  scene.add(marker);

  const buttons = [...tags.querySelectorAll('button')];
  let width = 1, height = 1;
  let atHome = true, walk = false;
  let frame = 0;
  let selected: string|null = null;
  let showTags = true;
  const keys = new Set<string>();
  let tween: ((now:number) => boolean) | null = null;
  function redraw() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  function placeLabels() {
    const s = session.getState();
    const eye = camera.position;
    const taken: {x:number; y:number; r:number}[] = [];
    const labels = plan.units.map((unit,i) => {
      const important = plan.byId.get(s.hovered ?? '') === unit || plan.byId.get(selected ?? '') === unit;
      const y = unit.height + (unit.kind === 'utility' ? .85 : ['generator','transformer'].includes(unit.kind) ? .43 : .04);
      const anchor = new V(unit.x,y,unit.z);
      const distance = eye.distanceTo(anchor);
      const scale = height / (2 * distance * Math.tan(camera.fov * Math.PI / 360));
      const key = ['rack-row','generator','utility','ups','lineup'].includes(unit.kind);
      const primary = ['utility','generator','ups'].includes(unit.kind);
      const score = (important ? 10000 : 0) + (unit.kind === 'utility' ? 400 : primary ? 300 : key ? 100 : 0) + scale;
      return {unit,button:buttons[i],anchor,score,important,key,scale,primary};
    });
    labels.sort((a,b) => b.score-a.score);
    for(const {button,unit,anchor,important,key,scale,primary} of labels) {
      if (!button) continue;
      const p = anchor.project(camera);
      const x = Math.round((p.x+1)*width/2);
      const y = Math.round((1-p.y)*height/2) - 11;
      const r = Math.min(74,unit.tag.length*3.6+15) + (important ? 44 : 0);
      const extra = primary ? 2 : scale < 31 ? 28 : 4;
      const ok = p.z >= -1 && p.z < 1 && x > -r && x < width+r && y < height-36 && (important || (y>23 && x>r && x<width-r));
      const visible = ok && (important || (showTags && (key || scale>31 || plan.units.length<20) &&
        !taken.some(t => Math.abs(t.x-x)<t.r+r+extra && Math.abs(t.y-y)<24+extra*.6)));
      button.hidden = !visible;
      if (visible) {
        const left = clamp(x,r+3,Math.max(r+3,width-r-3));
        const top = clamp(y,30,height-40);
        button.style.transform = 'translate('+left+'px,'+top+'px) translate(-50%,-100%)';
        taken.push({x:left, y:top, r});
      }
    }
  }

  let last = 0;
  function render(now: number) {
    frame = 0;
    if (tween) {
      if (tween(now)) redraw();
      else tween = null;
    }
    if (walk && keys.size) {
      move(Math.min((now-last)/1000,.05));
      redraw();
    }
    last = now;
    camera.updateMatrixWorld();
    placeLabels();
    renderer.render(scene,camera);
  }

  function fly(at: T.Vector3, pos: T.Vector3, fov: number, immediate = false) {
    const start = performance.now();
    const from = camera.position.clone(), target = controls.target.clone(), lens = camera.fov;
    const instant = immediate || matchMedia('(prefers-reduced-motion: reduce)').matches;
    tween = now => {
      const t = instant ? 1 : clamp((now-start)/630,0,1);
      const k = t*t*(3-2*t);
      camera.position.lerpVectors(from,pos,k);
      controls.target.lerpVectors(target,at,k);
      camera.fov = lens+(fov-lens)*k;
      camera.updateProjectionMatrix();
      controls.update();
      return t<1;
    };
    if (instant) { tween(start); tween = null; }
    redraw();
  }

  function setWalk(value:boolean) {
    walk = value;
    mode(value);
    controls.enabled = !value;
    keys.clear();
    tween = null;
  }

  function home(immediate = false) {
    setWalk(false);
    atHome = true;
    const direction = new V(.49,.9,1).normalize();
    const across = new V().crossVectors(camera.up, direction).normalize();
    const up = new V().crossVectors(direction, across);
    const target = new V(0,.86,0);
    const fov = 22;
    const tan = Math.tan(fov*Math.PI/360);
    let distance = 0;
    for(const x of [-plan.width/2,plan.width/2]) for(const z of [-plan.length/2,plan.length/2]) for(const y of [-.48,2.45]) {
      const v = new V(x,y,z).sub(target);
      const dx = Math.abs(v.dot(across))/(tan*camera.aspect*.957);
      const dy = Math.abs(v.dot(up))/(tan*Math.max(.6,.98-54/height));
      distance = Math.max(distance,v.dot(direction)+Math.max(dx,dy));
    }
    controls.maxDistance = distance*2;
    camera.far = Math.max(250,distance*4);
    fly(target,direction.multiplyScalar(distance).add(target),fov,immediate);
  }

  function select(id: string|null) {
    selected = id;
    links.coat(id);
    marker.visible = false;
    if (!id) return home();
    setWalk(false);
    const edge = model.edges.get(id);
    const u = plan.byId.get(edge?.from ?? id);
    if (!u) return;
    atHome = false;
    const dest = edge && plan.byId.get(edge.to);
    if (dest && dest !== u) {
      const at = new V((u.x+dest.x)/2,.95,(u.z+dest.z)/2);
      const distance = Math.max(5, Math.hypot(u.x-dest.x,u.z-dest.z)+3) / Math.min(1,camera.aspect);
      fly(at, new V(.21,1,.57).multiplyScalar(distance).add(at),48);
      return;
    }
    const cell = points.get(id);
    const at = cell ?? new V(u.x,u.height*.51,u.z+u.length/2);
    marker.visible = true;
    if (cell) {
      marker.position.copy(cell);
      marker.scale.set(.83,.823,.14);
    } else {
      marker.position.set(u.x,u.height/2,u.z);
      marker.scale.set(u.width+.1,u.height+.08,u.length+.18);
    }
    // Stay in this aisle even when the selected lineup is wider than the viewport.
    const distance = cell ? 1.7 : 2.08;
    const fit = 2 * Math.atan((u.width+.53)/(camera.aspect*distance*2))*180/Math.PI;
    fly(at,new V(distance*.173,distance*.36,distance).add(at),cell ? 47 : clamp(fit,66,94));
  }

  function startWalk() {
    if (walk) return home();
    setWalk(true);
    atHome = false;
    canvas.focus({preventScroll:true});
    const u = plan.byId.get(selected ?? '');
    camera.position.set(u?.x ?? 0,1.64,u ? u.z+u.length/2+1.38 : plan.length/2-.36);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(-.14,0,0);
    camera.fov = 72;
    camera.updateProjectionMatrix();
    redraw();
  }
  function move(dt: number) {
    const down = (key:string,alt:string) => Number(keys.has(key)||keys.has(alt));
    const delta = new V(down('d','arrowright')-down('a','arrowleft'),0,down('s','arrowdown')-down('w','arrowup'));
    delta.normalize().multiplyScalar(dt*3).applyAxisAngle(camera.up,camera.rotation.y);
    const v = camera.position;
    const clear = (x:number,z:number) => !plan.units.some(u => Math.abs(x-u.x)<u.width/2+.18 && Math.abs(z-u.z)<u.length/2+.18);
    if (clear(v.x+delta.x,v.z)) v.x = clamp(v.x+delta.x,.17-plan.width/2,plan.width/2-.17);
    if (clear(v.x,v.z+delta.z)) v.z = clamp(v.z+delta.z,.17-plan.length/2,plan.length/2-.17);
  }
  function zoom(factor:number) {
    if (walk) return;
    atHome = false;
    const target = controls.target.clone();
    fly(target,camera.position.clone().sub(target).multiplyScalar(factor).add(target),camera.fov);
  }

  const ray = new T.Raycaster();
  function hit(e:PointerEvent) {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((e.clientX-b.left)*2/width-1,1-(e.clientY-b.top)*2/height),camera);
    const meshes = links.meshes[0].visible ? [...equipment.pick,...links.meshes] : equipment.pick;
    const h = ray.intersectObjects(meshes,false)[0];
    return (h?.object.userData.ids[h.instanceId!] ?? null) as string|null;
  }
  const events = new AbortController();
  const options = {signal:events.signal};
  let down: PointerEvent|null = null;
  let hoverTime = 0;
  canvas.addEventListener('pointerdown', e => {
    down = e;
    canvas.focus({preventScroll:true});
    if (walk) canvas.setPointerCapture(e.pointerId);
  },options);
  canvas.addEventListener('pointermove', e => {
    if (e.buttons) {
      if (walk) {
        camera.rotation.y -= e.movementX*.005;
        camera.rotation.x = clamp(camera.rotation.x-e.movementY*.005,-1.38,1.38);
        redraw();
      }
      return;
    }
    if (e.timeStamp-hoverTime < 35) return;
    hoverTime = e.timeStamp;
    const id = hit(e);
    canvas.style.cursor = id ? 'pointer' : 'grab';
    const s = session.getState();
    if (s.hovered !== id) s.hover(id);
  },options);
  canvas.addEventListener('pointerup', e => {
    if (down && down.button === 0 && e.pointerId === down.pointerId && Math.hypot(down.clientX-e.clientX,down.clientY-e.clientY)<4) {
      const id = hit(e);
      if (id || !walk) session.getState().select(id);
    }
    down = null;
  },options);
  canvas.addEventListener('pointerleave', () => session.getState().hover(null),options);
  canvas.addEventListener('keydown',e => {
    const key = e.key.toLowerCase();
    if (walk && ['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright'].includes(key)) {
      e.preventDefault();
      keys.add(key);
      redraw();
    }
  },options);
  canvas.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()),options);
  canvas.addEventListener('blur', () => keys.clear(),options);
  controls.addEventListener('change',redraw);
  controls.addEventListener('start',() => {
    atHome = false;
    tween = null;
  });
  const resize = () => {
    width = Math.max(1,host.clientWidth);
    height = Math.max(1,host.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(width,height,false);
    camera.setViewOffset(width,height,0,Math.min(19,height*.045),width,height);
    if (atHome) home(true);
    redraw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  const color = new T.Color();
  function paint() {
    const s = session.getState();
    function tint(id:string) {
      const state = s.views[id] ?? s.groups[id] ?? s.edges[id];
      return color.set(TONES[state?.tone ?? 'unknown'].hex);
    }
    equipment.illuminate(tint);
    links.illuminate(tint);
    redraw();
  }
  paint();
  if (session.getState().selected) select(session.getState().selected);
  const unsubscribe = session.subscribe((state,prev) => {
    if (state.model !== model) return;
    if (state.views !== prev.views || state.edges !== prev.edges || state.groups !== prev.groups) paint();
    if (state.selections !== prev.selections || state.selected !== prev.selected) select(state.selected);
    if (state.hovered !== prev.hovered) redraw();
  });
  return {
    home: () => home(), zoom, walk:startWalk,
    tags(on:boolean) { showTags=on; redraw(); },
    cables(on:boolean) { links.meshes.forEach(m => m.visible=on); redraw(); },
    dispose() {
      unsubscribe();
      events.abort();
      observer.disconnect();
      controls.dispose();
      cancelAnimationFrame(frame);
      scene.traverse(obj => {
        if (obj instanceof T.Mesh || obj instanceof T.Line) {
          obj.geometry.dispose();
          obj.material.map?.dispose();
          obj.material.dispose();
          if (obj instanceof T.InstancedMesh) obj.dispose();
        }
      });
      sun.shadow.dispose();
      renderer.dispose();
      canvas.remove();
    }
  };
}
