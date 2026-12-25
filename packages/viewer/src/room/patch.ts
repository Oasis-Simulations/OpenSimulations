/**
 * Additions to the standard material: walls that sink to a cut height, ceilings that fade out in
 * a fine grain, and light from the baked plan map. Each keeps the patches that came before it.
 */
import * as THREE from 'three';
import { LIGHT_ONE, MAX_H, type PlanMap } from '../space/planmap';

type Shader = THREE.WebGLProgramParametersWithUniforms;
export function patch<M extends THREE.Material>(m: M, key: string, edit: (s: Shader) => void): M {
  const before = m.onBeforeCompile.bind(m);
  const beforeKey = m.customProgramCacheKey.bind(m);
  // the default key is the source of onBeforeCompile, which is the same text for every patch
  const base = m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile ? 'std' : beforeKey();
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    edit(s);
  };
  m.customProgramCacheKey = () => `${base}|${key}`;
  m.needsUpdate = true;
  return m;
}
/** A copy that also keeps the patches, which `clone` leaves behind. */
export function sameLook<M extends THREE.Material>(m: M): M {
  const c = m.clone();
  c.onBeforeCompile = m.onBeforeCompile;
  c.customProgramCacheKey = m.customProgramCacheKey;
  return c;
}
const vertexHead = (s: Shader, text: string) => {
  s.vertexShader = s.vertexShader.replace('void main() {', `${text}\nvoid main() {`);
};
const fragmentHead = (s: Shader, text: string) => {
  s.fragmentShader = s.fragmentShader.replace('void main() {', `${text}\nvoid main() {`);
};

/** Colour of a cut face, the way a section is filled in on a drawing. */
const CUT_INK = '0.105, 0.118, 0.128';
/** The part is lowered to the height its wall stands at; a lintel over that height disappears. */
export function cutWithWall<M extends THREE.Material>(m: M, cut: { value: number[] }): M {
  const n = Math.max(1, cut.value.length);
  return patch(m, `cut${n}`, (s) => {
    s.uniforms.uCut = cut;
    vertexHead(s, `uniform float uCut[${n}];\nattribute vec3 aPart;\nvarying float vCap;`);
    s.vertexShader = s.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
  vCap = 0.0;
  if (aPart.x > -0.5) {
    float cutY = uCut[int(aPart.x + 0.5)];
    float base = aPart.y;
    float size = 1.0;
    float lift = 0.0;
    #ifdef USE_INSTANCING
      lift = instanceMatrix[3].y;
      size = length(instanceMatrix[1].xyz);
      base = lift;
    #endif
    float y = lift + size * transformed.y;
    vCap = step(0.5, normal.y) * step(cutY - 0.002, y);
    transformed.y = (min(y, cutY) - lift) / size;
    if (base > cutY - 0.004) transformed = vec3(0.0);
  }`,
    );
    fragmentHead(s, 'varying float vCap;');
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n  if (vCap > 0.5) diffuseColor.rgb = vec3(${CUT_INK});`);
  });
}

/**
 * Takes the hue out of a colour map and holds back its contrast around `mean`, so the paint or the
 * concrete keeps the colour of the material and the map only adds life.
 */
export function calmMap<M extends THREE.Material>(m: M, mean: number, share: number): M {
  // without this shader the map alone is far too strong, so a file goes without it
  m.userData.calm = true;
  return patch(m, `calm-${mean}-${share}`, (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <color_fragment>',
      `  {
    float l = dot(diffuseColor.rgb / max(diffuse, vec3(1e-3)), vec3(0.299, 0.587, 0.114));
    diffuseColor.rgb = diffuse * max(0.0, 1.0 + (l - ${mean.toFixed(3)}) * ${(share / mean).toFixed(3)});
  }
  #include <color_fragment>`,
    );
  });
}

