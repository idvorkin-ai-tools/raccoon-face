// From a tracked face to a puppet's controls: neutral, smoothing, mirroring,
// and the small life of its own a puppet has when nobody is there.
import { Euler, Quaternion } from './three.js';
import { clamp, mix, step } from './sculpt.js';

/** The 52 numbers, in the order MediaPipe's face model gives them. Left and
 * right are the person's own. A recording stores them in this order. */
export const NAMES = [
  '_neutral', 'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff',
  'cheekSquintLeft', 'cheekSquintRight', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight',
  'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight',
  'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft',
  'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight',
  'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight',
  'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight', 'noseSneerLeft', 'noseSneerRight',
];
const AT = Object.fromEntries(NAMES.map((n, i) => [n, i]));

/** What a puppet understands. Pairs are [left of the screen, right of the screen]. */
export const controls = () => ({
  blink: [0, 0], squint: [0, 0], wide: [0, 0], cheek: [0, 0], browUp: [0, 0], browDown: [0, 0], smile: [0, 0], frown: [0, 0],
  sneer: [0, 0], puff: [0, 0], browInner: 0, jaw: 0, pucker: 0, stretch: 0, upperUp: 0, lowerDown: 0, press: 0, mouthX: 0,
  tongue: 0, lookX: 0, lookY: 0, head: new Euler(0, 0, 0, 'YXZ'), move: { x: 0, y: 0, z: 0 },
});

/** The One Euro filter: steady when still, quick when moving. */
class OneEuro {
  constructor(steady, eager) {
    Object.assign(this, { steady, eager, x: null, dx: 0 });
  }
  to(v, dt) {
    if (this.x === null) return (this.x = v);
    const a = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    this.dx += ((v - this.x) / dt - this.dx) * a(1);
    this.x += (v - this.x) * a(this.steady + this.eager * Math.abs(this.dx));
    return this.x;
  }
}
const QUICK = new Set(['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen']);

/** Faces at rest do not read zero, and everyone's zero differs. The first second
 * with a face sets it; the caps stop a smile held at the start from becoming "nothing". */
const NEUTRAL_FRAMES = 24;
const NEUTRAL_CAP = 0.35;

export class Motion {
  constructor() {
    this.mirror = true;
    this.reset();
  }

  /** Forget the resting face: the next second sets it again. */
  reset() {
    this.neutral = new Float32Array(NAMES.length);
    this.warmup = [];
    this.restHead = null;
    this.filters = NAMES.map((n) => (QUICK.has(n) ? new OneEuro(4, 12) : new OneEuro(1.6, 6)));
    this.headFilters = Array.from({ length: 6 }, (_, i) => new OneEuro(1.4, i < 3 ? 3 : 0.12));
    this.lastT = null;
    this.goal = controls();
    this.values = NAMES.map(() => 0);
  }

  /** Play a take back exactly as it looked live: its own resting face, no learning. */
  prepare(take) {
    this.reset();
    this.neutral = Float32Array.from(take.neutral);
    this.warmup = take.frames.slice(0, NEUTRAL_FRAMES);
    this.restHead = this.middleOf('p', 3);
    this.warmup = null;
  }

  /** One tracked frame: {t ms, b 52 numbers, q head quaternion, p head position in cm}. */
  feed(f) {
    const dt = this.lastT === null ? 1 / 30 : clamp((f.t - this.lastT) / 1000, 0.004, 0.2);
    this.lastT = f.t;
    if (this.warmup) {
      this.warmup.push(f);
      this.learnRest();
      if (this.warmup.length >= NEUTRAL_FRAMES) this.warmup = null;
    }
    const v = this.filters.map((flt, i) => {
      const n = this.neutral[i];
      return clamp((flt.to(f.b[i], dt) - n) / (1 - n));
    });
    this.values = v;
    this.toControls(v, f, dt);
  }

  /** The median of each number over the frames being learned from. */
  middleOf(key, count) {
    return Array.from({ length: count }, (_, i) => this.warmup.map((w) => w[key][i]).sort((a, b) => a - b)[this.warmup.length >> 1]);
  }

  learnRest() {
    this.neutral = Float32Array.from(this.middleOf('b', NAMES.length), (v, i) => (NAMES[i].startsWith('eyeLook') ? 0 : Math.min(v, NAMES[i].startsWith('eyeBlink') ? 0.2 : NEUTRAL_CAP)));
    this.restHead = this.middleOf('p', 3);
  }

