import * as THREE from 'three';
import { volts as voltText } from '@openline3d/core';
import { built, cableJacket, darkSteel, once, Parts, Pick, plateMaterial, hashRng, signMaterial, type Batch, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { LabelSheet } from '../shared/labelSheet';
import { conduit, hexBolts, oldCopper, oldZinc } from '../shared/steelwork';
import { beside, CABLE_R, cablePath, GUARD, GUARD_AZ, guardTop, terminatorAt } from './riser';
import { footprint, levels, phaseX, poleFor, poleR, RISER, type PoleClass } from './sizes';
import type { UtilityProps } from './spec';

/** Weathered pressure-treated pine: grey-brown, long grain, drying checks. */
const wood = (kind: 'pole' | 'arm') =>
  once(`utility-wood-${kind}`, () => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 1024;
    const g = c.getContext('2d')!;
    const rnd = hashRng(kind === 'pole' ? 4242 : 977);
    g.fillStyle = kind === 'pole' ? '#7b6a57' : '#8a7f70';
    g.fillRect(0, 0, 256, 1024);
    for (let i = 0; i < 1500; i++) {
      const x = rnd() * 256;
      const y = rnd() * 1024;
      const len = 60 + rnd() * 380;
      const v = rnd();
      g.strokeStyle = v < 0.5 ? `rgba(58,46,34,${0.05 + rnd() * 0.13})` : `rgba(176,164,146,${0.04 + rnd() * 0.12})`;
      g.lineWidth = 0.6 + rnd() * 1.6;
      // each stroke is drawn a tile up and a tile down too, so the grain has no seam
      for (const o of [-1024, 0, 1024]) {
        g.beginPath();
        g.moveTo(x, y + o);
        g.lineTo(x + (rnd() - 0.5) * 3, y + o + len);
        g.stroke();
      }
    }
    for (let i = 0; i < 14; i++) {
      const x = rnd() * 256;
      const y = rnd() * 700;
      g.strokeStyle = 'rgba(24,18,12,0.75)';
      g.lineWidth = 1 + rnd() * 1.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 2, y + 60 + rnd() * 240);
      g.stroke();
    }
    for (let i = 0; i < 5; i++) {
      const [x, y, r] = [rnd() * 256, rnd() * 1024, 4 + rnd() * 5];
      g.fillStyle = 'rgba(48,34,22,0.7)';
      g.beginPath();
      g.ellipse(x, y, r, r * 1.5, 0, 0, 7);
      g.fill();
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(kind === 'pole' ? 3 : 1, kind === 'pole' ? 7 : 1);
    map.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 1.2, roughness: 0.92, metalness: 0, envMapIntensity: 0.4 });
  });
const polymer = () => once('utility-polymer', () => new THREE.MeshStandardMaterial({ color: '#8d9396', roughness: 0.55, envMapIntensity: 0.6 }));
const shrink = () => once('utility-shrink', () => new THREE.MeshStandardMaterial({ color: '#8c3b34', roughness: 0.6, envMapIntensity: 0.5 }));
const fuseTube = () => once('utility-fuse', () => new THREE.MeshStandardMaterial({ color: '#cfccc2', roughness: 0.5 }));
const pvc = () => once('utility-pvc', () => new THREE.MeshStandardMaterial({ color: '#8b9094', roughness: 0.6 }));
const wrap = () => once('utility-wrap', () => new THREE.MeshStandardMaterial({ color: '#7d3026', roughness: 0.62 }));
const aluminium = () => once('utility-acsr', () => new THREE.MeshStandardMaterial({ color: '#a4a8aa', roughness: 0.5, metalness: 0.6 }));

/** A line that fades into the sky: the next pole is off the drawing. */
const faded = (insulated: boolean) =>
  once(`utility-span-${insulated}`, () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 4;
    const g = c.getContext('2d')!;
    const s = g.createLinearGradient(0, 0, 128, 0);
    s.addColorStop(0, '#fff');
    s.addColorStop(0.45, '#fff');
    s.addColorStop(1, '#000');
    g.fillStyle = s;
    g.fillRect(0, 0, 128, 4);
    return new THREE.MeshStandardMaterial({
      color: insulated ? '#202325' : '#8f9497',
      roughness: 0.55,
      metalness: insulated ? 0 : 0.5,
      alphaMap: new THREE.CanvasTexture(c),
      transparent: true,
      depthWrite: false,
    });
  });