/** Saw cuts in a slab, every `step` metres. Thinner than a pixel they get paler instead of breaking into dots. */
export function sawCuts<M extends THREE.Material>(m: M, step: number, width: number): M {
  return patch(m, `cuts-${step}-${width}`, (s) => {
    vertexHead(s, 'varying vec2 vCut;');
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vCut = (modelMatrix * vec4(transformed, 1.0)).xz;');
    fragmentHead(s, 'varying vec2 vCut;');
    s.fragmentShader = s.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
  {
    vec2 px = max(fwidth(vCut), vec2(1e-4));
    vec2 off = abs(fract(vCut / ${step.toFixed(2)} + 0.5) - 0.5) * ${step.toFixed(2)};
    vec2 line = clamp((${(width / 2).toFixed(4)} + px * 0.5 - off) / px, 0.0, 1.0) * min(vec2(1.0), ${width.toFixed(4)} / px);
    diffuseColor.rgb *= 1.0 - 0.6 * max(line.x, line.y);
  }`,
    );
  });
}

/** Fades by leaving out more and more pixels, so nothing has to be sorted or drawn twice. */
export function fadeOut<M extends THREE.Material>(m: M, fade: { value: number }): M {
  return patch(m, 'fade', (s) => {
    s.uniforms.uFade = fade;
    fragmentHead(s, 'uniform float uFade;');
    s.fragmentShader = s.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
  if (uFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uFade) discard;`,
    );
  });
}

/**
 * The land around the site runs out into the haze, faster when it is seen from above: there the
 * site stands on its own, like a model on a table.
 */
