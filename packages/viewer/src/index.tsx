import { Component, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Canvas, type EventManager } from '@react-three/fiber';
import * as THREE from 'three';
import type { AnchorMap, RoomPlan, V3 } from '@openline3d/core';
import type { Building, BuildingElement } from '@openline3d/bim';
import { openPack } from '@openline3d/equipment';
import { compileRoom } from '@openline3d/layout';
import { createRegistry, onMissingFile, type Registry } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { Stick } from './camera/Stick';
import { screenshot, type Studio } from './export/studio';
import { EXPOSURE } from './Post';
import { Tiers } from './quality';
import { Scene } from './Scene';
import { spaceOfBuilding } from './space/building';
import { fixturesOf } from './space/fixtures';
import { spaceOf } from './space/space';
import { targetsOf, targetsOfAnchors } from './space/targets';
import { inTheWay, waterPipes } from './space/water';
import { css } from './styles';
import { View, ViewContext, type Place, type RoomErrorPlace } from './view';

export type { RoomErrorPlace };

export type Quality = 'auto' | 'high' | 'medium' | 'low';
export type CameraMode = 'orbit' | 'walk';

export interface RoomViewProps {
  /** open units when omitted */
  registry?: Registry;
  /** compiled from the session's document when omitted */
  plan?: RoomPlan;
  /** a real building model to show in place of the built room */
  building?: { building: Building; anchors: AnchorMap } | null;
  mode?: CameraMode;
  onMode?(mode: CameraMode): void;
  quality?: Quality;
  /** tag labels over the equipment */
  labels?: boolean;
  /** working space marked on the floor */
  clearances?: boolean;
  onReady?(): void;
  /**
   * A click on the handle or the pushbuttons of the selected device, with the id of its node. The room
   * changes nothing itself: open or close the device in the session. Without this prop nothing is offered.
   */
  onOperate?(id: string): void;
  /** Draw nothing new; the last picture stays. The room rests by itself while it is hidden or off the screen. */
  paused?: boolean;
  /** Something could not be drawn. Also called when the room went on without it, so write it down and show no dialog. */
  onError?(error: unknown, where: RoomErrorPlace): void;
  /** Put the running scene on `window.__gl` for speed and picture checks. */
  debug?: boolean;
  /**
   * A click in a loaded building model: the element that is drawn under the pointer, or null for the
   * sky and the ground. What is cut away or hidden is never returned. Runs before an item is
   * selected; return true to keep the click, and nothing gets selected by it. Not called without
   * `building`.
   */
  onPickElement?(element: BuildingElement | null): boolean | void;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<RoomViewHandle>;
}
export interface LabelExport {
  /** zip with pictures, COCO annotations and a readme */
  file: Blob;
  images: number;
  boxes: number;
}
export interface RoomViewHandle {
  /** stand in front of a node or an assembly */
  flyTo(id: string): void;
  /** see the whole plant from above */
  overview(): void;
  /** go to where a visitor starts */
  home(): void;
  /** where the camera is and what it looks at, in the metres of the room */
  pose(): { eye: V3; at: V3 };
  /**
   * Put the camera at `eye`, looking at `at`, at once and without a flight. `fov` is the vertical
   * angle of the lens in degrees and stays as it is when left out. Works in both modes; a pose from
   * `pose()` brings the same view back.
   */
  setPose(pose: { eye: V3; at: V3 }, fov?: number): void;
  screenshot(): Promise<Blob>;
  exportGlb(): Promise<Blob>;
  /** first-person pictures of every unit with labelled boxes, for training a camera model */
  exportLabels(options?: { width?: number; height?: number; onProgress?(done: number): void; signal?: AbortSignal }): Promise<LabelExport>;
}

let open: Registry | null = null;
const openRegistry = () => (open ??= createRegistry(openPack));

function hasWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
/** The pane finds what is under the pointer itself, from the same boxes that carry the marks. */
const quiet = (): EventManager<HTMLElement> => ({ enabled: false, priority: 0 });

