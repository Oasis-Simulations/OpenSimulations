/**
 * State of one 3D pane that changes every frame: where the camera looks, what is cut away, which
 * rooms are in sight. It is read inside the frame loop and never starts a React render.
 */
import { createContext, useContext } from 'react';
import * as THREE from 'three';
import type { RoomPlan } from '@openline3d/core';
import type { Building } from '@openline3d/bim';
import type { Focus } from './camera/frame';
import type { Pose } from './camera/poses';
import type { Fixture } from './space/fixtures';
import type { Space } from './space/space';
import type { Target } from './space/targets';
import type { WaterPipe } from './space/water';

/** What a problem of the 3D view was about. None of them touches the plant or the drawing. */
export interface RoomErrorPlace {
  /** `room`: the whole view. `unit`: one model, shown as a plain cabinet. `surface`: a texture file. `graphics`: the graphics card, which starts again by itself. */
  part: 'room' | 'unit' | 'surface' | 'graphics';
  /** key of the unit */
  unit?: string;
  file?: string;
}

export interface CameraCommands {
  flyTo(id: string): void;
  overview(): void;
  home(): void;
  stop(): void;
  /** put the camera somewhere at once, without a flight */
  put(pose: Pose, fov?: number): void;
  /** a walker looks around, in radians */
  look(yaw: number, pitch: number): void;
}

export interface Place {
  plan: RoomPlan;
  space: Space;
  targets: Target[];
  fixtures: Fixture[];
  /** pipes from the machines to the walls */
  water: WaterPipe[];
  building: Building | null;
}

export interface Rig {
  /** point the camera turns around, or a point ahead of a walker */
  target: THREE.Vector3;
  /** camera to target */
  dist: number;
  /** a flight is under way */
  moving: boolean;
  /** seconds, for everything that moves */
  time: number;
  /** the camera is over the rooms, so walls and ceilings open up */
  high: boolean;
  /** 1 with ceilings, 0 without */
  lid: number;
  /** room the camera is in */
  room: string | null;
  walking: boolean;
  /** the camera is out of doors, or over the building */
  outside: boolean;
  /** what the camera was sent to look at; walls before it are cut away */
  focus: Focus | null;
  /** units that would stand in the way from there */
  aside: readonly string[];
}
const NONE: ReadonlySet<string> = new Set();

export class View {
  readonly rig: Rig = { target: new THREE.Vector3(), dist: 30, moving: false, time: 0, high: true, lid: 0, room: null, walking: false, outside: true, focus: null, aside: [] };
  /** height each wall stands at now; the wall shader reads this array */
  cut: number[] = [];
  /** 0 shut, 1 open, one per door */
  doors: number[] = [];
  /** rooms worth drawing; null means all */
  sight: Set<string> | null = null;
  /** units drawn as outlines now, because they stand between the camera and what it was sent to */
  away: ReadonlySet<string> = NONE;
  /** units on a piece of roof that is cut away now */
  aloft: ReadonlySet<string> = NONE;
  private both = { away: NONE, aloft: NONE, all: NONE };
  /** Every unit that is not drawn now. Marks, tags, cables and pipes of these units go with them. */
  get gone(): ReadonlySet<string> {
    const { away, aloft, both } = this;
    if (both.away !== away || both.aloft !== aloft) this.both = { away, aloft, all: !aloft.size ? away : !away.size ? aloft : new Set([...away, ...aloft]) };
    return this.both.all;
  }
  /** Called by the camera in each frame. */
  stepAside(on: boolean): void {
    const { aside } = this.rig;
    if (!on || !aside.length) this.away = NONE;
    else if (this.away.size !== aside.length || aside.some((k) => !this.away.has(k))) this.away = new Set(aside);
  }
  /** layer over the canvas for tags */
  layer: HTMLDivElement | null = null;
  /** pictures for export: no marks, no tags */
  bare = false;
  /** last pose, kept when the graphics card is lost and the canvas starts again */
  pose: Pose | null = null;
  /** frames are drawn until this time (performance.now) */
  private until = 0;
  /** what the picture is framed on; it is framed again when the pane or the room changes, until someone moves the camera */
  framed: 'overview' | { id: string } | null = null;
  /** the first picture is there; before that the room draws also when nobody looks */
  settled = false;
  /** reasons why nothing has to be drawn: hidden, off the screen, paused by the page */
  private readonly rests = new Set<string>();
  fail: (error: unknown, where: RoomErrorPlace) => void = () => undefined;
  /** pictures are being taken: the loop must not move the camera */
  frozen = false;
  invalidate: () => void = () => undefined;
  camera: CameraCommands | null = null;
  /** asked for before the scene was there */
  private waiting: ((c: CameraCommands) => void) | null = null;
  /** what the touch stick asks for */
  readonly stick = { forward: 0, right: 0 };
  /** the light map must be drawn again */
  shadows = true;
  stats = { calls: 0, triangles: 0, frameMs: 0, frames: 0 };

  /** Run a camera command now, or as soon as there is a camera. */
  steer(run: (c: CameraCommands) => void): void {
    if (this.camera) run(this.camera);
    else this.waiting = run;
  }
  attach(c: CameraCommands | null): boolean {
    this.camera = c;
    const w = this.waiting;
    if (!c || !w) return false;
    this.waiting = null;
    w(c);
    return true;
  }

  /** Something changed: draw for `ms` more, so that eased parts can settle. */
  wake(ms = 1200): void {
    this.until = Math.max(this.until, performance.now() + ms);
    this.invalidate();
  }
  /** Stop and start drawing. The last picture stays. */
  rest(why: string, on: boolean): void {
    const was = this.resting;
    if (on) this.rests.add(why);
    else this.rests.delete(why);
    if (was && !this.resting) this.wake(300);
  }
  get resting(): boolean {
    return this.settled && this.rests.size > 0;
  }
  get awake(): boolean {
    return performance.now() < this.until;
  }
}

export const ViewContext = createContext<View | null>(null);
export function useView(): View {
  const v = useContext(ViewContext);
  if (!v) throw new Error('This part belongs inside RoomView');
  return v;
}
export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
