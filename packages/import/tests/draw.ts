import { deflateSync } from 'node:zlib';
import type { OneLine } from '@openline3d/core';

/** A tiny drawing program for the tests: the same picture as a PDF and as a DXF, made of bare lines. */
export type Op =
  | { k: 'line'; pts: [number, number][]; w?: number; dash?: boolean }
  | { k: 'circle'; x: number; y: number; r: number; fill?: boolean }
  | { k: 'text'; x: number; y: number; s: string; h?: number };

export const line = (...pts: [number, number][]): Op => ({ k: 'line', pts });
export const circle = (x: number, y: number, r: number, fill = false): Op => ({ k: 'circle', x, y, r, fill });
/** x and y are the foot of the first letter; y runs down like everywhere here */
export const text = (x: number, y: number, s: string, h = 8): Op => ({ k: 'text', x, y, s, h });
export const rect = (x: number, y: number, w: number, h: number, dash = false): Op => ({
  k: 'line',
  dash,
  pts: [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ],
});
/** a square breaker with its words on the right */
export const cb = (x: number, y: number, ...words: string[]): Op[] => [rect(x - 6, y - 6, 12, 12), ...words.map((s, i) => text(x + 12, y - 2 + 11 * i, s))];
export const heavy = (x0: number, x1: number, y: number): Op => ({ k: 'line', w: 4, pts: [[x0, y], [x1, y]] }); // prettier-ignore
export const panel = (x: number, y: number, name: string): Op[] => [rect(x - 25, y, 50, 26), text(x - 12, y + 16, name)];
/** part of a circle, in degrees, made of twelve short lines */
export const arc = (x: number, y: number, r: number, from: number, to: number): Op =>
  line(
    ...Array.from({ length: 13 }, (_, k): [number, number] => {
      const a = ((from + ((to - from) * k) / 12) * Math.PI) / 180;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    }),
  );

const W = 1000;
const H = 700;

/** A page whose operators are packed, as every real file has them. */
export const packed = (ops: string) => ({ zip: deflateSync(ops).toString('latin1') });