function tube(b: Batch, mat: THREE.Material, pts: readonly V3[], r: number, seg = 24) {
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 7);
  b.add(g, mat);
  g.dispose();
}

/** A stack of weather sheds along +y, from y = 0 to `len`. */
function sheds(b: Batch, mat: THREE.Material, n: number, core: number, shed: number, len: number) {
  b.cyl(mat, core, core, len, 14, [0, len / 2, 0]);
  for (let i = 0; i < n; i++) b.cyl(mat, core + 0.004, i % 2 ? shed * 0.86 : shed, len * 0.045 + 0.006, 20, [0, (len * (i + 0.6)) / (n + 0.2), 0]);
}

/** Open fused cutout: hinge at the bottom, fuse tube across the front, hung on its bracket at a lean. */
function cutout(b: Batch, p: PoleClass, x: number, y: number, z: number) {
  const L = p.insul;
  b.box(oldZinc(), 0.045, 0.008, z - 0.05, [x, y, 0.05 + (z - 0.05) / 2]);
  b.push([x, y - L / 2, z + 0.02], [-0.3, 0, 0]);
  sheds(b, polymer(), p.sheds, 0.021, 0.05, L);
  b.box(oldZinc(), 0.05, 0.03, 0.06, [0, L / 2, -0.025]);
  // top contact and hood, bottom hinge
  b.box(oldZinc(), 0.036, 0.02, 0.16, [0, L + 0.012, 0.07]);
  b.box(oldZinc(), 0.05, 0.006, 0.07, [0, L + 0.034, 0.125], [0.2, 0, 0]);
  b.box(oldZinc(), 0.036, 0.02, 0.14, [0, -0.012, 0.06]);
  b.cyl(oldZinc(), 0.011, 0.011, 0.07, 12, [0, -0.02, 0.13], [0, 0, Math.PI / 2]);
  b.cyl(fuseTube(), 0.0125, 0.0125, L + 0.01, 14, [0, L / 2, 0.132]);
  b.cyl(oldCopper(), 0.0145, 0.0145, 0.04, 14, [0, L - 0.01, 0.132]);
  b.cyl(oldCopper(), 0.0145, 0.0145, 0.04, 14, [0, 0.01, 0.132]);
  // pull ring for the hot stick
  b.torus(oldZinc(), 0.017, 0.003, [0, L - 0.005, 0.163], [0, Math.PI / 2, 0]);
  b.pop();
  // where its terminals end up in the pole's frame
  const at = (u: number, w: number): V3 => [x, y - L / 2 + u * Math.cos(0.3) + w * Math.sin(0.3), z + 0.02 - u * Math.sin(0.3) + w * Math.cos(0.3)];
  return { top: at(L + 0.02, 0), bottom: at(-0.02, 0) };
}

function crossarm(b: Batch, len: number, y: number, r: number, z: number) {
  b.box(wood('arm'), 0.095, len, 0.12, [0, y, z], [0, 0, Math.PI / 2], true);
  b.cyl(oldZinc(), 0.008, 0.008, 2 * r + 0.2, 10, [0, y, 0], [Math.PI / 2, 0, 0]);
  b.box(oldZinc(), 0.06, 0.06, 0.006, [0, y, z + 0.063]);
}

/** A slack span leaving to the rear. The next pole stands about 30 m off at the same height. */
function span(b: Batch, from: V3, r: number, insulated = false) {
  const reach = 13;
  const pts: V3[] = [];
  for (let i = 0; i <= 8; i++) {
    const s = (i / 8) * reach;
    pts.push([from[0], from[1] - 1.3 * 4 * (s / 30) * (1 - s / 30), from[2] - s]);
  }
  tube(b, faded(insulated), pts, r, 20);
}

/** Conduit on brackets beside the pole, for the low-voltage service. Returns its place beside the pole. */
function conduitRiser(b: Batch, p: PoleClass, top: number) {
  const { x, r } = RISER;
  const px = x + 0.05;
  b.cyl(conduit(), r, r, top, 22, [px, top / 2, 0]);
  for (let y = 3.05; y < top - 0.3; y += 3.05) b.cyl(conduit(), r + 0.006, r + 0.006, 0.09, 22, [px, y, 0]);
  const n = Math.max(2, Math.ceil(top / 2.3));
  for (let i = 0; i < n; i++) {
    const y = 0.5 + ((top - 0.8) * i) / (n - 1);
    const pr = poleR(p, y);
    b.box(oldZinc(), px - pr + 0.01, 0.045, 0.045, [(px + pr) / 2 - 0.03, y, 0]);
    b.cyl(oldZinc(), r + 0.004, r + 0.004, 0.04, 22, [px, y, 0]);
  }
  return px;
}

