// The plain head: Google's GNM v4 face (tools/build_mask.py cuts it down), moved
// straight by the tracker's numbers, as in the demo that started this.
import * as T from './three.js';
import { NAMES } from './motion.js';
import { clamp } from './sculpt.js';

const AT = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const SCALE = 14.5;
const MIDDLE = [0, 0.268, 0.075];

// GNM shape -> [face number, gain]. {S} is Left or Right, and _l or _r.
const PAIRS = {
  brow_lowerer: [['browDown{S}', 0.9]],
  cheek_puff: [['cheekPuff', 1]],
  cheek_raiser: [['cheekSquint{S}', 1], ['mouthSmile{S}', 0.35]],
  dimpler: [['mouthDimple{S}', 1]],
  inner_brow_raiser: [['browInnerUp', 1]],
  lid_tightener: [['eyeSquint{S}', 0.7]],
  lip_corner_depressor: [['mouthFrown{S}', 1]],
  lip_corner_puller: [['mouthSmile{S}', 1]],
  lip_pressor: [['mouthPress{S}', 0.8]],
  lip_pucker: [['mouthPucker', 0.8]],
  lip_stretcher: [['mouthStretch{S}', 0.9]],
  lower_lip_depressor: [['mouthLowerDown{S}', 1]],
  nose_wrinkler: [['noseSneer{S}', 1]],
  outer_brow_raiser: [['browOuterUp{S}', 1]],
  upper_lid_raiser: [['eyeWide{S}', 1.5]],
  upper_lip_raiser: [['mouthUpperUp{S}', 1]],
};
const SINGLES = {
  chin_raiser_b: ['mouthShrugLower', 0.8], chin_raiser_t: ['mouthShrugUpper', 0.8], jaw_drop: ['jawOpen', 1], jaw_thrust: ['jawForward', 1],
  lip_funneler_lb: ['mouthFunnel', 1], lip_funneler_lt: ['mouthFunnel', 1], lip_funneler_rb: ['mouthFunnel', 1], lip_funneler_rt: ['mouthFunnel', 1],
  lip_suck_lb: ['mouthRollLower', 0.7], lip_suck_rb: ['mouthRollLower', 0.7], lip_suck_lt: ['mouthRollUpper', 0.7], lip_suck_rt: ['mouthRollUpper', 0.7],
};

export class Mask {
  static async load() {
    const r = await fetch(new URL('../models/mask.bin', import.meta.url));
    if (!r.ok) throw new Error(`mask.bin: ${r.status}`);
    return new Mask(await r.arrayBuffer());
  }

