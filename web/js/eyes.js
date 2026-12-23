// One eye: a glossy ball that looks about, and a lid ball just outside it with
// an opening cut between two curves. Moving the curves gives blink, squint,
// wide, and the arched "smiling" close; nothing has to fold.
import * as T from './three.js';
import { clamp, mix } from './sculpt.js';

const LIDS = /* glsl */ `
uniform vec3 uUpper; // height, arch, slant
uniform vec3 uLower;
varying vec3 vDir;
float lidLine(vec3 l, float x) { return l.x + l.y * (1.0 - x * x * 1.25) + l.z * x; }
`;

const ball = new T.SphereGeometry(1, 48, 36);

export class Eye {
  /** side: -1 on the left of the screen, 1 on the right. */
  constructor({ side, center, radius, yaw = 0.14, iris, lid, lash }) {
    this.side = side;
    this.u = {
      uUpper: { value: new T.Vector3() },
      uLower: { value: new T.Vector3() },
      uLook: { value: new T.Vector3(0, 0, 1) },
      uIris: { value: new T.Color(iris) },
      uPupil: { value: 0.36 },
      uLid: { value: new T.Color(lid) },
      uLash: { value: new T.Color(lash) },
    };
    this.yaw = side * yaw;
    this.group = new T.Group();
    this.group.position.set(...center);
    this.group.rotation.y = this.yaw;

    const glass = new T.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.55 });
    glass.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = 'varying vec3 vDir;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = position;');
      s.fragmentShader = `${LIDS}
        uniform vec3 uLook, uIris; uniform float uPupil;
      ` + s.fragmentShader.replace('#include <emissivemap_fragment>', /* glsl */ `
        #include <emissivemap_fragment>
        float spark = 1.0 - smoothstep(0.15, 0.17, length(d.xy - vec2(0.22, 0.34)));
        spark += 0.55 * (1.0 - smoothstep(0.06, 0.075, length(d.xy - vec2(-0.20, -0.14))));
        totalEmissiveRadiance += vec3(1.0, 0.95, 0.86) * spark * 0.95;
      `).replace('#include <color_fragment>', /* glsl */ `
        vec3 d = normalize(vDir);
        float a = acos(clamp(dot(d, uLook), -1.0, 1.0));
        vec3 e1 = normalize(cross(vec3(0.0, 1.0, 0.0), uLook));
        vec3 e2 = cross(uLook, e1);
        float turn = atan(dot(d, e2), dot(d, e1));
        const float R = 0.63;
        float px = fwidth(a);
        float fibre = 0.5 + 0.25 * sin(turn * 23.0) + 0.25 * sin(turn * 41.0 + 1.7);
        vec3 iris = uIris * mix(0.55, 1.5, smoothstep(uPupil, R, a) * 0.75 + 0.25 * fibre);
        iris *= 1.0 + 0.9 * smoothstep(0.1, -0.5, dot(d, e2));       // light pools at the bottom
        iris *= mix(0.22, 1.0, smoothstep(R, R - 0.09, a));            // dark ring
        vec3 white = vec3(0.93, 0.87, 0.78) * mix(0.72, 1.0, smoothstep(1.25, 0.6, acos(clamp(d.z, -1.0, 1.0))));
        diffuseColor.rgb = mix(iris, white, smoothstep(R - px, R + px, a));
        diffuseColor.rgb = mix(vec3(0.008, 0.005, 0.004), diffuseColor.rgb, smoothstep(uPupil - px, uPupil + px + 0.02, a));
        // the lids cast onto the ball
        float under = lidLine(uUpper, d.x) - d.y;
        diffuseColor.rgb *= mix(0.38, 1.0, smoothstep(0.0, 0.34, under));
        diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 0.12, d.y - lidLine(uLower, d.x)));
      `);
    };
    glass.customProgramCacheKey = () => 'eye';
    this.ball = new T.Mesh(ball, glass);
    this.ball.scale.setScalar(radius);
    this.ball.receiveShadow = true;

    const skin = new T.MeshLambertMaterial();
    skin.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = 'varying vec3 vDir;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = position;');
      s.fragmentShader = `${LIDS}
        uniform vec3 uLid, uLash;
        float speck(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9, 78.2, 37.7))) * 43758.5); }
      ` + s.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
        vec3 d = normalize(vDir);
        if (d.z < 0.0) discard;
        float up = d.y - lidLine(uUpper, d.x);
        float down = lidLine(uLower, d.x) - d.y;
        if (up < 0.0 && down < 0.0) discard;
        float edge = max(up, down);
        bool upper = up > down;
        diffuseColor.rgb = uLid * (0.86 + 0.28 * speck(d * 46.0));
        // the crease, then the lash line
        if (upper) diffuseColor.rgb *= 1.0 - 0.30 * exp(-pow((up - 0.26) / 0.05, 2.0));
        float lash = upper ? 0.055 : 0.022;
        diffuseColor.rgb = mix(uLash, diffuseColor.rgb, smoothstep(lash, lash + 0.03, edge));
      `);
    };
    skin.customProgramCacheKey = () => 'lid';
    this.lids = new T.Mesh(ball, skin);
    this.lids.scale.setScalar(radius * 1.045);
    this.lids.receiveShadow = true;
    this.group.add(this.ball, this.lids);
    this.set({});
  }

  /** All 0..1 but look, which is radians: x to the right of the screen, y up. */
  set({ blink = 0, squint = 0, wide = 0, smile = 0, angry = 0, sad = 0, lookX = 0, lookY = 0, rest = 0.62 }) {
    const s = this.side;
    const slant = (angry * 0.42 - sad * 0.3) * s;
    // lids ride a little with the gaze, as real ones do
    const ride = clamp(lookY, -0.5, 0.5) * 0.35;
    const openU = [mix(rest * 0.52, 0.62, wide) + ride - squint * 0.30 - angry * 0.10, 0.40 - squint * 0.18, slant];
    const openL = [-0.42 + squint * 0.24 + smile * 0.20 - wide * 0.2 + ride * 0.5, -0.36 + squint * 0.32 + smile * 0.42, 0];
    const arch = clamp(smile * 1.8);
    const shut = [mix(-0.20, -0.14, arch), mix(-0.20, 0.34, arch), 0];
    const b = clamp(blink);
    this.u.uUpper.value.set(...openU.map((v, i) => mix(v, shut[i], b)));
    this.u.uLower.value.set(...openL.map((v, i) => mix(v, shut[i], b * b)));
    const x = clamp(lookX, -0.6, 0.6) - this.yaw * 0.75;
    const y = clamp(lookY, -0.45, 0.45);
    this.u.uLook.value.set(Math.sin(x) * Math.cos(y), Math.sin(y), Math.cos(x) * Math.cos(y));
    this.u.uPupil.value = 0.36 + wide * -0.07 + smile * 0.03;
  }
}
