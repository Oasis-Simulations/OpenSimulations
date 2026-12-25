/**
 * What stands in the cabinets, drawn on one texture: three different fronts and one rear, each
 * 48U tall, with a second texture for the LEDs. Behind a perforated door this reads as equipment
 * and costs one draw call for the whole row.
 */
import * as THREE from 'three';
import { hashRng, once } from '@openline3d/scene-kit';

const SIZE = 2048;
export const COLUMNS = 4;
const COL = SIZE / COLUMNS;
/** the column with the rear of the equipment */
export const REAR = 3;
const ROWS = 48;
const UPX = SIZE / ROWS;
/** pixels per metre in both directions */
const PPM = UPX / 0.04445;
/** width of one column, metres */
export const FASCIA_W = COL / PPM;
/** LEDs sit in the middle of cells of this size, so that the shader can give each its own rhythm. */
const CELL = 8;
/** strip at both sides of the rear column that holds the outlets of a rack PDU */
const STRIP = 44;

function draw(): { base: HTMLCanvasElement; leds: HTMLCanvasElement } {
  const make = () => Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const base = make();
  const leds = make();
  const g = base.getContext('2d')!;
  const e = leds.getContext('2d')!;
  g.fillStyle = '#08090a';
  g.fillRect(0, 0, SIZE, SIZE);
  e.fillStyle = '#000';
  e.fillRect(0, 0, SIZE, SIZE);
  const R = (c: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  const led = (x: number, y: number, c: string, r = 2) => {
    const cx = Math.floor(x / CELL) * CELL + CELL / 2;
    const cy = Math.floor(y / CELL) * CELL + CELL / 2;
    R('#1d2220', cx - 2, cy - 2, 4, 4);
    e.fillStyle = c;
    e.beginPath();
    e.arc(cx, cy, r, 0, Math.PI * 2);
    e.fill();
  };
  const GREEN = '#1fff7a';
  const BLUE = '#3a8cff';
  const face = (x: number, y: number, w: number, h: number, c: string) => {
    R(c, x, y + 1, w, h - 2);
    R('rgba(255,255,255,0.13)', x, y + 1, w, 1.5);
    R('rgba(0,0,0,0.6)', x, y + h - 2.5, w, 2.5);
  };
  const vents = (x: number, y: number, w: number, h: number, step = 5) => {
    for (let yy = y; yy < y + h - 2; yy += step)
      for (let xx = x + ((Math.round((yy - y) / step) % 2) * step) / 2; xx < x + w - 2; xx += step) R('#040505', xx, yy, step * 0.62, step * 0.62);
  };
  const EIA = 463;
  const left = (col: number) => col * COL + (COL - EIA) / 2;

  const rails = (col: number) => {
    const x = left(col);
    for (const rx of [x - 2, x + EIA - 16]) {
      R('#33373a', rx, 0, 18, SIZE);
      for (let i = 0; i < ROWS * 3; i++) R('#050606', rx + 6, i * (UPX / 3) + 5, 6, 6);
    }
  };
  const ears = (x: number, y: number, h: number, c: string) => {
    for (const ex of [x, x + EIA - 15]) {
      face(ex, y, 15, h, c);
      R('#8d9296', ex + 5, y + h * 0.5 - 3, 5, 6);
    }
  };

  const server1 = (x: number, y: number, r: () => number) => {
    const c = r() < 0.6 ? '#24282b' : '#33383c';
    ears(x, y, UPX, c);
    face(x + 15, y, EIA - 30, UPX, c);
    const drives = 8 + Math.floor(r() * 3);
    for (let i = 0; i < drives; i++) {
      const dx = x + 26 + i * 30;
      R('#0c0e0f', dx, y + 8, 28, UPX - 15);
      R('#4a5054', dx + 2, y + 10, 23, UPX - 20);
      vents(dx + 4, y + 12, 17, UPX - 25, 4);
      if (r() < 0.85) led(dx + 23, y + UPX - 12, r() < 0.75 ? GREEN : BLUE, 1.8);
    }
    vents(x + 30 + drives * 30, y + 9, EIA - 105 - drives * 30, UPX - 17);
    R('#6d7377', x + EIA - 62, y + 12, 14, 7);
    led(x + EIA - 32, y + 14, GREEN);
    led(x + EIA - 32, y + 28, BLUE, 1.7);
  };
  const server2 = (x: number, y: number, r: () => number) => {
    const h = UPX * 2;
    const c = r() < 0.5 ? '#1e2124' : '#2c3134';
    ears(x, y, h, c);
    face(x + 15, y, EIA - 30, h, c);
    if (r() < 0.55) {
      for (let i = 0; i < 24; i++) {
        const dx = x + 26 + i * 16.4;
        R('#090a0b', dx, y + 8, 15.4, h - 16);
        R('#3f4548', dx + 1.5, y + 10, 12, h - 20);
        vents(dx + 3, y + 16, 9, h - 44, 4);
        R('#8b9297', dx + 3, y + h - 25, 8, 3);
        if (r() < 0.9) led(dx + 7, y + h - 14, r() < 0.8 ? GREEN : BLUE, 1.8);
      }
    } else {
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 4; i++) {
          const dx = x + 26 + i * 98;
          const dy = y + 7 + row * 24;
          R('#090a0b', dx, dy, 96, 23);
          R('#454b4f', dx + 2, dy + 2, 90, 19);
          vents(dx + 6, dy + 5, 62, 14, 4);
          led(dx + 84, dy + 8, r() < 0.8 ? GREEN : BLUE, 1.8);
        }
    }
    led(x + EIA - 24, y + 14, GREEN);
  };
  const server4 = (x: number, y: number, r: () => number) => {
    const h = UPX * 4;
    ears(x, y, h, '#2b2f32');
    face(x + 15, y, EIA - 30, h, '#1b1e20');
    for (let i = 0; i < 4; i++) {
      const cx = x + 72 + i * 106;
      R('#0a0b0c', cx - 48, y + 12, 96, h - 58);
      vents(cx - 45, y + 15, 90, h - 64, 6);
      // the frame of each fan module shows as a thin edge and a release tab
      R('rgba(150,158,163,0.22)', cx - 48, y + 12, 96, 1.5);
      R('#5b6266', cx - 9, y + h - 53, 18, 5);
    }
    for (let i = 0; i < 8; i++) {
      R('#3d4347', x + 26 + i * 46, y + h - 40, 43, 29);
      led(x + 60 + i * 46, y + h - 20, r() < 0.8 ? GREEN : BLUE, 1.8);
    }
  };
  const blank = (x: number, y: number) => {
    face(x, y, EIA, UPX, '#17191b');
    for (const bx of [x + 8, x + EIA - 14]) R('#44494d', bx, y + UPX / 2 - 3, 6, 6);
  };
  const brush = (x: number, y: number) => {
    face(x, y, EIA, UPX, '#202326');
    R('#030404', x + 30, y + 11, EIA - 60, UPX - 22);
    for (let i = 0; i < 130; i++) R(i % 2 ? '#1a1c1e' : '#0b0c0d', x + 31 + i * 3.08, y + 12, 1.6, UPX - 24);
  };
  const network = (x: number, y: number, r: () => number, cord: string) => {
    ears(x, y, UPX, '#3a4044');
    face(x + 15, y, EIA - 30, UPX, '#2b3034');
    const ports: [number, number][] = [];
    for (let block = 0; block < 4; block++)
      for (let i = 0; i < 6; i++)
        for (const row of [0, 1]) {
          const px = x + 34 + block * 88 + i * 13.4;
          const py = y + 8 + row * 14;
          R('#060707', px, py, 11, 11);
          if (r() < 0.86) {
            ports.push([px + 5.5, py + 5]);
            R(cord, px + 1.5, py + 2, 8, 8);
          }
        }
    for (let i = 0; i < 3; i++) R('#0b0c0d', x + EIA - 62 + i * 14, y + 8, 12, 25);
    for (let i = 0; i < 12; i++) led(x + 36 + i * 29, y + UPX - 5, r() < 0.8 ? GREEN : BLUE, 1.8);
    // patch cords drop to the brush panel below
    g.lineWidth = 3;
    for (const [px, py] of ports) {
      const tx = x + 40 + (px - x - 34) * 0.98 + (r() - 0.5) * 10;
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.beginPath();
      g.moveTo(px + 1.5, py + 1);
      g.quadraticCurveTo(px + (r() - 0.5) * 16, py + 24, tx + 1.5, y + UPX * 1.55);
      g.stroke();
      g.strokeStyle = cord;
      g.beginPath();
      g.moveTo(px, py);
      g.quadraticCurveTo(px + (r() - 0.5) * 16, py + 24, tx, y + UPX * 1.52);
      g.stroke();
    }
  };

  // Three fronts. The top 6U exist only in 48U cabinets, so a 42U cabinet starts at row 6.
  const fronts: string[][] = [
    ['B', 'B', '2', 'B', 'B', 'N', 'W', '1', '1', '1', '1', '1', '1', '2', '2', '2', 'B', '1', '1', '1', '1', '2', '2', '1', '1', '1', 'B', '2', '2', '2', '1', '1', '1', 'B', 'B'],
    ['1', '1', '1', '1', 'B', 'B', 'N', 'W', 'N', 'W', 'B', '2', '2', '2', '2', '2', '2', 'B', '4', '4', 'B', '4', '4', '1', '1', 'B', 'B'],
    ['2', '2', 'B', 'B', 'N', 'W', 'B', '4', '4', '4', '1', '1', '1', '1', '1', '1', 'B', '2', '2', '2', '1', '1', 'B', '2', 'B', 'B'],
  ];
  const tall: Record<string, number> = { '2': 2, '4': 4 };
  fronts.forEach((list, col) => {
    const r = hashRng(4711 + col * 97);
    rails(col);
    const x = left(col);
    let row = 0;
    const late: (() => void)[] = [];
    for (const k of list) {
      const y = row * UPX;
      if (k === '1') server1(x, y, r);
      else if (k === '2') server2(x, y, r);
      else if (k === '4') server4(x, y, r);
      else if (k === 'W') brush(x, y);
      else if (k === 'N') late.push(() => network(x, y, r, col === 1 ? '#c7ccd0' : '#3f78c9'));
      else blank(x, y);
      row += tall[k] ?? 1;
    }
    for (; row < ROWS; row++) blank(x, row * UPX);
    late.forEach((f) => f());
  });

  // Rear of the equipment, with cords to both sides
  {
    const col = REAR;
    const r = hashRng(90210);
    const x = left(col);
    R('#0a0b0c', col * COL, 0, COL, SIZE);
    rails(col);
    for (let row = 0; row < ROWS; ) {
      const y = row * UPX;
      const k = row < 9 ? 1 : r() < 0.55 ? 1 : 2;
      const h = UPX * k;
      if (row === 7 || row === 8 || r() < 0.08) {
        face(x + 18, y, EIA - 36, h, '#141618');
        row += k;
        continue;
      }
      face(x + 18, y, EIA - 36, h, '#565c60');
      // two supplies, one toward each PDU
      for (const s of [0, 1]) {
        const px = s ? x + EIA - 88 : x + 26;
        R('#2b2f32', px, y + 5, 62, h - 10);
        vents(px + 26, y + 8, 32, h - 16, 5);
        R('#08090a', px + 5, y + h / 2 - 8, 18, 16);
      }
      for (let i = 0; i < 4; i++) {
        R('#0b0c0d', x + 100 + i * 17, y + h - 20, 13, 11);
        R('#7f878c', x + 100 + i * 17, y + h - 21, 13, 2);
        if (i < 2) led(x + 106 + i * 17, y + h - 26, GREEN, 1.7);
      }
      R('#2b2f32', x + 178, y + 6, EIA - 280, h - 12);
      vents(x + 180, y + 8, EIA - 284, h - 16, 6);
      g.lineCap = 'round';
      for (const s of [0, 1]) {
        const px = s ? x + EIA - 74 : x + 40;
        const tx = s ? x + EIA - 6 : x + 6;
        const ty = y + h / 2 + 18 + r() * 26;
        for (const [c, lw, o] of [
          ['rgba(0,0,0,0.6)', 9, 2],
          ['#1c1f22', 7, 0],
          ['rgba(255,255,255,0.10)', 1.5, -2],
        ] as const) {
          g.strokeStyle = c;
          g.lineWidth = lw;
          g.beginPath();
          g.moveTo(px, y + h / 2 + o);
          g.quadraticCurveTo((px + tx) / 2, ty + 10 + o, tx, ty - 12 + o);
          g.stroke();
        }
      }
      if (r() < 0.75) {
        g.strokeStyle = r() < 0.5 ? '#3f78c9' : '#b9bec2';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(x + 106, y + h - 14);
        g.quadraticCurveTo(x + 120, y + h + 16, x + 60, y + h + 22);
        g.stroke();
      }
      row += k;
    }
    // outlets of the rack PDUs: four groups of C13 with C19 between, plugs in most of them
    for (const s of [0, 1]) {
      const sx = s ? (col + 1) * COL - STRIP : col * COL;
      R('#1a1c1e', sx, 0, STRIP, SIZE);
      const n = 24;
      for (let i = 0; i < n; i++) {
        const big = i % 4 === 3;
        const y = 190 + i * 75;
        R('#454b4f', sx + 5, y - 2, STRIP - 10, big ? 40 : 32);
        R('#050606', sx + 8, y + 1, STRIP - 16, big ? 34 : 26);
        if ((i * 7 + s * 3) % 5 < 4) {
          R('#24282a', sx + 10, y + 2, STRIP - 20, big ? 31 : 23);
          R('#3d4246', sx + 13, y + 5, STRIP - 26, 5);
        }
      }
      // inlet end with the breakers
      R('#26292c', sx + 3, 14, STRIP - 6, 150);
      for (let i = 0; i < 3; i++) {
        R('#8a8b87', sx + 9, 70 + i * 30, STRIP - 18, 24);
        R('#1b1d1f', sx + 15, 76 + i * 30, STRIP - 30, 11);
      }
    }
  }
  return { base, leds };
}