/** Section of a U-guard: a round-backed channel with a flange on each side for the lag screws. */
function guardShape(half: number, high: number) {
  const { flange } = GUARD;
  const t = 0.003;
  const s = new THREE.Shape();
  const leg = high - half;
  s.moveTo(half + flange, -0.014);
  s.lineTo(half + flange, -0.014 + t);
  s.lineTo(half, t);
  s.lineTo(half, leg);
  s.absarc(0, leg, half, 0, Math.PI, false);
  s.lineTo(-half, t);
  s.lineTo(-half - flange, -0.014 + t);
  s.lineTo(-half - flange, -0.014);
  s.lineTo(-half + t, -0.006);
  s.lineTo(-half + t, leg);
  s.absarc(0, leg, half - t, Math.PI, 0, true);
  s.lineTo(half - t, -0.006);
  s.closePath();
  return s;
}

/** The run of guards from the ground up, each length over the head of the one below it. */
function guards(b: Batch, p: PoleClass) {
  const top = guardTop(p);
  const [x, , z] = beside(p, 0, GUARD_AZ, 0);
  b.push([x, 0, z], [0, GUARD_AZ + Math.PI / 2, 0]);
  // the pole gets thinner to the top, the guard leans with it
  b.push([0, 0, 0], [-Math.atan2(poleR(p, 0) - poleR(p, top), top), 0, 0]);
  for (let y = 0, i = 0; y < top; y += GUARD.length, i++) {
    const h = Math.min(GUARD.length, top - y);
    const g = new THREE.ExtrudeGeometry(guardShape(GUARD.half + (i % 2) * 0.0035, GUARD.high + (i % 2) * 0.0035), {
      depth: h + (i % 2) * 0.03,
      bevelEnabled: false,
      curveSegments: 14,
    });
    b.add(g, conduit(), [0, y + h, 0], [Math.PI / 2, 0, 0], undefined, true);
    g.dispose();
    for (const e of [-1, 1])
      for (let k = 0.12; k < h - 0.05; k += 0.44) b.cyl(oldZinc(), 0.0075, 0.0075, 0.007, 6, [e * (GUARD.half + GUARD.flange * 0.55), y + k, -0.003], [Math.PI / 2, 0, 0]);
  }
  // strap that takes the weight of the cables above the guard
  b.box(oldZinc(), 0.12, 0.03, 0.004, [0, top + 0.1, 0.078]);
  for (const e of [-1, 1]) b.box(oldZinc(), 0.004, 0.03, 0.095, [e * 0.058, top + 0.1, 0.032]);
  b.pop();
  b.pop();
}

