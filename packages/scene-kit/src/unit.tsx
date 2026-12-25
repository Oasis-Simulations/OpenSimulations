/**
 * The 3D half of an equipment unit, and the parts every model shares: pointer handling, merged
 * meshes, live screens. A model reads live state through `useNode` and never writes the plant.
 */
import { useEffect, useMemo, type ComponentType, type ReactNode } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { catalogOf, type Catalog, type PlacedUnit, type UnitSpec } from '@openline3d/core';
import { useSessionStore, type Session } from '@openline3d/session';
import { hold, type Part, type V3 } from './batch';
import { hitMaterial } from './materials';

export interface UnitModelProps {
  /** Placed by the viewer: draw in the unit's own frame and ignore `pos` and `rotY`. */
  unit: PlacedUnit;
}
export interface EquipmentUnit {
  spec: UnitSpec;
  Model: ComponentType<UnitModelProps>;
}
export interface EquipmentPack {
  id: string;
  name: string;
  units: readonly EquipmentUnit[];
}
export interface Registry {
  catalog: Catalog;
  unit(kind: string): EquipmentUnit | undefined;
}
/** Open units plus any packs. A pack unit with `replaces` stands in where its `matches` agrees. */
export function createRegistry(...packs: readonly EquipmentPack[]): Registry {
  const units = packs.flatMap((p) => p.units);
  const map = new Map(units.map((u) => [u.spec.kind, u]));
  return { catalog: catalogOf(units.map((u) => u.spec)), unit: (k) => map.get(k) };
}

// ------------------------------------------------------------------ pointer
//
// Two pickers, one for each host. The room of the studio and of the viewer has its own: it tests the
// boxes that a spec returns in `parts`, so there the handlers below never fire. They serve a host that
// draws a unit alone on a plain canvas, such as the gallery. A model carries both: true boxes in its
// spec, and `Pick` round what it draws.

export interface PickHandlers {
  onClick(e: ThreeEvent<MouseEvent>): void;
  onPointerOver(e: ThreeEvent<PointerEvent>): void;
  onPointerOut(e: ThreeEvent<PointerEvent>): void;
}
const caches = new WeakMap<Session, Map<string, PickHandlers>>();
/** A drag that ends on a cabinet is a camera move, not a click. */
const DRAG_PX = 5;

/** Handlers that select and highlight `id` on a plain canvas; the room does not use them. Stable per id, so memoised children stay memoised. */
export function pickHandlers(session: Session, id: string): PickHandlers {
  let cache = caches.get(session);
  if (!cache) caches.set(session, (cache = new Map()));
  let h = cache.get(id);
  if (!h) {
    h = {
      onClick: (e) => {
        if (e.delta > DRAG_PX) return;
        e.stopPropagation();
        session.getState().select(id);
      },
      onPointerOver: (e) => {
        e.stopPropagation();
        session.getState().hover(id);
        document.body.style.cursor = 'pointer';
      },
      onPointerOut: () => {
        if (session.getState().hovered === id) session.getState().hover(null);
        document.body.style.cursor = '';
      },
    };
    cache.set(id, h);
  }
  return h;
}
export function usePick(id: string): PickHandlers {
  return pickHandlers(useSessionStore(), id);
}
/** Everything inside selects `id`, on a plain canvas. In the room the boxes of the spec do that. */
export function Pick({ id, children, ...rest }: { id: string; children: ReactNode; position?: V3; rotation?: V3 }) {
  return (
    <group {...rest} {...usePick(id)}>
      {children}
    </group>
  );
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
/** An invisible box that is easier to hit than the small part inside it. */
export function HitBox({ id, size, position }: { id: string; size: V3; position: V3 }) {
  return <mesh geometry={unitBox} material={hitMaterial()} scale={size} position={position} {...usePick(id)} />;
}

// ------------------------------------------------------------------ meshes

/** Merged static parts: one mesh per material. */
export function Parts({ parts, shadows = true }: { parts: readonly Part[]; shadows?: boolean }) {
  useEffect(() => hold(parts), [parts]);
  return (
    <>
      {parts.map((p, i) => (
        <mesh key={i} geometry={p.geometry} material={p.material} castShadow={shadows && p.shadow} receiveShadow />
      ))}
    </>
  );
}

const unitPlane = new THREE.PlaneGeometry(1, 1);
/**
 * A lit display drawn on a canvas. It is drawn again only when `k` changes, so put every value
 * the drawing uses into `k`. Faces +z.
 */
export function Screen({
  w,
  h,
  position,
  rotation,
  k,
  draw,
  pxPerM = 1600,
  glow = 0.9,
}: {
  w: number;
  h: number;
  position: V3;
  rotation?: V3;
  k: string;
  draw: (g: CanvasRenderingContext2D, W: number, H: number) => void;
  pxPerM?: number;
  glow?: number;
}) {
  const { canvas, texture, material } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(16, Math.round(w * pxPerM));
    canvas.height = Math.max(16, Math.round(h * pxPerM));
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: texture, emissiveIntensity: glow, roughness: 0.25, metalness: 0 });
    return { canvas, texture, material };
  }, [w, h, pxPerM, glow]);
  useEffect(
    () => () => {
      texture.dispose();
      material.dispose();
    },
    [texture, material],
  );
  useMemo(() => {
    const g = canvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    draw(g, canvas.width, canvas.height);
    texture.needsUpdate = true;
    // `draw` is a new function on every render; `k` says when its output changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, texture, k]);
  return <mesh geometry={unitPlane} material={material} position={position} rotation={rotation} scale={[w, h, 1]} />;
}
