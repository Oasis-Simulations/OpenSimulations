import * as THREE from 'three';

// Changes to three's own shaders. Plain three.js, no React, so a model builder can use them alone.

/**
 * How much of a pixel a row of openings covers, worked out and not sampled. A pattern that is only
 * sampled breaks up into irregular dots as soon as a hole is smaller than a few pixels; this one
 * stays even and ends as a flat tone. `olShare`: openings of width `w` in the middle of every
 * unit of `x`, seen through a pixel that is `p` units wide.
 */
const COVERAGE = `
float olTrain( float x, float w ) { return floor( x ) * w + clamp( fract( x ) - 0.5 + 0.5 * w, 0.0, w ); }
float olShare( float x, float p, float w ) {
  float q = max( p, 0.002 );
  float even = ( olTrain( x + 0.5 * q, w ) - olTrain( x - 0.5 * q, w ) ) / q;
  return mix( even, w, smoothstep( 0.6, 1.0, q ) );
}`;

type Compile = THREE.Material['onBeforeCompile'];
/** Add to what a material already changes in its shader. */
function patch(material: THREE.Material, key: string, change: Compile): void {
  const before = material.onBeforeCompile;
  const name = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    change(shader, renderer);
  };
  material.customProgramCacheKey = () => `${name}|${key}`;
  material.needsUpdate = true;
}

/**
 * Perforated steel at any distance and angle. Close by the holes are real cut-outs, so what is
 * behind them can be seen. Where they come near the size of a pixel a cut-out shimmers, so the
 * sheet closes and carries the holes as an even dark pattern, along each direction by itself.
 *
 * `holesPerTile` is the hole count per texture repeat (rackDoorPerfTexture's first argument, an
 * even number), `openFraction` its second.
 */
export function applyPerforationLod<M extends THREE.Material & { alphaMap?: THREE.Texture | null }>(material: M, holesPerTile: number, openFraction = 0.6): M {
  // a square hole of the same area as the round one
  const side = Math.sqrt((Math.PI / 4) * openFraction);
  patch(material, `ol-perforated-${holesPerTile}-${openFraction}`, (shader) => {
    shader.uniforms.olHoles = { value: holesPerTile };
    shader.uniforms.olSide = { value: side };
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `uniform float olHoles;\nuniform float olSide;${COVERAGE}\nvoid main() {`).replace(
      '#include <alphamap_fragment>',
      `#ifdef USE_ALPHAMAP
  vec2 olAt = vAlphaMapUv * olHoles;
  vec2 olPx = fwidth( olAt );
  if ( max( olPx.x, olPx.y ) < 0.2 ) diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
  else {
    // every second row is set off by half a hole
    float olDark = olShare( olAt.x + 0.5, olPx.x, olSide ) * olShare( 0.5 * olAt.y + 0.25, 0.5 * olPx.y, 0.5 * olSide )
      + olShare( olAt.x, olPx.x, olSide ) * olShare( 0.5 * olAt.y - 0.25, 0.5 * olPx.y, 0.5 * olSide );
    diffuseColor.rgb *= 1.0 - 0.9 * min( olDark, 1.0 );
  }
#endif`,
    );
  });
  return material;
}

