/** Equipment registry and pointer selection for an embedded model. */
import { type ComponentType, type ReactNode } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { catalogOf, type Catalog, type PlacedUnit, type UnitSpec } from '@openline3d/core';
import { useSessionStore, type Session } from '@openline3d/session';
import type { V3 } from "@openline3d/core";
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

