// Short felt-like fur: a skin plus a stack of thin shells, each a little further
// out, that keep only the pixels where a strand is still that tall.
import * as T from './three.js';

/** A tileable block of noise: r = strand height, g = shade, b and a = wobble. */
function strandTexture(size = 64, cells = 16) {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const n3 = cells ** 3;
  const seeds = Array.from({ length: n3 }, () => [rnd(), rnd(), rnd(), rnd(), rnd(), rnd()]);
  const data = new Uint8Array(size ** 3 * 4);
  const k = cells / size;
  for (let z = 0, o = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++, o += 4) {
        const px = x * k;
        const py = y * k;
        const pz = z * k;
        let best = 9;
        let who = null;
        for (let c = 0; c < 27; c++) {
          const cx = Math.floor(px) + (c % 3) - 1;
          const cy = Math.floor(py) + (((c / 3) | 0) % 3) - 1;
          const cz = Math.floor(pz) + ((c / 9) | 0) - 1;
          const w = (v) => (v + cells) % cells;
          const s = seeds[w(cx) + cells * (w(cy) + cells * w(cz))];
          const d = (cx + s[0] - px) ** 2 + (cy + s[1] - py) ** 2 + (cz + s[2] - pz) ** 2;
          if (d < best) {
            best = d;
            who = s;
          }
        }
        const tip = 1 - Math.min(Math.sqrt(best) / 0.85, 1);
        data[o] = 255 * Math.min(tip * (0.75 + 0.6 * who[3]), 1);
        data[o + 1] = 255 * who[4];
        data[o + 2] = 255 * who[5];
        data[o + 3] = 255 * who[3];
      }
    }
  }
  const tex = new T.Data3DTexture(data, size, size, size);
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export const shared = {
  uStrand: { value: strandTexture() },
  uRim: { value: new T.Color(0.5, 0.45, 0.4) },
  uShells: { value: 12 },
  uSway: { value: new T.Vector3() },
};

// The mouth is drawn, not modelled: two lip curves in face space, everything
// between them cut away. That keeps the lips crisp at any opening.
export const MOUTH = /* glsl */ `
uniform vec4 uMouth;  // centre x, centre y, half width left, half width right
uniform vec4 uLips;   // corner lift left, corner lift right, upper lip up, lower lip down
uniform vec2 uCat;    // depth of the cat curve, y of the nose
vec2 lips(float s, out float t) {
  float left = step(s, 0.0);
  float w = mix(uMouth.w, uMouth.z, left);
  t = abs(s) / w;
  float u = min(t, 1.0);
  float mid = uMouth.y + mix(uLips.y, uLips.x, left) * u * u - uCat.x * 4.0 * u * (1.0 - u);
  return vec2(mid + uLips.z * pow(1.0 - u * u, 0.7), mid - uLips.w * pow(1.0 - u * u, 0.48));
}
// distance to the lip line: below zero is open mouth
float mouthGap(vec2 p) {
  float t;
  float s = p.x - uMouth.x;
  vec2 l = lips(s, t);
  if (t < 1.0) {
    if (p.y < l.x && p.y > l.y) return -min(l.x - p.y, p.y - l.y);
    return p.y >= l.x ? p.y - l.x : l.y - p.y;
  }
  float w = s < 0.0 ? uMouth.z : uMouth.w;
  return length(vec2(abs(s) - w, p.y - l.x));
}
`;

const VERT_HEAD = /* glsl */ `
attribute float aLen;
uniform float uFur, uShells, uRadial;
uniform vec3 uComb, uSway;
varying vec3 vRest, vFace;
varying float vH, vLen;
`;
const VERT_MAIN = /* glsl */ `
#include <morphtarget_vertex>
vRest = position;
vFace = transformed;
vLen = aLen;
#ifdef SHELL
  vH = 1.0 - float(gl_InstanceID) / uShells; // outermost first, so what it hides is never shaded
  vec3 lie = uComb + uSway + uRadial * vec3(position.xy, 0.0);
  transformed += (normalize(objectNormal) * vH + lie * vH * vH) * aLen * uFur;
#else
  vH = 0.0;
#endif
`;
const FRAG_HEAD = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uStrand;
uniform float uDensity;
uniform vec3 uRim;
varying vec3 vRest, vFace;
varying float vH, vLen;
#ifdef PAINT
  uniform sampler2D uPaint;
#endif
#ifdef FACE
  ${MOUTH}