  constructor(buffer) {
    const headLength = new DataView(buffer).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headLength)));
    const kinds = { float32: Float32Array, int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array };
    let at = 4 + headLength;
    const data = {};
    for (const { name, type, shape } of head.arrays) {
      const n = shape.reduce((a, b) => a * b, 1);
      data[name] = new kinds[type](buffer, at, n);
      at += Math.ceil(data[name].byteLength / 4) * 4;
    }
    Object.assign(this, data, { names: head.names, scales: head.scales, centers: head.eyes });
    this.at = Object.fromEntries(head.names.map((n, i) => [n, i]));
    this.weights = new Float32Array(head.names.length);

    const n = this.part.length;
    const colors = { hockey_mask: '#c9ced3', mouth_sock: '#3a1512', gums: '#a8524e', teeth: '#efe9dc', tongue: '#b8545a', scleras: '#e8e6e1', irises: '#5b6b55', pupils: '#0a0a0a' };
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const name = head.parts[this.part[i]];
      const c = new T.Color(colors[name]);
      if (name === 'hockey_mask') {
        // brows: a dark arc over each eye
        const x = Math.abs(this.position[i * 3]);
        const arc = 0.3215 + 0.0055 * Math.sin(clamp((x - 0.012) / 0.044) * Math.PI) - 0.06 * Math.max(0, x - 0.045);
        const w = Math.exp(-(((this.position[i * 3 + 1] - arc) / 0.0036) ** 2)) * (x > 0.010 && x < 0.058 ? 1 : 0);
        c.lerp(new T.Color('#33302f'), 0.85 * w);
      }
      c.toArray(col, i * 3);
    }
    this.geo = new T.BufferGeometry();
    this.geo.setAttribute('position', new T.BufferAttribute(new Float32Array(this.position), 3).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('color', new T.BufferAttribute(col, 3));
    this.geo.setIndex(new T.BufferAttribute(this.triangles, 1));
    this.geo.computeVertexNormals();
    const clay = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, envMapIntensity: 0.6, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const face = new T.Mesh(this.geo, clay);
    face.castShadow = face.receiveShadow = true;
    const grid = new T.BufferGeometry();
    grid.setAttribute('position', this.geo.attributes.position);
    grid.setIndex(new T.BufferAttribute(this.edges, 1));
    const lines = new T.LineSegments(grid, new T.LineBasicMaterial({ color: '#20262c', transparent: true, opacity: 0.16 }));
    face.frustumCulled = lines.frustumCulled = false;

    this.head = new T.Group();
    this.head.add(face, lines);
    this.head.scale.setScalar(SCALE);
    this.head.position.set(...MIDDLE.map((v) => -v * SCALE));
    this.pivot = new T.Group();
    this.pivot.add(this.head);
    this.root = new T.Group();
    this.root.add(this.pivot);
  }

  setShells() {}

  /** `values` are the 52 numbers, resting face removed; `c` adds the idle life and the head. */
  update(c, dt, { values, mirror, presence }) {
    this.weigh(c, { values, mirror, presence });
    this.bend();
    this.turnEyes(c.lookX * 0.6, c.lookY * 0.45);
    this.done();
    this.pivot.rotation.copy(c.head);
    this.pivot.position.set(c.move.x, c.move.y, c.move.z);
  }

  /** One of GNM's own expressions, by hand: {shape name: 0..1}. No tracker involved. */
  hold(shapes) {
    this.weights.fill(0);
    for (const [name, v] of Object.entries(shapes)) this.weights[this.at[name]] = v;
    this.bend();
    this.done();
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.position.set(0, 0, 0);
  }

  done() {
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  /** How much of each of GNM's shapes the numbers ask for. */
  weigh(c, { values, mirror, presence }) {
    const w = this.weights.fill(0);
    const get = (n) => (values ? values[AT[n]] * presence : 0);
    const put = (name, v) => (w[this.at[name]] = clamp(v));
    // On screen +x is the model's own left. A mirror puts the person's right there.
    const across = mirror ? { l: 'Right', r: 'Left' } : { l: 'Left', r: 'Right' };
    for (const [own, S] of Object.entries(across)) {
      const i = own === 'l' ? 1 : 0;
      for (const [shape, from] of Object.entries(PAIRS)) {
        put(`${shape}_${own}`, from.reduce((sum, [n, gain]) => sum + get(n.replace('{S}', S)) * gain, 0));
      }
      put(`eyes_closed_${own}`, c.blink[i]);
      w[this.at[`lid_tightener_${own}`]] *= 1 - c.blink[i];
      put(`eyes_look_down_${own}`, -c.lookY * 1.6);
      put(`eyes_look_up_${own}`, c.lookY * 1.6);
      put(`eyes_look_left_${own}`, c.lookX * 1.5);
      put(`eyes_look_right_${own}`, -c.lookX * 1.5);
    }
    for (const [shape, [n, gain]] of Object.entries(SINGLES)) put(shape, get(n) * gain);
    if (!values || presence < 0.5) for (const o of ['l', 'r']) w[this.at[`lip_corner_puller_${o}`]] = Math.max(w[this.at[`lip_corner_puller_${o}`]], c.smile[0] * 0.6);
    const [toLeft, toRight] = mirror ? ['mouthRight', 'mouthLeft'] : ['mouthLeft', 'mouthRight'];
    put('mouth_left', get(toLeft));
    put('mouth_right', get(toRight));
    return w;
  }

  bend() {
    const out = this.geo.attributes.position.array;
    out.set(this.position);
    const n = out.length;
    for (let s = 0; s < this.weights.length; s++) {
      if (this.weights[s] < 0.004) continue;
      const k = this.weights[s] * this.scales[s];
      for (let i = 0, o = s * n; i < n; i++, o++) out[i] += this.shapes[o] * k;
    }
  }

  turnEyes(x, y) {
    const out = this.geo.attributes.position.array;
    const m = new T.Matrix4().makeRotationFromEuler(new T.Euler(-y, x, 0, 'YXZ'));
    const p = new T.Vector3();
    for (let i = 0; i < this.eye.length; i++) {
      if (!this.eye[i]) continue;
      const c = this.centers[this.eye[i] - 1];
      p.set(this.position[i * 3] - c[0], this.position[i * 3 + 1] - c[1], this.position[i * 3 + 2] - c[2]).applyMatrix4(m);
      out[i * 3] = p.x + c[0];
      out[i * 3 + 1] = p.y + c[1];
      out[i * 3 + 2] = p.z + c[2];
    }
  }
}