/** Wrap page operators into the smallest valid file. */
export function rawPdf(pages: (string | { zip: string })[], extra = ''): ArrayBuffer {
  const objects: string[] = [];
  const kids = pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (const p of pages) {
    const body = typeof p === 'string' ? p : p.zip;
    const n = objects.length + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F 3 0 R >> >> /Contents ${n + 1} 0 R ${extra} >>`,
      `<< /Length ${body.length}${typeof p === 'string' ? '' : ' /Filter /FlateDecode'} >>\nstream\n${body}\nendstream`,
    );
  }
  let out = '%PDF-1.4\n';
  const at: number[] = [];
  objects.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const start = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1')).buffer;
}

export function pdfOps(ops: readonly Op[]): string {
  const y = (v: number) => H - v;
  return ops
    .map((o) => {
      if (o.k === 'line') return `${o.w ?? 0.8} w ${o.dash ? '[5 3] 0 d' : '[] 0 d'} ${o.pts.map((p, i) => `${p[0]} ${y(p[1])} ${i ? 'l' : 'm'}`).join(' ')} S`;
      if (o.k === 'text') return `BT /F ${(o.h ?? 8) / 0.72} Tf ${o.x} ${y(o.y)} Td (${o.s.replace(/[()\\]/g, '\\$&')}) Tj ET`;
      const c = 0.5523 * o.r;
      const [x, v, r] = [o.x, y(o.y), o.r];
      return `0.8 w [] 0 d ${x + r} ${v} m ${x + r} ${v + c} ${x + c} ${v + r} ${x} ${v + r} c ${x - c} ${v + r} ${x - r} ${v + c} ${x - r} ${v} c ${x - r} ${v - c} ${x - c} ${v - r} ${x} ${v - r} c ${x + c} ${v - r} ${x + r} ${v - c} ${x + r} ${v} c ${o.fill ? 'b' : 's'}`;
    })
    .join('\n');
}
export const toPdf = (ops: readonly Op[]) => rawPdf([pdfOps(ops)]);

/** Groups of a DXF, one pair to a line pair. */
export const dxf = (...groups: [number, string | number][]) => groups.map(([c, v]) => `${c}\n${v}\n`).join('');

export function toDxf(ops: readonly Op[], blocks = '', more = ''): ArrayBuffer {
  const y = (v: number) => H - v;
  const ents = ops
    .map((o) => {
      if (o.k === 'text') return dxf([0, 'TEXT'], [8, 'TEXT'], [10, o.x], [20, y(o.y)], [40, o.h ?? 8], [1, o.s]);
      if (o.k === 'circle')
        return (
          dxf([0, 'CIRCLE'], [8, 'SYM'], [10, o.x], [20, y(o.y)], [40, o.r]) +
          (o.fill ? dxf([0, 'HATCH'], [8, 'SYM'], [2, 'SOLID'], [70, 1], [91, 1], [92, 1], [93, 1], [72, 2], [10, o.x], [20, y(o.y)], [40, o.r], [50, 0], [51, 360], [73, 1]) : '')
        );
      return o.pts
        .slice(1)
        .map((p, i) =>
          dxf(
            [0, 'LINE'],
            [8, 'WIRE'],
            [6, o.dash ? 'DASHED' : 'CONTINUOUS'],
            [370, Math.round((o.w ?? 0.8) * 35)],
            [10, o.pts[i]![0]],
            [20, y(o.pts[i]![1])],
            [11, p[0]],
            [21, y(p[1])],
          ),
        )
        .join('');
    })
    .join('');
  const s = dxf([0, 'SECTION'], [2, 'BLOCKS']) + blocks + dxf([0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES']) + ents + more + dxf([0, 'ENDSEC'], [0, 'EOF']);
  return new TextEncoder().encode(s).buffer as ArrayBuffer;
}

/**
 * A small service in the plain style of many offices: utility, transformer, square breakers, a
 * heavy bus with three feeders, a transfer switch with a generator, one line crossing another.
 */
export function service(): Op[] {
  const coil = (y: number, up: boolean): Op[] =>
    [0, 1, 2].map(
      (i): Op => ({
        k: 'line',
        pts: Array.from({ length: 13 }, (_, k): [number, number] => [388 + 8 * i + 4 - 4 * Math.cos((Math.PI * k) / 12), y + (up ? -1 : 1) * -4 * Math.sin((Math.PI * k) / 12)]),
      }),
    );
  return [
    text(420, 46, 'UTILITY'),
    text(420, 57, '13.8 kV, 3 PH'),
    line([400, 60], [400, 104]),
    ...coil(108, false),
    ...coil(118, true),
    line([400, 122], [400, 174]),
    text(424, 108, 'T-1'),
    text(424, 119, '1500 KVA'),
    text(424, 130, '13.8KV-480Y/277V'),
    ...cb(400, 180, 'CB-M', '2000A/3P'),
    line([400, 186], [400, 240]),
    heavy(200, 700, 240),
    text(210, 232, 'MSB 2000A 480V'),
    line([260, 240], [260, 294]),
    ...cb(260, 300, 'CB-1', '400A/3P'),
    line([260, 306], [260, 420]),
    line([400, 240], [400, 294]),
    ...cb(400, 300, 'CB-2', '225A/3P'),
    line([400, 306], [400, 420]),
    circle(400, 434, 14),
    text(396, 438, 'M'),
    text(420, 432, 'P-1'),
    text(420, 443, '50 HP'),
    // the generator line crosses the line of the pump without a dot
    circle(620, 380, 14),
    text(616, 384, 'G'),
    text(640, 378, 'GEN-1'),
    text(640, 389, '500 KW'),
    line([606, 380], [300, 380], [300, 420]),
    rect(240, 420, 80, 34),
    text(262, 440, 'ATS-1'),
    line([280, 454], [280, 520]),
    rect(250, 520, 60, 30),
    text(264, 538, 'EP-1'),
  ];
}

/** The service with something at the end of a wire at x = 500 behind a square breaker. */
export const ending = (symbol: Op[]): Op[] => [...service(), line([500, 240], [500, 294]), ...cb(500, 300, 'CB-9', '100A/3P'), line([500, 306], [500, 420]), ...symbol];

/** A utility, the main breaker M-1 and the bus MSB-1, down to its name. The feeders are up to the test. */
export const mainBus = (): Op[] => [
  text(208, 62, 'UTILITY'),
  line([200, 66], [200, 194]),
  ...cb(200, 200, 'M-1', '800A/3P'),
  line([200, 206], [200, 260]),
  heavy(120, 760, 260),
  text(300, 252, 'MSB-1 800A 480V'),
];

/** whether power can run from one item to the other */
export const runs = (d: OneLine, from: string, to: string): boolean => {
  const seen = new Set([from]);
  for (const id of seen) d.edges.filter((e) => e.from === id).forEach((e) => seen.add(e.to));
  return seen.has(to);
};
/** the two ends of each connection, without the ports */
export const links = (d: OneLine) => d.edges.map((e) => `${e.from}>${e.to}`).sort();