let textures: { base: THREE.CanvasTexture; leds: THREE.CanvasTexture } | null = null;
export const ledClock = { value: 0 };

/**
 * Equipment faces. `lit` is the same picture with its LEDs burning and flickering with traffic.
 * With `unknown` the LEDs are plain gray and still: neither at work nor dark.
 */
export function fasciaMaterial(lit: boolean | 'unknown'): THREE.MeshStandardMaterial {
  return once(`rack-fascia-${lit}`, () => {
    if (!textures) {
      const c = draw();
      const t = (canvas: HTMLCanvasElement) => {
        const x = new THREE.CanvasTexture(canvas);
        x.colorSpace = THREE.SRGBColorSpace;
        x.anisotropy = 8;
        return x;
      };
      textures = { base: t(c.base), leds: t(c.leds) };
    }
    const m = new THREE.MeshStandardMaterial({ map: textures.base, roughness: 0.6, metalness: 0.15, envMapIntensity: 1 });
    // little light reaches the inside of a closed cabinet, and the eye adapts to that; the picture does not
    m.color.setScalar(2.6);
    if (!lit) return m;
    m.emissive.set('#ffffff');
    m.emissiveMap = textures.leds;
    if (lit === 'unknown') {
      m.emissiveIntensity = 0.7;
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
  totalEmissiveRadiance = vec3( max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) ) );`,
        );
      };
      m.customProgramCacheKey = () => 'ol-rack-leds-gray';
      return m;
    }
    m.emissiveIntensity = 4.5;
    m.onBeforeCompile = (s) => {
      s.uniforms.olClock = ledClock;
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float olClock;\nvoid main() {').replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  {
    vec2 olP = vEmissiveMapUv * ${(SIZE / CELL).toFixed(1)};
    vec2 olC = floor( olP );
    float olH = fract( sin( dot( olC, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    float olS = floor( olClock * ( 2.0 + 5.0 * olH ) + olH * 61.0 );
    float olB = step( 0.38, fract( sin( olS * 91.7 + olH * 311.0 ) * 4375.85 ) );
    float olBlink = olH > 0.55 ? mix( 0.25, 1.0, olB ) : 1.0;
    // once a cell is near one pixel a blink would be noise, so it settles at its mean
    float olFar = smoothstep( 0.25, 0.9, max( fwidth( olP.x ), fwidth( olP.y ) ) );
    totalEmissiveRadiance *= mix( olBlink, 2.2, olFar );
  }`,
      );
    };
    m.customProgramCacheKey = () => 'ol-rack-leds';
    return m;
  });
}

/** UV rectangle of `col`, from the floor of the cabinet up `units` height units. */
export function fasciaPlane(col: number, units: number): THREE.PlaneGeometry {
  // the outlets at both sides of the rear are pictures for `outletPlane`: a feed that is not there has none
  const cut = col === REAR ? STRIP / COL : 0;
  const g = new THREE.PlaneGeometry(FASCIA_W * (1 - 2 * cut), units * 0.04445);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + cut + uv.getX(i) * (1 - 2 * cut)) / COLUMNS, (uv.getY(i) * units) / ROWS);
  return g;
}
/** Outlet face of a rack PDU; side 0 is the left strip of the rear picture. */
export function outletPlane(side: 0 | 1, w: number, h: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  const s = STRIP / SIZE;
  const x0 = side ? 1 - s : REAR / COLUMNS;
  for (let i = 0; i < uv.count; i++) uv.setX(i, x0 + uv.getX(i) * s);
  return g;
}