  toControls(v, f, dt) {
    const g = this.goal;
    const get = (n) => v[AT[n]];
    // screen side 0 is the person's own left when mirrored, like a mirror
    const names = this.mirror ? ['Left', 'Right'] : ['Right', 'Left'];
    const flip = this.mirror ? -1 : 1;

    const down = (get('eyeLookDownLeft') + get('eyeLookDownRight')) / 2;
    let shut = names.map((s) => clamp(get(`eyeBlink${s}`) - 0.25 * down));
    // The tracker lets one closing eye drag the other along. Pull a wink apart.
    // Looking down also lowers one lid more than the other, and that is no wink.
    const gap = Math.abs(shut[0] - shut[1]) * (1 - step(0.3, 0.5, down));
    const lower = shut[0] < shut[1] ? 0 : 1;
    shut[lower] *= 1 - 0.9 * step(0.12, 0.35, gap);
    shut = shut.map((b, i) => Math.max(step(0.2, 0.45, b), i === lower ? 0 : step(0.18, 0.38, gap)));
    // and with the eyes down both lids go together: that is a blink
    shut[lower] = Math.max(shut[lower], shut[1 - lower] * 0.95 * step(0.3, 0.5, down));

    const up = (get('eyeLookUpLeft') + get('eyeLookUpRight')) / 2;
    // to the person's own left: left eye out, right eye in
    const toLeft = (get('eyeLookOutLeft') + get('eyeLookInRight') - get('eyeLookInLeft') - get('eyeLookOutRight')) / 2;
    // their left is the left of a mirror, and the right of a window
    g.lookX = clamp(toLeft * flip * 0.95, -0.6, 0.6);
    g.lookY = clamp((up * 1.55 - down) * 0.8, -0.45, 0.45);

    names.forEach((s, i) => {
      g.smile[i] = clamp(get(`mouthSmile${s}`) * 1.25 + get(`mouthDimple${s}`) * 0.4);
      // smiling eyes read as half a blink; only a real one or a wink should shut them
      const grin = g.smile[i] * (1 - step(0.15, 0.3, gap));
      g.blink[i] = shut[i] * (1 - 0.8 * grin * (1 - step(0.45, 0.65, get(`eyeBlink${s}`))));
      g.frown[i] = clamp(get(`mouthFrown${s}`) * 1.9 + get('mouthShrugLower') * 0.35) * (1 - g.smile[i]);
      // a grin already lifts the lower lid: leave some eye to see
      g.squint[i] = clamp(get(`eyeSquint${s}`) * 1.35 - 0.12) * (1 - shut[i]) * (1 - 0.7 * g.smile[i]);
      g.wide[i] = clamp(get(`eyeWide${s}`) * 2.6);
      g.cheek[i] = clamp(get(`cheekSquint${s}`) * 2 + g.smile[i] * 0.3);
      g.browUp[i] = clamp(get(`browOuterUp${s}`) * 1.3 + get('browInnerUp') * 0.55);
      g.browDown[i] = clamp(get(`browDown${s}`) * 1.4) * (1 - 0.75 * g.smile[i]);
      g.sneer[i] = clamp(get(`noseSneer${s}`) * 3 + get(`mouthUpperUp${s}`) * 0.5);
      g.puff[i] = clamp(get('cheekPuff') * 2.2);
    });
    const outer = (get('browOuterUpLeft') + get('browOuterUpRight')) / 2;
    g.browInner = clamp((get('browInnerUp') - outer) * 1.1);
    // a toothy grin barely moves the jaw, so a smile opens it further
    g.jaw = clamp(get('jawOpen') * (1.45 + 1.4 * Math.min(...g.smile)) - 0.03);
    g.pucker = clamp(Math.max(get('mouthPucker') * 1.1, get('mouthFunnel') * 1.5) - 0.08) * (1 - 0.6 * Math.max(...g.smile));
    g.stretch = (get('mouthStretchLeft') + get('mouthStretchRight')) / 2;
    g.upperUp = (get('mouthUpperUpLeft') + get('mouthUpperUpRight')) / 2;
    g.lowerDown = (get('mouthLowerDownLeft') + get('mouthLowerDownRight')) / 2;
    g.press = clamp((get('mouthPressLeft') + get('mouthPressRight')) / 2 + get('mouthRollLower') * 0.5);
    g.mouthX = clamp((get('mouthLeft') - get('mouthRight')) * flip * 2.2 + (get('jawLeft') - get('jawRight')) * flip, -1, 1);
    // No tracker number says "tongue out"; a very wide mouth lets it loll.
    g.tongue = step(0.75, 1, g.jaw);

    // The head: turn and tilt as they are, a nod eased so a phone held low still looks level.
    const q = new Quaternion(f.q[0], f.q[1] * (this.mirror ? -1 : 1), f.q[2] * (this.mirror ? -1 : 1), f.q[3]);
    const e = new Euler().setFromQuaternion(q, 'YXZ');
    const h = this.headFilters;
    g.head.set(clamp(h[0].to(e.x, dt), -0.6, 0.6), clamp(h[1].to(e.y, dt), -0.95, 0.95), clamp(h[2].to(e.z, dt), -0.7, 0.7));
    const m = f.p.map((p, i) => h[3 + i].to(p - this.restHead[i], dt));
    g.move.x = clamp(m[0] * (this.mirror ? -1 : 1) * 0.035, -0.3, 0.3);
    g.move.y = clamp(m[1] * 0.03, -0.2, 0.2);
    g.move.z = clamp(m[2] * 0.025, -0.5, 0.7);
  }
}