function pole(key: string, p: PoleClass, t: UtilityProps & { tag: string }) {
  return built(key, (b) => {
    const ls = new LabelSheet(1024, 512);
    const l = levels(p);
    const rTop = poleR(p, p.H);
    const shaft = new THREE.CylinderGeometry(rTop, poleR(p, 0), p.H, 28);
    b.add(shaft, wood('pole'), [0, p.H / 2, 0], undefined, undefined, true);
    shaft.dispose();
    b.cyl(oldZinc(), rTop + 0.006, rTop + 0.006, 0.012, 28, [0, p.H + 0.004, 0]);

    if (p.form === 'primary') {
      const xs = phaseX(p);
      const zf = rTop + 0.065;
      // the line pulls to the rear, so the arm stands in front and is pulled against the pole
      crossarm(b, p.arm, l.arm, rTop, zf);
      crossarm(b, p.arm, l.cut, rTop, zf);
      crossarm(b, p.arm, l.arr, rTop + 0.01, zf + 0.01);
      guards(b, p);
      // wrap that keeps animals off the live parts above it
      const w0 = l.arr - 0.48;
      const w1 = l.neutral + 0.15;
      b.cyl(wrap(), poleR(p, w0) + 0.003, poleR(p, w1) + 0.003, w0 - w1, 28, [0, (w0 + w1) / 2, 0]);
      // the outer phases end on the arm, the centre one on the pole
      const ends = [-(p.arm / 2 - 0.1), 0, p.arm / 2 - 0.1];
      xs.forEach((x, i) => {
        // dead-end insulator and the line it holds
        const ex = ends[i]!;
        const ey = i === 1 ? l.centre : l.arm;
        const z0 = i === 1 ? -rTop : zf - 0.06;
        b.torus(oldZinc(), 0.022, 0.006, [ex, ey, z0 - 0.015], [0, Math.PI / 2, 0]);
        b.push([ex, ey - 0.012, z0 - 0.035], [-Math.PI / 2 - 0.06, 0, 0]);
        sheds(b, polymer(), p.sheds, 0.013, 0.043, p.strain);
        b.box(aluminium(), 0.035, 0.16, 0.05, [0, p.strain + 0.07, 0]);
        b.pop();
        const ze = z0 - 0.035 - p.strain - 0.13;
        const ye = ey - 0.012 - p.strain * 0.06;
        span(b, [ex, ye, ze], 0.0075);
        // jumper under the arm to the cutout; the one of the centre phase swings round the left of the pole
        const c = cutout(b, p, x, l.cut - 0.02, zf + 0.26);
        const side = i === 1 ? -0.3 : ex + (x - ex) * 0.4;
        tube(
          b,
          cableJacket(),
          [
            [ex, ye - 0.02, ze + 0.03],
            [ex + (side - ex) * 0.55, l.arm - 0.2, ze * 0.72],
            [side, l.arm - 0.42, zf - 0.1],
            [x + (side - x) * 0.3, l.cut + p.insul + 0.14, zf + 0.12],
            c.top,
          ],
          0.0062,
          34,
        );

        // arrester and cable terminator share the arm below
        const xa = x + 0.1;
        const xt = x - 0.12;
        const [, , zb] = terminatorAt(p, i);
        for (const q of [xa, xt]) b.box(oldZinc(), 0.045, 0.008, 0.24, [q, l.arr - 0.03, zf + 0.13]);
        b.push([xa, l.arr - 0.02, zb]);
        sheds(b, polymer(), p.sheds, 0.02, 0.047, p.insul * 0.85);
        b.cyl(oldZinc(), 0.012, 0.012, 0.03, 10, [0, p.insul * 0.85 + 0.015, 0]);
        b.cyl(darkSteel(), 0.02, 0.014, 0.06, 12, [0, -0.045, 0]);
        b.pop();
        const tl = p.insul * 1.1;
        b.push([xt, l.arr - 0.03, zb]);
        sheds(b, shrink(), Math.max(3, p.sheds - 2), 0.021, 0.042, tl);
        b.cyl(aluminium(), 0.012, 0.012, 0.07, 10, [0, tl + 0.03, 0]);
        b.pop();
        const tt: V3 = [xt, l.arr + tl + 0.02, zb];
        const ta: V3 = [xa, l.arr + p.insul * 0.85 + 0.01, zb];
        tube(b, cableJacket(), [c.bottom, [x + 0.03, l.cut - p.insul / 2 - 0.3, zf + 0.33], [xa + 0.02, ta[1] + 0.26, zb + 0.05], ta], 0.0055, 20);
        tube(b, cableJacket(), [ta, [x - 0.01, Math.max(ta[1], tt[1]) + 0.1, zb + 0.01], tt], 0.0055, 14);
        tube(b, cableJacket(), cablePath(p, i), CABLE_R, 64);
        // arrester ground tail to the pole ground
        tube(
          b,
          oldCopper(),
          [
            [xa, l.arr - 0.07, zb],
            [xa * 0.7, l.arr - 0.2, zf + 0.12],
            [-0.05, l.arr - 0.24, poleR(p, l.arr) + 0.004],
          ],
          0.0032,
          12,
        );
      });
      // system neutral on a spool
      const rn = poleR(p, l.neutral);
      b.box(oldZinc(), 0.05, 0.16, 0.05, [0, l.neutral, -rn - 0.02]);
      b.cyl(polymer(), 0.036, 0.036, 0.075, 18, [0, l.neutral, -rn - 0.07]);
      span(b, [0, l.neutral, -rn - 0.09], 0.0065);
    } else {
      // low-voltage service: four conductors on a rack, drip loops into a weatherhead
      const top = p.H - 1.0;
      const px = conduitRiser(b, p, top);
      const rr = poleR(p, p.H - 0.5);
      b.box(oldZinc(), 0.05, 0.78, 0.02, [0, p.H - 0.55, -rr - 0.01]);
      b.push([px, top, 0]);
      b.cyl(aluminium(), RISER.r + 0.01, RISER.r + 0.01, 0.06, 22, [0, 0.02, 0]);
      b.add(new THREE.SphereGeometry(RISER.r + 0.02, 20, 12), aluminium(), [0, 0.06, -0.01], undefined, [1, 0.9, 1.3]);
      b.pop();
      for (let i = 0; i < 4; i++) {
        const y = p.H - 0.24 - i * 0.2;
        b.box(oldZinc(), 0.05, 0.006, 0.1, [0, y + 0.045, -rr - 0.06]);
        b.box(oldZinc(), 0.05, 0.006, 0.1, [0, y - 0.045, -rr - 0.06]);
        b.cyl(polymer(), 0.036, 0.036, 0.076, 18, [0, y, -rr - 0.08]);
        const from: V3 = [0, y, -rr - 0.12];
        span(b, from, i === 3 ? 0.006 : 0.0085, i < 3);
        // tap clamp a hand's width out on the span, then a loop that lets rain drip off below the head
        const loop = top - 0.3 - i * 0.035;
        b.box(aluminium(), 0.03, 0.04, 0.06, [0, y - 0.034, -rr - 0.3]);
        tube(
          b,
          cableJacket(),
          [
            [0, y - 0.04, -rr - 0.3],
            [0.03, y - 0.16, -rr - 0.4],
            [0.07, loop + 0.14, -rr - 0.42],
            [0.13, loop, -rr - 0.34],
            [px + (i - 1.5) * 0.02, loop + 0.12, -0.24],
            [px + (i - 1.5) * 0.02, top + 0.02, -0.13],
            [px + (i - 1.5) * 0.016, top + 0.06, -0.05],
          ],
          0.0085,
          36,
        );
      }
    }

    // ground lead down the pole, under a wood-grain moulding where people reach it
    const gx = (y: number): V3 => [-0.05, y, Math.sqrt(poleR(p, y) ** 2 - 0.0025) + 0.004];
    const gTop = p.form === 'primary' ? l.arr - 0.24 : p.H - 1.1;
    tube(b, oldCopper(), [gx(gTop), gx(gTop * 0.7), gx(2.5), gx(0)], 0.0035, 12);
    for (let y = 2.9; y < gTop; y += 0.6) b.box(oldZinc(), 0.016, 0.003, 0.008, [-0.05, y, gx(y)[2] + 0.003]);
    const m0 = gx(0)[2];
    const m1 = gx(2.44)[2];
    b.box(pvc(), 0.026, 2.44, 0.014, [-0.05, 1.22, (m0 + m1) / 2 + 0.003], [-Math.atan2(m0 - m1, 2.44), 0, 0]);

    // tag and warning, nailed on the front at eye level
    const zAt = (y: number) => poleR(p, y) + 0.004;
    // `bolt` moves the bolts to a height where they cover no words
    const sign = (mat: THREE.MeshStandardMaterial, w: number, h: number, y: number, back?: string, bolt = 0) => {
      ls.add(b, mat, w, h, [0.03, y, zAt(y) + 0.012], { d: 0.002, back });
      hexBolts(
        b,
        oldZinc(),
        [
          [0.03 - w / 2 + 0.009, y + bolt, zAt(y) + 0.014],
          [0.03 + w / 2 - 0.009, y + bolt, zAt(y) + 0.014],
        ],
        0.004,
      );
      b.box(oldZinc(), 0.03, h * 0.8, 0.014, [0.03, y, zAt(y) + 0.004]);
    };
    const lines = [t.tag, [t.volts && voltText(t.volts), t.phases && `${t.phases}PH`].filter(Boolean).join('  '), t.feeds ? `SUPPLIES ${t.feeds}` : (t.name ?? '')].filter(Boolean);
    sign(plateMaterial(lines, 0.3, 0.17, '#e9e6d8', '#17191b', 0.5), 0.3, 0.17, 1.86, '#e9e6d8');
    sign(signMaterial('WARNING', ['Electric shock hazard', 'Do not climb or attach'], 0.25, 0.14), 0.25, 0.14, 1.66, undefined, -0.0205);
  });
}

export function poleParts(t: UtilityProps, tag: string) {
  const p = poleFor(t.volts);
  return pole(`utility|${p.v}|${tag}|${JSON.stringify(t)}`, p, { ...t, tag });
}

export function UtilityService({ unit }: UnitModelProps) {
  const t = unit.props as unknown as UtilityProps;
  return (
    <Pick id={unit.ids[0]!}>
      <group position={[footprint(poleFor(t.volts)).x, 0, 0]}>
        <Parts parts={poleParts(t, unit.tag)} />
      </group>
    </Pick>
  );
}
