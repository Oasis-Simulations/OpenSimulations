/**
 * The camera. In orbit it turns around a point; in walk a person moves through the rooms. Moves
 * between places are flights, and any input from the user ends a flight at once.
 */
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';
import { useSessionStore } from '@openline3d/session';
import type { CameraMode } from '../index';
import { nodesOf } from '../overlay/tones';
import { cableOf } from '../space/cable';
import { walkable } from '../space/space';
import { roomsInSight } from '../space/sight';
import { findTarget } from '../space/targets';
import { reducedMotion, useView, type Place } from '../view';
import { carried, frameOf, subjectOf, type Focus } from './frame';
import { grow, MOVES, quietFocus, useInput } from './input';
import { FOV, flightAt, flightOf, overviewPose, wayPose, yawPitch, type Flight, type Pose } from './poses';
import { EYE, freeSpot, HURRY, moveWithin, SPEED, walkMotion } from './walk';

const clamp = THREE.MathUtils.clamp;

interface Shot {
  pose: Pose;
  fov: number;
  focus: Focus | null;
  away: readonly string[];
}
interface Going {
  flight: Flight;
  t: number;
  fov: [number, number];
  then: CameraMode;
}

export function Rig({ place, mode, onMode, root }: { place: Place; mode: CameraMode; onMode?: (m: CameraMode) => void; root: HTMLElement }) {
  const view = useView();
  const session = useSessionStore();
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const live = useRef({ mode, onMode, place, aspect: 1.6 });
  live.current = { mode, onMode, place, aspect: size.width / Math.max(1, size.height) };

  const me = useMemo(
    () => ({
      yaw: 0,
      pitch: 0,
      v: { x: 0, z: 0 },
      going: null as Going | null,
      keys: new Set<string>(),
      fov: FOV.orbit as number,
      wantFov: FOV.orbit as number,
      started: false,
      /** the user changed the distance, so the lens may follow it */
      zoomed: false,
      /** the page chose the lens; it stays until something else moves the camera */
      held: false,
      last: { x: Infinity, y: 0, z: 0, yaw: 0, pitch: 0 },
      euler: new THREE.Euler(0, 0, 0, 'YXZ'),
    }),
    [],
  );

  const api = useMemo(() => {
    const now = (): Pose => {
      const e = me.euler.setFromQuaternion(camera.quaternion, 'YXZ');
      const d = clamp(view.rig.dist, 0.5, 60);
      const p = camera.position;
      return { eye: [p.x, p.y, p.z], at: [p.x - Math.sin(e.y) * Math.cos(e.x) * d, p.y + Math.sin(e.x) * d, p.z - Math.cos(e.y) * Math.cos(e.x) * d] };
    };
    const settle = (pose: Pose, then: CameraMode) => {
      camera.position.set(...pose.eye);
      camera.lookAt(...pose.at);
      const [y, p] = yawPitch(pose);
      me.yaw = y;
      me.pitch = p;
      me.v = { x: 0, z: 0 };
      view.rig.target.set(...pose.at);
      view.rig.dist = Math.max(0.3, Math.hypot(pose.at[0] - pose.eye[0], pose.at[1] - pose.eye[1], pose.at[2] - pose.eye[2]));
      const c = controls.current;
      if (then === 'orbit' && c) {
        c.target.set(...pose.at);
        c.minPolarAngle = 0;
        c.maxPolarAngle = Math.PI;
        c.minDistance = 0.05;
        // an old spin must not go on after a jump
        c.enableDamping = false;
        c.update();
        c.enableDamping = true;
      }
      view.wake();
    };
    const go = (pose: Pose, fov: number, then: CameraMode, focus: Focus | null = null, away: readonly string[] = []) => {
      const from = now();
      view.rig.focus = focus;
      view.rig.aside = away;
      const flight = flightOf(from, pose, live.current.place.space);
      if (view.frozen) return;
      me.held = false;
      me.keys.clear();
      if (reducedMotion() || !me.started) {
        me.going = null;
        me.fov = me.wantFov = fov;
        me.zoomed = false;
        settle(pose, then);
        return;
      }
      me.zoomed = false;
      me.going = { flight, t: 0, fov: [me.fov, fov], then };
      me.wantFov = fov;
      view.wake(flight.seconds * 1000 + 600);
    };
    const stop = () => {
      const g = me.going;
      if (!g) return;
      me.going = null;
      const p = now();
      const { space } = live.current.place;
      if (g.then === 'walk') {
        // stopped in the air over the walls: come down where a person can stand
        const floor = space.floorAt(p.eye[0], p.eye[2], g.flight.to.at[1]) + EYE;
        const s = freeSpot(p.eye[0], p.eye[2], walkable(space, p.eye[0], p.eye[2], floor - EYE).blockers);
        p.at = [p.at[0] + s.x - p.eye[0], p.at[1] + floor - p.eye[1], p.at[2] + s.z - p.eye[2]];
        p.eye = [s.x, floor, s.z];
      }
      settle(p, g.then);
    };
    const overview = () => {
      const { place, aspect, mode, onMode } = live.current;
      if (mode === 'walk') {
        leaving.current = true;
        onMode?.('orbit');
      }
      go(overviewPose(place.space, place.targets, FOV.overview, aspect), FOV.overview, 'orbit');
      view.framed = 'overview';
    };
    const find = (id: string) => {
      const { place } = live.current;
      // a device without a box of its own, as inside a machine, is shown by the unit it is in
      const own = findTarget(place.targets, id) ?? hostOf(place, id);
      if (own) return own;
      const { model } = session.getState();
      const e = model.edges.get(id);
      // of a cable that runs inside a lineup, or for a walker, what it feeds
      for (const q of e ? [e.to, e.from] : nodesOf(model, id)) {
        const t = findTarget(place.targets, q) ?? hostOf(place, q);
        if (t) return t;
      }
      return undefined;
    };
    const frame = (id: string, walking: boolean): Shot | null => {
      const { place, aspect } = live.current;
      const way = walking ? null : cableOf(place.plan, id);
      if (way) return { pose: wayPose(way.pts, place.space, FOV.orbit, aspect), fov: FOV.orbit, focus: null, away: [] };
      const t = find(id);
      return t ? frameOf(subjectOf(t, place.targets), place.space, place.targets, { aspect, walking, solid: !!place.building }) : null;
    };
    const flyTo = (id: string, mode = live.current.mode) => {
      const f = frame(id, mode === 'walk');
      if (!f) return;
      go(f.pose, f.fov, mode, f.focus, f.away);
      view.framed = { id };
    };
    const home = () => {
      const { place, mode } = live.current;
      const { eye, at } = startOf(place);
      go({ eye, at }, mode === 'walk' ? FOV.walk : 54, mode);
      view.framed = null;
    };
    const leaving = { current: false };
    /** Frame something for the pane as it is now. A flight under way gets the new end, else the picture changes at once. */
    const show = (on: 'overview' | { id: string }): boolean => {
      const { place, aspect } = live.current;
      const f = on === 'overview' ? { pose: overviewPose(place.space, place.targets, FOV.overview, aspect), fov: FOV.overview, focus: null, away: [] } : frame(on.id, false);
      if (!f) return false;
      if (me.going) go(f.pose, f.fov, 'orbit', f.focus, f.away);
      else {
        me.zoomed = me.held = false;
        me.fov = me.wantFov = f.fov;
        view.rig.focus = f.focus;
        view.rig.aside = f.away;
        settle(f.pose, 'orbit');
      }
      view.framed = on;
      return true;
    };
    /** Stay with an item when the plant comes back with other models: false when it has to be framed anew. */
    const stay = (id: string, old: Pose, before: Place): boolean => {
      const { place } = live.current;
      const [a, b] = [findTarget(before.targets, id), findTarget(place.targets, id)];
      const f = a && b && frame(id, false);
      if (!f) return false;
      // what stood aside does so again, as far as the camera had an item in view at all
      const away = view.rig.focus ? [...new Set([...f.away, ...view.rig.aside])] : [];
      const pose = carried(old, subjectOf(a, before.targets), subjectOf(b, place.targets), place.targets, away, {
        fov: me.fov,
        aspect: live.current.aspect,
        before: before.targets,
      });
      if (!pose) return false;
      if (view.rig.focus) view.rig.focus = f.focus;
      view.rig.aside = away;
      me.wantFov = me.fov;
      settle(pose, 'orbit');
      return true;
    };
    return {
      now,
      go,
      stay,
      show,
      leaving,
      commands: {
        flyTo,
        overview,
        home,
        stop,
        put: (pose: Pose, fov?: number) => {
          me.going = null;
          view.framed = null;
          view.rig.focus = null;
          view.rig.aside = [];
          me.zoomed = false;
          if (fov) {
            me.fov = me.wantFov = fov;
            me.held = true;
          }
          settle(pose, live.current.mode);
        },
        look: (y: number, p: number) => {
          me.yaw += y;
          me.pitch = clamp(me.pitch + p, -1.35, 1.35);
          view.wake(200);
        },
      },
    };
  }, [camera, me, session, view]);

  // first frame, a new plan, and the end of the pane
  const last = useRef<Place | null>(null);
  const flying = useRef(false);
  useEffect(() => {
    camera.near = 0.05;
    camera.far = 1800;
    const { commands } = api;
    const old = view.pose;
    const walking = live.current.mode === 'walk';
    const { selected } = session.getState();
    const before = last.current;
    last.current = place;
    const asked = view.attach(commands);
    if (!asked) {
      if (old && (!before || sameSite(before, place))) {
        // the canvas started again, or the same plant came back with other models or a moved wall: the
        // picture stays on the selected item as it was, and is framed anew only when that does not work
        const { framed } = view;
        const about = framed === 'overview' ? null : selected;
        if (!(before && about && !walking && !flying.current && api.stay(about, old, before))) {
          commands.put(old, walking ? FOV.walk : FOV.orbit);
          if (before && about && !walking) api.show({ id: about });
          else if (framed && !walking) api.show(framed);
        }
      } else if (walking) commands.home();
      else if (!(before && selected && api.show({ id: selected }))) commands.overview();
    }
    me.started = true;
    return () => {
      view.camera = null;
      me.started = false;
      flying.current = !!me.going;
      me.going = null;
    };
  }, [api, camera, me, session, view, place]);

  // the pane was asked to show the selected item
  useEffect(
    () =>
      session.subscribe((s, p) => {
        if (s.selections !== p.selections && s.selected) api.commands.flyTo(s.selected);
      }),
    [session, api],
  );

  // orbit <-> walk
  const was = useRef(mode);
  useEffect(() => {
    if (was.current === mode) return;
    was.current = mode;
    if (document.pointerLockElement === root) document.exitPointerLock();
    if (mode === 'walk') {
      quietFocus(root);
      const { place } = live.current;
      const { selected } = session.getState();
      const t = selected ? findTarget(place.targets, selected) : undefined;
      const p = api.now();
      const { space } = place;
      const low = p.eye[1] < Math.min(space.roofAt(p.eye[0], p.eye[2], view.rig.target.y), space.ground + 6);
      if (t && selected) api.commands.flyTo(selected, 'walk');
      else {
        const [x, z] = low ? [p.eye[0], p.eye[2]] : [view.rig.target.x, view.rig.target.z];
        if (view.framed === 'overview' || !space.roomAt(x, z)) return api.commands.home();
        const s = freeSpot(x, z, space.blockers);
        const y = space.floorAt(s.x, s.z, view.rig.target.y) + EYE;
        const [yaw] = yawPitch(p);
        api.go({ eye: [s.x, y, s.z], at: [s.x - Math.sin(yaw) * 4, y - 0.2, s.z - Math.cos(yaw) * 4] }, FOV.walk, 'walk');
      }
    } else if (api.leaving.current) api.leaving.current = false;
    else {
      // step back and up, so the room around the walker is in the picture
      const [x, y, z] = api.now().eye;
      const d = 8;
      const floor = live.current.place.space.floorAt(x, z, y - 1);
      const at: V3 = [x - Math.sin(me.yaw) * 1.5, floor + 1, z - Math.cos(me.yaw) * 1.5];
      api.go({ eye: [x + Math.sin(me.yaw) * d, floor + d + 1, z + Math.cos(me.yaw) * d], at }, FOV.orbit, 'orbit');
    }
  }, [mode, api, me, root, session, view]);

  // what the picture is framed on stays in it when the pane changes its shape
  const aspect = size.width / Math.max(1, size.height);
  useEffect(() => {
    if (view.framed && me.started && live.current.mode === 'orbit') api.show(view.framed);
  }, [aspect, api, me, view]);

  useInput({
    root,
    camera,
    controls,
    me,
    api,
    space: () => live.current.place.space,
    walking: () => live.current.mode === 'walk',
    leaveWalk: () => live.current.onMode?.('orbit'),
  });

  // ---------------------------------------------------------------- frame
  useFrame((_, raw) => {
    if (view.frozen || !me.started) {
      // the orbit controls would turn a camera that is taking pictures back to their own target
      if (controls.current) controls.current.enabled = false;
      return;
    }
    const dt = Math.min(raw, 0.05);
    const { rig } = view;
    const { space } = place;
    rig.time += dt;
    const c = controls.current;
    const g = me.going;
    rig.moving = !!g;
    if (c) c.enabled = !g && mode === 'orbit';
    if (g) {
      g.t = Math.min(1, g.t + dt / g.flight.seconds);
      const at = flightAt(g.flight, g.t);
      camera.position.set(...at.eye);
      camera.quaternion.setFromEuler(me.euler.set(at.pitch, at.yaw, 0, 'YXZ'));
      me.fov = g.fov[0] + (g.fov[1] - g.fov[0]) * THREE.MathUtils.smootherstep(g.t, 0, 1);
      const [a, b] = [g.flight.from.at, g.flight.to.at];
      rig.target.set(a[0] + (b[0] - a[0]) * g.t, a[1] + (b[1] - a[1]) * g.t, a[2] + (b[2] - a[2]) * g.t);
      if (g.t >= 1) {
        me.going = null;
        const to = g.flight.to;
        const [y, p] = yawPitch(to);
        me.yaw = y;
        me.pitch = p;
        me.v = { x: 0, z: 0 };
        if (c && g.then === 'orbit') {
          c.target.set(...to.at);
          c.minDistance = 0.05;
          c.maxPolarAngle = Math.PI;
          c.enabled = true;
          c.update();
        }
      }
      view.wake(300);
    } else if (mode === 'walk') {
      const k = me.keys;
      let forward = view.stick.forward;
      let right = view.stick.right;
      for (const code of k) {
        const m = MOVES[code];
        if (m) {
          forward += m[0];
          right += m[1];
        }
      }
      const spin = Number(k.has('ArrowLeft') || k.has('KeyQ')) - Number(k.has('ArrowRight') || k.has('KeyE'));
      if (spin) me.yaw += spin * 1.7 * dt;
      const full = Math.hypot(forward, right) > 0;
      const s = walkMotion(me.v, { forward, right }, me.yaw, dt, k.has('Shift') ? HURRY : SPEED);
      if (full || Math.hypot(me.v.x, me.v.z) > 0.01) {
        const { bounds, blockers } = walkable(space, camera.position.x, camera.position.z, camera.position.y - EYE);
        const p = moveWithin(camera.position.x, camera.position.z, s.dx, s.dz, bounds, blockers);
        const [mx, mz] = [p.x - camera.position.x, p.z - camera.position.z];
        // speed that a wall took away is gone
        me.v = { x: Math.abs(mx) < Math.abs(s.dx) * 0.2 ? 0 : s.x, z: Math.abs(mz) < Math.abs(s.dz) * 0.2 ? 0 : s.z };
        camera.position.x = p.x;
        camera.position.z = p.z;
      } else me.v = { x: 0, z: 0 };
      const y = space.floorAt(camera.position.x, camera.position.z, camera.position.y - 1) + EYE;
      const ny = THREE.MathUtils.damp(camera.position.y, y, 10, dt);
      camera.position.y = Math.abs(ny - y) < 0.001 ? y : ny;
      camera.quaternion.setFromEuler(me.euler.set(me.pitch, me.yaw, 0, 'YXZ'));
      if (full || spin || camera.position.y !== y || Math.hypot(me.v.x, me.v.z) > 0) view.wake(200);
      const e = 5;
      rig.target.set(camera.position.x - Math.sin(me.yaw) * e, camera.position.y, camera.position.z - Math.cos(me.yaw) * e);
    } else if (c) {
      const b = grow(space.bounds, 8);
      c.target.set(clamp(c.target.x, b.x0, b.x1), clamp(c.target.y, space.ground, space.ground + 8), clamp(c.target.z, b.z0, b.z1));
      rig.target.copy(c.target);
      const d = camera.position.distanceTo(c.target);
      // the camera stays a hand above the floor, however low the point it turns around
      const floor = space.floorAt(camera.position.x, camera.position.z, c.target.y) + 0.3;
      c.maxPolarAngle = Math.min(Math.PI * 0.62, Math.acos(clamp((floor - c.target.y) / Math.max(0.1, d), -1, 1)));
      if (d > 0.45) c.minDistance = 0.45;
      if (me.zoomed) me.wantFov = d > 26 ? FOV.overview : FOV.orbit;
    }
    if (!g) {
      const want = mode === 'walk' && !me.held ? FOV.walk : me.wantFov;
      if (Math.abs(me.fov - want) > 0.05) {
        me.fov = THREE.MathUtils.damp(me.fov, want, 6, dt);
        view.wake(100);
      } else me.fov = want;
    }
    share();
  }, -5);

  /** What the other parts of the scene read. */
  const share = () => {
    const { rig } = view;
    const { space, plan } = place;
    const p = camera.position;
    rig.walking = mode === 'walk';
    rig.dist = Math.max(0.3, rig.walking && !rig.moving ? 5 : p.distanceTo(rig.target));
    const here = space.roomAt(p.x, p.z, rig.walking ? p.y - EYE : 0);
    const roof = space.roofAt(p.x, p.z, rig.target.y);
    const over = roof < Infinity ? roof + 0.1 : rig.walking && !rig.moving ? 1e3 : space.ground + 4;
    // a little slack, so that a camera at the ceiling line does not flicker
    rig.high = p.y > over + (rig.high ? -0.25 : 0.25);
    rig.room = rig.high ? null : (here?.id ?? null);
    // a camera that looks into a room through a cut wall sees it in the light of that room
    const under = rig.walking && !rig.moving ? Infinity : space.roofAt(rig.target.x, rig.target.z, rig.target.y);
    rig.outside = rig.high || (roof === Infinity && under === Infinity);
    view.sight = rig.walking && !rig.moving && !place.building ? roomsInSight(plan, view.doors, rig.room) : null;
    // while the user is still at what the camera was sent to; from further round the way may be free
    const f = rig.focus;
    // the camera of a long row aims away from its middle: allow for the size of the thing
    const reach = f ? Math.max(2, ...f.slice(1).map((c) => Math.hypot(c[0] - f[0]![0], c[1] - f[0]![1]) + 0.5)) : 0;
    view.stepAside(!!f && !rig.high && !rig.walking && Math.hypot(f[0]![0] - rig.target.x, f[0]![1] - rig.target.z) < reach && !(rig.moving && p.distanceTo(rig.target) > 9));
    const near = clamp(Math.min(rig.dist, Math.max(0.4, p.y)) * 0.012, 0.04, 0.8);
    if (Math.abs(near - camera.near) > 0.004 || Math.abs(camera.fov - me.fov) > 1e-3) {
      camera.near = near;
      camera.fov = me.fov;
      camera.updateProjectionMatrix();
    }
    const l = me.last;
    const q = camera.quaternion;
    if (Math.abs(p.x - l.x) + Math.abs(p.y - l.y) + Math.abs(p.z - l.z) + Math.abs(q.y - l.yaw) + Math.abs(q.x - l.pitch) > 1e-4) {
      Object.assign(l, { x: p.x, y: p.y, z: p.z, yaw: q.y, pitch: q.x });
      view.wake(250);
    }
    const t = rig.target;
    // the target of a walker is level with the eye; the pose looks up and down as well
    view.pose = rig.walking && !rig.moving ? api.now() : { eye: [p.x, p.y, p.z], at: [t.x, t.y, t.z] };
  };

  if (mode !== 'orbit') return null;
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      domElement={gl.domElement}
      enableDamping
      dampingFactor={0.09}
      rotateSpeed={0.62}
      zoomSpeed={0.9}
      zoomToCursor
      maxDistance={Math.max(60, Math.hypot(place.space.bounds.x1 - place.space.bounds.x0, place.space.bounds.z1 - place.space.bounds.z0) * 2.4)}
      onChange={() => view.wake(250)}
    />
  );
}

/** The same plant, whatever its models: most of its units are there again. */
export function sameSite(a: Pick<Place, 'plan' | 'building'>, b: Pick<Place, 'plan' | 'building'>): boolean {
  if (a.building || b.building) return a.building === b.building;
  const keys = new Set(a.plan.units.map((u) => u.key));
  const kept = b.plan.units.filter((u) => keys.has(u.key)).length;
  return kept * 2 > Math.max(keys.size, b.plan.units.length);
}
function hostOf(place: Place, id: string) {
  const u = place.plan.units.find((q) => q.ids.includes(id));
  return u && place.targets.find((t) => t.host === u.key && t.body);
}
/** The plan names a place to start; it is moved only when something stands there. */
function startOf(place: Place): Pose {
  const { plan, space } = place;
  const [x, , z] = plan.start.eye;
  const s = freeSpot(x, z, space.blockers);
  const y = space.floorAt(s.x, s.z, plan.start.eye[1]) + EYE;
  return { eye: [s.x, y, s.z], at: plan.start.at };
}