/** Alone, the raccoon breathes, blinks and looks round the room. */
export class Idle {
  constructor() {
    this.c = controls();
    this.t = 0;
    this.blinkAt = 1.5;
    this.lookAt = 0;
    this.look = { x: 0, y: 0 };
  }
  tick(dt) {
    this.t += dt;
    const { c, t } = this;
    if (t > this.blinkAt + 0.22) this.blinkAt = t + (Math.random() < 0.15 ? 0.1 : 1.8 + Math.random() * 3.5);
    const b = t > this.blinkAt ? Math.sin(clamp((t - this.blinkAt) / 0.22) * Math.PI) ** 0.7 : 0;
    c.blink[0] = c.blink[1] = clamp(b * 1.15);
    if (t > this.lookAt) {
      this.lookAt = t + 1.4 + Math.random() * 2.8;
      const away = Math.random() < 0.6;
      this.look = { x: away ? (Math.random() - 0.5) * 1.1 : 0, y: away ? (Math.random() - 0.4) * 0.4 : 0 };
    }
    const ease = 1 - Math.exp(-dt * 14);
    c.lookX = mix(c.lookX, this.look.x, ease);
    c.lookY = mix(c.lookY, this.look.y, ease);
    const slow = 1 - Math.exp(-dt * 2.2);
    c.head.y = mix(c.head.y, this.look.x * 0.45, slow);
    c.head.x = mix(c.head.x, -this.look.y * 0.35, slow);
    c.head.z = 0.04 * Math.sin(t * 0.5);
    c.smile[0] = c.smile[1] = 0.22 + 0.1 * Math.sin(t * 0.37);
    c.browUp[0] = c.browUp[1] = clamp(0.15 * Math.sin(t * 0.61) + this.look.y * 0.4, 0, 0.3);
    return c;
  }
}

/** Move `now` towards `goal`; blinks move fastest. */
export function chase(now, goal, dt) {
  const k = 1 - Math.exp(-dt / 0.035);
  const quick = 1 - Math.exp(-dt / 0.014);
  for (const [n, v] of Object.entries(goal)) {
    if (n === 'head') {
      now.head.set(mix(now.head.x, v.x, k), mix(now.head.y, v.y, k), mix(now.head.z, v.z, k));
    } else if (n === 'move') {
      for (const a of ['x', 'y', 'z']) now.move[a] = mix(now.move[a], v[a], k);
    } else if (Array.isArray(v)) {
      const r = n === 'blink' ? quick : k;
      v.forEach((x, i) => (now[n][i] = mix(now[n][i], x, r)));
    } else now[n] = mix(now[n], v, k);
  }
}

/** A blend of two sets of controls, into `out`. */
export function between(a, b, t, out) {
  for (const n of Object.keys(out)) {
    if (n === 'head') out.head.set(mix(a.head.x, b.head.x, t), mix(a.head.y, b.head.y, t), mix(a.head.z, b.head.z, t));
    else if (n === 'move') for (const k of ['x', 'y', 'z']) out.move[k] = mix(a.move[k], b.move[k], t);
    else if (Array.isArray(out[n])) out[n].forEach((_, i) => (out[n][i] = mix(a[n][i], b[n][i], t)));
    else out[n] = mix(a[n], b[n], t);
  }
  return out;
}
