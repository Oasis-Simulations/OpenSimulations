/**
 * Working space in front of equipment, painted on the floor with its depth and rule, and the arc
 * flash boundary of a lineup when the document carries one from the site's own study.
 */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Model } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { footprint, type Space } from '../space/space';
import { useView, type Place } from '../view';
import { TEXT_H, zonesOf, type Rect, type Zone } from './zones';

const PX = 150;

export function feet(m: number): string {
  const inches = Math.round(m / 0.0254);
  const f = Math.floor(inches / 12);
  return inches % 12 ? `${f} ft ${inches % 12} in` : `${f} ft`;
}

/** One painted rectangle; its text reads from the open side, facing the equipment. */
function paint(rect: Rect, y: number, turn: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Mesh {
  const w = rect[2] - rect[0];
  const d = rect[3] - rect[1];
  const quarter = Math.abs(Math.sin(turn)) > 0.7;
  const [tw, th] = quarter ? [d, w] : [w, d];
  const scale = Math.min(PX, 2048 / Math.max(tw, th));
  const c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(tw * scale));
  c.height = Math.max(8, Math.round(th * scale));
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  draw(g, tw, th);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(tw, th).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.7, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  m.position.set((rect[0] + rect[2]) / 2, y, (rect[1] + rect[3]) / 2);
  m.rotation.y = turn;
  m.receiveShadow = true;
  m.renderOrder = 3;
  m.name = 'marks';
  m.raycast = () => undefined;
  return m;
}

function zoneMesh(z: Zone, place: Place): THREE.Mesh {
  const y = (place.space.room(z.room)?.floorY ?? 0) + 0.006;
  return paint(z.rect, y, z.turn, (g, w, h) => {
    g.fillStyle = 'rgba(226,178,28,0.13)';
    g.fillRect(0, 0, w, h);
    g.save();
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.strokeStyle = 'rgba(205,158,14,0.5)';
    g.lineWidth = 0.022;
    for (let x = -h; x < w; x += 0.28) {
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + h, 0);
      g.stroke();
    }
    g.restore();
    g.strokeStyle = '#d9a916';
    g.lineWidth = 0.055;
    g.strokeRect(0.0275, 0.0275, w - 0.055, h - 0.055);
    if (!z.text) return;
    const { x, y: at, w: tw } = z.text;
    g.fillStyle = 'rgba(238,240,238,0.94)';
    g.fillRect(x - tw / 2, at - TEXT_H / 2, tw, TEXT_H);
    g.fillStyle = '#23282b';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    unit(g, `Working space ${z.depth.toFixed(2)} m (${feet(z.depth)})`, x, at - 0.04, tw - 0.12, 0.115, 700);
    unit(g, z.rule, x, at + 0.08, tw - 0.12, 0.068, 500);
  });
}
/** Text sized in metres: canvas fonts below 1 px do not render, so it is drawn large and scaled down. */
function unit(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, weight: number) {
  const k = 200;
  g.save();
  g.translate(x, y);
  g.scale(1 / k, 1 / k);
  fitText(g, text, 0, 0, maxW * k, size * k, weight, SANS);
  g.restore();
}

interface Boundary {
  rect: Rect;
  /** clipped to the room the unit stands in */
  clip: Rect;
  r: number;
  y: number;
  turn: number;
  text: string;
}
function boundaries(model: Model, place: Place, space: Space): Boundary[] {
  const out: Boundary[] = [];
  for (const u of place.plan.units) {
    const a = u.assembly ? model.assemblies.get(u.assembly) : undefined;
    const af = a?.arcFlash;
    if (!af?.boundaryM) continue;
    const f = footprint(u, af.boundaryM);
    const room = space.room(u.room);
    const c = room?.rect ?? [f.x0, f.z0, f.x1, f.z1];
    out.push({
      rect: [f.x0, f.z0, f.x1, f.z1],
      clip: [Math.max(f.x0, c[0]), Math.max(f.z0, c[1]), Math.min(f.x1, c[2]), Math.min(f.z1, c[3])],
      r: af.boundaryM,
      y: (room?.floorY ?? 0) + 0.008,
      turn: u.rotY,
      text: `Arc flash boundary ${af.boundaryM.toFixed(2)} m (${feet(af.boundaryM)}). Study: ${af.study}`,
    });
  }
  return out;
}
function boundaryMesh(b: Boundary): THREE.Mesh {
  return paint(b.clip, b.y, 0, (g, w, h) => {
    g.translate(b.rect[0] - b.clip[0], b.rect[1] - b.clip[1]);
    const [W, H] = [b.rect[2] - b.rect[0], b.rect[3] - b.rect[1]];
    const r = Math.min(b.r, W / 2, H / 2);
    g.strokeStyle = '#b8301f';
    g.lineWidth = 0.06;
    g.setLineDash([0.4, 0.14]);
    g.beginPath();
    g.roundRect(0.03, 0.03, W - 0.06, H - 0.06, r);
    g.stroke();
    g.setLineDash([]);
    // the text stands on the line in front of the unit, for someone who walks up to it
    const front: [number, number] = [Math.sin(b.turn), Math.cos(b.turn)];
    const vis = { x: b.clip[0] - b.rect[0] + w / 2, z: b.clip[1] - b.rect[1] + h / 2 };
    const x = Math.abs(front[0]) > 0.7 ? (front[0] > 0 ? b.clip[2] - b.rect[0] - 0.24 : b.clip[0] - b.rect[0] + 0.24) : vis.x;
    const z = Math.abs(front[0]) > 0.7 ? vis.z : front[1] > 0 ? b.clip[3] - b.rect[1] - 0.24 : b.clip[1] - b.rect[1] + 0.24;
    g.translate(x, z);
    g.rotate(-b.turn);
    const tw = Math.min(3.6, b.text.length * 0.057 + 0.16, (Math.abs(front[0]) > 0.7 ? h : w) - 0.4);
    g.fillStyle = 'rgba(244,244,242,0.95)';
    g.fillRect(-tw / 2, -0.1, tw, 0.2);
    g.fillStyle = '#8c2114';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    unit(g, b.text, 0, 0, tw - 0.12, 0.11, 700);
  });
}

export function FloorMarks({ place, clearances }: { place: Place; clearances: boolean }) {
  const view = useView();
  const model = useSession((s) => s.model);
  const zones = useMemo(() => (clearances ? zonesOf(place.plan.clear, place.plan.units).map((z) => zoneMesh(z, place)) : []), [clearances, place]);
  const arcs = useMemo(() => boundaries(model, place, place.space).map(boundaryMesh), [model, place]);
  useEffect(() => {
    view.wake();
    return () => zones.forEach(free);
  }, [zones, view]);
  useEffect(() => () => arcs.forEach(free), [arcs]);
  return (
    <group name="floor-marks">
      {[...zones, ...arcs].map((m) => (
        <primitive key={m.uuid} object={m} dispose={null} />
      ))}
    </group>
  );
}
function free(m: THREE.Mesh) {
  m.geometry.dispose();
  const mat = m.material as THREE.MeshStandardMaterial;
  mat.map?.dispose();
  mat.dispose();
}