type Trouble = 'none' | 'lost' | 'missing' | 'failed';

/** The live 3D room. Reads the session from context. */
export function RoomView(props: RoomViewProps) {
  const { mode = 'orbit', labels = true, clearances = false, quality = 'auto', building = null, paused = false, debug = false } = props;
  const registry = props.registry ?? openRegistry();
  const model = useSession((s) => s.model);
  const plan = useMemo(() => props.plan ?? (building ? null : compileRoom(model, registry.catalog)), [props.plan, building, model, registry]);
  const place = useMemo<Place>(() => {
    if (building) {
      const space = spaceOfBuilding(building.building, building.anchors);
      return { plan: space.plan, space, targets: targetsOfAnchors(building.anchors, model), fixtures: [], water: [], building: building.building };
    }
    const space = spaceOf(plan!);
    const water = waterPipes(space, model);
    space.blockers.push(...inTheWay(water));
    return { plan: plan!, space, targets: targetsOf(plan!), fixtures: fixturesOf(plan!), water, building: null };
  }, [building, plan, model]);

  const view = useMemo(() => new View(), []);
  const tiers = useMemo(() => new Tiers(), []);
  useEffect(() => tiers.ask(quality), [tiers, quality]);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [trouble, setTrouble] = useState<Trouble>('none');
  /** goes up to start the canvas again after the graphics card was lost */
  const [life, setLife] = useState(0);
  const [ready, setReady] = useState(false);
  const studio = useRef<Studio | null>(null);
  const cb = useRef(props);
  cb.current = props;

  useEffect(() => {
    if (!hasWebGL()) setTrouble('missing');
  }, []);
  useEffect(() => {
    view.fail = (error, where) => cb.current.onError?.(error, where);
    return onMissingFile((file, error) => view.fail(error, { part: 'surface', file }));
  }, [view]);
  useEffect(() => view.rest('paused', paused), [view, paused]);
  // nobody sees a pane that is scrolled away, folded shut or in a tab behind
  useEffect(() => {
    if (!root) return;
    const seen = new IntersectionObserver((all) => view.rest('off the screen', !all[all.length - 1]!.isIntersecting));
    const tab = () => view.rest('hidden tab', document.hidden);
    seen.observe(root);
    document.addEventListener('visibilitychange', tab);
    tab();
    return () => {
      seen.disconnect();
      document.removeEventListener('visibilitychange', tab);
    };
  }, [root, view]);
  useEffect(() => {
    if (!root) return;
    const lock = () => root.toggleAttribute('data-locked', document.pointerLockElement === root);
    document.addEventListener('pointerlockchange', lock);
    return () => document.removeEventListener('pointerlockchange', lock);
  }, [root]);

  const again = useCallback(() => {
    view.settled = false;
    setReady(false);
    setTrouble('none');
    setLife((n) => n + 1);
  }, [view]);
  // a new canvas gets a new context; give the driver a moment first
  useEffect(() => {
    if (trouble !== 'lost') return;
    const id = setTimeout(again, 1800);
    return () => clearTimeout(id);
  }, [trouble, again]);
  const created = useCallback(
    ({ gl }: { gl: THREE.WebGLRenderer }) => {
      gl.toneMappingExposure = EXPOSURE;
      const el = gl.domElement;
      el.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        // a canvas that is being taken down also loses its context
        if (!el.isConnected) return;
        setTrouble('lost');
        view.fail(new Error('The graphics card was lost.'), { part: 'graphics' });
      });
    },
    [view],
  );

  useImperativeHandle(
    props.ref,
    (): RoomViewHandle => {
      const need = (): Studio => {
        if (!studio.current) throw new Error('The 3D room is not ready yet.');
        return studio.current;
      };
      return {
        flyTo: (id) => view.steer((c) => c.flyTo(id)),
        overview: () => view.steer((c) => c.overview()),
        home: () => view.steer((c) => c.home()),
        pose: () => view.pose ?? { eye: [0, 0, 0], at: [0, 0, 0] },
        setPose: (pose, fov) => view.steer((c) => c.put(pose, fov)),
        screenshot: async () => screenshot(need()),
        exportGlb: async () => (await import('./export/glb')).exportGlb(need()),
        exportLabels: async (o) => (await import('./export/labels')).exportLabels(need(), o),
      };
    },
    [view],
  );
  const onReady = useCallback(() => {
    setReady(true);
    view.settled = true;
    cb.current.onReady?.();
  }, [view]);
  const onElement = useCallback((e: BuildingElement | null) => cb.current.onPickElement?.(e) === true, []);
  const onMode = useCallback((m: CameraMode) => cb.current.onMode?.(m), []);
  const onOperate = useCallback((id: string) => cb.current.onOperate?.(id), []);

  return (
    <div
      ref={setRoot}
      className={`ol3d${props.className ? ` ${props.className}` : ''}`}
      style={props.style}
      tabIndex={0}
      role="application"
      aria-label={
        mode === 'walk'
          ? 'The plant in 3D. Walk with W, A, S and D or the arrow keys. Escape leaves the walk.'
          : 'The plant in 3D. Turn with the arrow keys, zoom with plus and minus. Tab goes to the tags of the equipment.'
      }
    >
      <style href="openline3d-viewer" precedence="default">
        {css}
      </style>
      {root && trouble === 'none' && (
        <Catch
          key={life}
          onFail={(e) => {
            setTrouble('failed');
            view.fail(e, { part: 'room' });
          }}
        >
          <ViewContext.Provider value={view}>
            <Canvas
              frameloop="demand"
              shadows={{ type: THREE.PCFShadowMap }}
              gl={{ antialias: quality === 'low', powerPreference: 'high-performance', stencil: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: EXPOSURE }}
              camera={{ fov: 36, near: 0.1, far: 1800, position: [0, 30, 40] }}
              events={quiet}
              resize={{ debounce: 0, scroll: false }}
              onCreated={created}
            >
              <Scene
                place={place}
                registry={registry}
                mode={mode}
                onMode={onMode}
                labels={labels}
                clearances={clearances}
                tiers={tiers}
                root={root}
                studio={studio}
                onReady={onReady}
                onElement={onElement}
                onOperate={props.onOperate ? onOperate : null}
                debug={debug}
              />
            </Canvas>
          </ViewContext.Provider>
        </Catch>
      )}
      <div className="ol3d-layer" role="group" aria-label="Tags of the equipment" ref={(el) => void (view.layer = el)} />
      <i className="ol3d-aim" aria-hidden="true" />
      {mode === 'walk' && trouble === 'none' && <Stick view={view} />}
      <div className="ol3d-veil" data-off={ready || undefined} aria-live="polite">
        {!ready && <p>Building the room</p>}
      </div>
      {trouble !== 'none' && (
        <div className="ol3d-note" role="alert">
          <div>
            {trouble === 'missing' ? (
              <>
                <h2>This browser cannot draw the 3D room</h2>
                <p>
                  WebGL 2 is switched off or not available. Turn on hardware acceleration in the browser settings, or open this page in a current version of Chrome, Edge, Firefox
                  or Safari.
                </p>
                <p>The one-line still works without it.</p>
              </>
            ) : trouble === 'lost' ? (
              <>
                <h2>The graphics card stopped for a moment</h2>
                <p>The 3D room starts again by itself. The state of the plant is not affected.</p>
              </>
            ) : (
              <>
                <h2>The 3D room could not be drawn</h2>
                <p>Something in the 3D view failed. The one-line and the state of the plant are not affected.</p>
                <button type="button" onClick={again}>
                  Try again
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

class Catch extends Component<{ onFail: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error('The 3D room failed.', e);
    this.props.onFail(e);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