#endif
`;
const FRAG_COLOR = /* glsl */ `
vec4 fuzz = texture(uStrand, vRest * uDensity);
float clump = texture(uStrand, vRest * uDensity * 0.21).g;
#ifdef LONG
  // long hair is streaks, not dots
  float longness = smoothstep(1.3, 2.2, vLen);
  vec4 streak = texture(uStrand, vRest * uDensity * vec3(0.8, 0.10, 0.8));
  fuzz = mix(fuzz, streak, longness);
#endif
#ifdef PAINT
  vec2 at = vRest.xy / 3.0 + 0.5 + (fuzz.gb - 0.5) * 0.012;
  diffuseColor.rgb = texture2D(uPaint, at).rgb;
#else
  #include <color_fragment>
#endif
float tall = 1.0;
#ifdef FACE
  float dark = 0.0;
  if (vFace.z > 0.25) {
    float gap = mouthGap(vFace.xy);
    if (gap < 0.0) discard;
    dark = 1.0 - smoothstep(0.012, 0.026, gap);
    tall = smoothstep(0.008, 0.10, gap);
    if (vFace.y > uMouth.y && vFace.y < uCat.y) {
      float seam = abs(vFace.x - uMouth.x);
      dark = max(dark, 1.0 - smoothstep(0.008, 0.02, seam));
      tall *= smoothstep(0.0, 0.05, seam);
    }
  }
#endif
#ifdef SHELL
  diffuseColor.a = 0.5 + (fuzz.r * (0.72 + 0.5 * clump) * tall - vH * 0.86) * 2.0;
#endif
diffuseColor.rgb *= (0.66 + 0.50 * vH) * (0.80 + 0.26 * fuzz.g + 0.16 * clump);
#ifdef FACE
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.010, 0.008), dark);
#endif
`;
const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
normal = normalize(normal + (fuzz.gba - 0.5) * 0.55);
totalEmissiveRadiance += diffuseColor.rgb * uRim * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0) * (0.3 + vH);
`;

function furMaterial({ shell, paint, face, long, uniforms }) {
  const mat = new T.MeshLambertMaterial({ vertexColors: !paint });
  if (shell) {
    mat.alphaTest = 0.5;
    mat.alphaToCoverage = true;
  }
  mat.defines = {};
  if (shell) mat.defines.SHELL = '';
  if (paint) mat.defines.PAINT = '';
  if (face) mat.defines.FACE = '';
  if (long) mat.defines.LONG = '';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = VERT_HEAD + s.vertexShader.replace('#include <morphtarget_vertex>', VERT_MAIN);
    s.fragmentShader = FRAG_HEAD + s.fragmentShader
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL);
  };
  mat.customProgramCacheKey = () => `fur${+!!shell}${+!!paint}${+!!face}${+!!long}`;
  return mat;
}

/**
 * A furry thing from a dressed geometry.
 * share: how much of the full stack of shells it gets (small parts need fewer).
 */
export function fur(geo, { length = 0.06, density = 4.2, comb = [0, -0.35, 0], radial = 0, paint, face, long, share = 1, cast = true } = {}) {
  const uniforms = {
    uStrand: shared.uStrand,
    uRim: shared.uRim,
    uSway: shared.uSway,
    uShells: { value: 1 },
    uFur: { value: length },
    uDensity: { value: density },
    uComb: { value: new T.Vector3(...comb) },
    uRadial: { value: radial },
    ...(paint && { uPaint: { value: paint } }),
    ...face,
  };
  const group = new T.Group();
  const skin = new T.Mesh(geo, furMaterial({ paint, face, long, uniforms }));
  skin.castShadow = cast;
  skin.receiveShadow = true;
  const most = 24;
  const shells = new T.InstancedMesh(geo, furMaterial({ shell: true, paint, face, long, uniforms }), most);
  const one = new T.Matrix4();
  for (let i = 0; i < most; i++) shells.setMatrixAt(i, one);
  shells.morphTargetInfluences = skin.morphTargetInfluences; // one set of weights for both
  shells.receiveShadow = true;
  shells.renderOrder = 1; // after the solid parts, before the skin
  skin.renderOrder = 2;
  shells.frustumCulled = skin.frustumCulled = false;
  shells.onBeforeRender = () => {
    // set from the shared quality knob, so slow phones can thin every coat at once
    uniforms.uShells.value = shells.count;
  };
  group.add(skin, shells);
  group.setShells = (n) => {
    shells.count = Math.max(3, Math.round(n * share));
  };
  group.setShells(shared.uShells.value);
  group.morph = (values) => {
    if (!skin.morphTargetInfluences) return;
    for (let i = 0; i < values.length; i++) skin.morphTargetInfluences[i] = values[i];
  };
  group.isFur = true;
  return group;
}