export function intoHaze<M extends THREE.Material>(m: M, area: { x: number; z: number; r: number }, haze: string, lid: { value: number }): M {
  return patch(m, 'haze', (s) => {
    s.uniforms.uArea = { value: new THREE.Vector3(area.x, area.z, area.r) };
    s.uniforms.uHaze = { value: new THREE.Color(haze) };
    s.uniforms.uLow = lid;
    vertexHead(s, 'varying vec2 vLand;');
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vLand = (modelMatrix * vec4(transformed, 1.0)).xz;');
    fragmentHead(s, 'varying vec2 vLand;\nuniform vec3 uArea;\nuniform vec3 uHaze;\nuniform float uLow;');
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
  {
    float away = length(vLand - uArea.xy) / uArea.z;
    float k = mix(smoothstep(0.9, 2.1, away), smoothstep(2.5, 9.0, away), uLow);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, k);
  }`,
    );
  });
}

export interface PlanLight {
  uPlan: { value: THREE.DataTexture };
  /** x0, z0, 1 / width, 1 / height of the map in metres */
  uPlanBox: { value: THREE.Vector4 };
  uCell: { value: number };
  /** 1 with ceilings on */
  uLid: { value: number };
}
export function planLight(map: PlanMap, lid: { value: number }): PlanLight {
  const t = new THREE.DataTexture(map.data as Uint8Array<ArrayBuffer>, map.width, map.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return {
    uPlan: { value: t },
    uPlanBox: { value: new THREE.Vector4(map.x0, map.z0, 1 / (map.width * map.cell), 1 / (map.height * map.cell)) },
    uCell: { value: map.cell },
    uLid: lid,
  };
}
const PLAN_HEAD = `uniform sampler2D uPlan;
uniform vec4 uPlanBox;
uniform float uCell;
uniform float uLid;
varying vec3 vPw;
varying vec3 vPn;
varying float vLampY;
vec4 planAt(vec2 xz) { return texture2D(uPlan, (xz - uPlanBox.xy) * uPlanBox.zw); }`;

/** `gloss` above 0 mirrors the strip lights and the foot of the equipment in the floor. */
export function litByPlan<M extends THREE.Material>(m: M, light: PlanLight, kind: 'floor' | 'wall', gloss = 0, steps = 14): M {
  return patch(m, `plan-${kind}-${gloss}-${steps}`, (s) => {
    Object.assign(s.uniforms, light);
    const own = s.vertexShader.includes('attribute vec3 aPart;');
    vertexHead(s, `${own ? '' : 'attribute vec3 aPart;\n'}varying vec3 vPw;\nvarying vec3 vPn;\nvarying float vLampY;`);
    s.vertexShader = s.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
  vPw = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vPn = normal;
  vLampY = aPart.z;`,
    );
    fragmentHead(s, PLAN_HEAD);
    const level = (255 / LIGHT_ONE).toFixed(4);
    const body =
      kind === 'wall'
        ? `
  {
    vec4 pm = planAt(vPw.xz + vPn.xz * 0.42);
    vec4 pn = planAt(vPw.xz + vPn.xz * 0.16);
    // brightest just under the lamps, softer to the floor and up in the structure
    float up = clamp(vPw.y / max(vLampY - 0.5, 0.5), 0.0, 1.2);
    float k = pm.r * ${level} * mix(0.80, 1.06, smoothstep(0.0, 0.72, up)) * (1.0 - 0.16 * smoothstep(0.86, 1.15, up));
    k *= 1.0 - 0.26 * exp(-max(vPw.y, 0.0) / 0.16);
    if (vPw.y < pn.a * ${MAX_H.toFixed(1)}) k *= mix(0.62, 1.0, pn.g);
    k = mix(k, 1.0, 0.25 * (1.0 - uLid));
    reflectedLight.indirectDiffuse *= k;
    reflectedLight.directDiffuse *= mix(1.0, k, 0.6);
  }`
        : `
  {
    vec4 pm = planAt(vPw.xz);
    float open = pm.g;
    float k = mix(pm.r * ${level}, 1.0, 0.45 * (1.0 - uLid));
    reflectedLight.indirectDiffuse *= k * mix(0.34, 1.0, open);
    reflectedLight.directDiffuse *= mix(1.0, k, 0.5) * mix(0.55, 1.0, open);
    ${gloss > 0 ? mirror(gloss, steps) : ''}
  }`;
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${body}`);
  });
}

/** One reflected ray per pixel, stepped through the height map: cheap, and right in perspective. */
const mirror = (gloss: number, steps: number) => `
    vec3 toEye = cameraPosition - vPw;
    float far = length(toEye);
    vec3 V = toEye / far;
    float fres = (0.045 + 0.955 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0)) * ${gloss.toFixed(2)};
    float rough = roughnessFactor;
    vec3 R = normalize(vec3(-V.x, max(V.y, 0.02), -V.z));
    float reach = min((vLampY - vPw.y) / R.y, 16.0);
    // further out the steps are longer and the map is read coarser, so a far edge is soft, not speckled
    float solid = 0.0;
    float solidAt = 0.0;
    ${
      steps > 0
        ? `for (int i = 0; i < ${steps}; i++) {
      float f = (float(i) + 0.5) / ${steps.toFixed(1)};
      float t = reach * f * f;
      float wide = 2.0 * reach * f / ${steps.toFixed(1)};
      vec3 p = vPw + R * t;
      float top = textureLod(uPlan, (p.xz - uPlanBox.xy) * uPlanBox.zw, clamp(log2(max(wide * 0.6 / uCell, 1.0)), 0.0, 5.0)).a * ${MAX_H.toFixed(1)};
      float hit = (1.0 - solid) * smoothstep(-0.5, 0.5, (top - (p.y - vPw.y) - 0.02) / (0.06 + wide * R.y * 2.0)) * step(0.03, t);
      solidAt += hit * t;
      solid += hit;
      if (solid > 0.98) break;
    }`
        : ''
    }
    vec3 seen = vec3(0.36, 0.37, 0.38) * (1.0 - 0.25 * smoothstep(0.0, 3.0, solidAt / max(solid, 0.01)));
    if (solid < 0.98) {
      vec2 at = (vPw.xz + R.xz * reach - uPlanBox.xy) * uPlanBox.zw;
      float lod = clamp(log2(max(reach * rough * 0.20 / uCell, 1.0)), 0.0, 5.0);
      float strip = textureLod(uPlan, at, lod).b;
      seen = mix(mix(vec3(0.62, 0.68, 0.74), vec3(0.42, 0.43, 0.44) + vec3(9.0, 9.2, 9.4) * strip, uLid), seen, solid);
    }
    reflectedLight.indirectSpecular = seen * fres * mix(0.6, 1.0, open);`;