/** Reads the texture coordinate of the mesh as plain numbers, whatever maps the material has. */
function withCell(shader: Parameters<Compile>[0], head: string, body: string): void {
  shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec2 olCell;\nvoid main() {\n  olCell = uv;');
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `varying vec2 olCell;${head}\nvoid main() {`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`);
}
/**
 * Square punched openings on a painted sheet, as print. One unit of the mesh's texture coordinate
 * is one pitch, `duty` the side of an opening in pitches.
 */
export function applyPunched<M extends THREE.Material>(material: M, duty: number): M {
  patch(material, `ol-punched-${duty}`, (shader) =>
    withCell(
      shader,
      COVERAGE,
      `  vec2 olPx = fwidth( olCell );
  diffuseColor.rgb *= 1.0 - 0.94 * olShare( olCell.x, olPx.x, ${duty.toFixed(3)} ) * olShare( olCell.y, olPx.y, ${duty.toFixed(3)} );`,
    ),
  );
  return material;
}
/**
 * The gap between two sheets, seen from afar. There a real gap of a few millimetres is narrower
 * than a pixel and breaks up into dashes. This paint closes it and draws one line that thins out.
 * Texture coordinate: metres from the edge, and half the width of the gap. Close by nothing is
 * drawn, so the real gap shows. A negative width is a line without a gap behind it: always drawn.
 */
export function applySeam<M extends THREE.Material>(material: M): M {
  patch(material, 'ol-seam', (shader) =>
    withCell(
      shader,
      '',
      `  float olPx = fwidth( olCell.x );
  float olHalf = abs( olCell.y );
  if ( olCell.y > 0.0 && olPx < 0.0016 ) discard;
  float olWide = 1.25 * olPx;
  float olLine = ( min( olCell.x + 0.5 * olWide, olHalf ) - max( olCell.x - 0.5 * olWide, -olHalf ) ) / olWide;
  diffuseColor.rgb *= 1.0 - 0.94 * clamp( olLine, 0.0, 1.0 );`,
    ),
  );
  return material;
}

/**
 * World-space box-projected texture coordinates for a standard material.
 *
 * Walls, slabs and cabinets in these scenes are procedural boxes whose UVs
 * run 0..1 per face, so a tileable texture stretches with the box size and a
 * shared material cannot hold a world-scale repeat. This patch replaces the
 * map, normal-map and roughness-map coordinates with the fragment's world
 * position projected on the face's dominant axis, at `metresPerRepeat`. One
 * material then tiles at true scale on every wall it is used on, and the
 * normal map's tangent frame follows (three derives it from derivatives).
 */
export function applyWorldUv<M extends THREE.Material>(material: M, metresPerRepeat: number, key = 'wuv', roughnessMetresPerRepeat?: number): M {
  // Optional separate scale for the roughness map: a fine normal grain (orange
  // peel at 0.14 m) and a coarse handled-wear roughness (about 1 m) can share
  // one material without the wear repeating every 14 cm.
  const roughRatio = roughnessMetresPerRepeat ? metresPerRepeat / roughnessMetresPerRepeat : 1;
  // a file has no shader: an export reads the scale here and writes the coordinates out
  material.userData.metresPerRepeat = metresPerRepeat;
  patch(material, `ol-world-uv-v2-${key}-${metresPerRepeat}-${roughRatio}`, (shader) => {
    shader.uniforms.olWorldScale = { value: 1 / metresPerRepeat };
    shader.uniforms.olRoughRatio = { value: roughRatio };
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 olWPos;\nvarying vec3 olWNrm;\nvoid main() {').replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
  {
    vec4 olP = vec4( transformed, 1.0 );
    #ifdef USE_BATCHING
      olP = batchingMatrix * olP;
    #endif
    #ifdef USE_INSTANCING
      olP = instanceMatrix * olP;
    #endif
    olWPos = ( modelMatrix * olP ).xyz;
    olWNrm = inverseTransformDirection( transformedNormal, viewMatrix );
  }`,
    );
    // onBeforeCompile runs BEFORE WebGLProgram resolves #include chunks.
    // A sampling expression cannot be replaced before its chunk is in the text, so the four
    // affected chunks are expanded here. ShaderChunk itself is never changed. The normal map and
    // its tangent frame must use the same coordinates.
    const projectedChunk = (name: 'map_fragment' | 'normal_fragment_begin' | 'normal_fragment_maps' | 'roughnessmap_fragment') =>
      THREE.ShaderChunk[name]
        .replace(/\bvMapUv\b/g, 'olUv')
        .replace(/\bvNormalMapUv\b/g, 'olUv')
        .replace(/\bvRoughnessMapUv\b/g, '( olUv * olRoughRatio )');
    for (const name of ['map_fragment', 'normal_fragment_begin', 'normal_fragment_maps', 'roughnessmap_fragment'] as const) {
      shader.fragmentShader = shader.fragmentShader.replace(`#include <${name}>`, projectedChunk(name));
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `uniform float olWorldScale;
uniform float olRoughRatio;
varying vec3 olWPos;
varying vec3 olWNrm;
void main() {
  vec3 olAN = abs( olWNrm );
  vec2 olUv = ( olAN.y > max( olAN.x, olAN.z ) ? olWPos.xz : ( olAN.x > olAN.z ? olWPos.zy : olWPos.xy ) ) * olWorldScale;
`,
    );
  });
  return material;
}
