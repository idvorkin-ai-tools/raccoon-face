// From a picture file to the paper a puppet is cut from. Everything happens in canvases in
// this page: nothing here can send, and nothing is stored.
//
// The rule this file exists to keep: a person's photo never becomes a moving photo.
//  - `People` looks for a human face, with a very low bar. If it finds one, or cannot run, the
//    whole picture is redrawn as flat cut paper in a few colours (`cartoon`).
//  - It cannot see a face in full profile, a negative, or half a face. So every other picture is
//    redrawn too, only with more colours and finer shapes, and on every picture the real eyes and
//    mouth are painted over (`heal`) and replaced by paper ones. No path leads round this.
import { clamp, mix } from './sculpt.js';

const canvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
const pen = (c) => c.getContext('2d', { willReadFrequently: true });
const told = (text) => Object.assign(new Error(text), { told: true });

/** A steady random, so the same picture is always cut the same way. */
const dice = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- opening

const LARGEST = 1400;

/** A picture file as a canvas, upright and no bigger than it needs to be. */
export async function open(file) {
  const start = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const heic = /^ftyp(hei|hev|mif1|msf1)/.test(String.fromCharCode(...start.slice(4, 12)));
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    // an <img> turns a phone photo the right way up by itself
    await img.decode();
    const w = img.naturalWidth || 1000; // an SVG may not say
    const h = img.naturalHeight || 1000;
    const k = Math.min(1, LARGEST / Math.max(w, h));
    const vector = file.type === 'image/svg+xml';
    const c = canvas(vector ? (w / Math.max(w, h)) * LARGEST : w * k, vector ? (h / Math.max(w, h)) * LARGEST : h * k);
    if (Math.min(c.width, c.height) < 24) throw told('That picture is too small to cut out.');
    pen(c).drawImage(img, 0, 0, c.width, c.height);
    return c;
  } catch (err) {
    if (err.told) throw err;
    throw told(heic
      ? 'This browser cannot open HEIC photos. Take a screenshot of the photo and use that, or save it as a JPEG.'
      : 'That file did not open as a picture. Try a JPEG or a PNG.');
  } finally {
    URL.revokeObjectURL(img.src);
    img.src = '';
  }
}

// ---------------------------------------------------------------- is it a person?

const SURE = 0.5;
const UNSURE = 0.1; // anything over this counts as a person

/** The bundled face tracker, asked about still pictures. Close it after use: it is big. */
export class People {
  static async load() {
    const p = new People();
    try {
      const [{ FaceLandmarker }, { FILES, MODEL }] = await Promise.all([import('../vendor/mediapipe-0.10.35/vision_bundle.mjs'), import('./tracker.js')]);
      p.model = await FaceLandmarker.createFromOptions(FILES, {
        canvas: canvas(1), // its own choice, an OffscreenCanvas, has no WebGL in some WebKits
        baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1, ...People.bar(UNSURE),
      });
    } catch (err) {
      console.warn('no face finder: every picture is treated as a person', err);
    }
    return p;
  }
  static bar(v) {
    return { minFaceDetectionConfidence: v, minFacePresenceConfidence: v };
  }

  close() {
    this.model?.close();
    this.model = null;
  }

  /** The face in the picture as seen through `view` (a 2D transform into a square of `size`), in picture pixels. */
  through(picture, view, size = 512) {
    const c = canvas(size);
    const x = pen(c);
    x.fillStyle = '#808080';
    x.fillRect(0, 0, size, size);
    x.setTransform(view);
    x.drawImage(picture, 0, 0);
    const points = this.model.detect(c).faceLandmarks?.[0];
    if (!points) return null;
    const back = view.inverse();
    const at = (i) => {
      const p = back.transformPoint(new DOMPoint(points[i].x * size, points[i].y * size));
      return { x: p.x, y: p.y };
    };
    const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    return {
      eyes: [middle(at(33), at(133)), middle(at(362), at(263))],
      mouth: middle(at(13), at(14)),
      eyeWidth: far(at(33), at(133)),
      mouthWidth: far(at(61), at(291)),
    };
  }

  /** First look, before anyone has tapped: any human face. {person, sure, spots} */
  async look(picture) {
    try {
      if (this.model) return await this.search(picture);
    } catch (err) {
      this.broken(err);
    }
    return { person: true, sure: false, spots: null };
  }
  /** A finder that cannot answer has not said "nobody there". */
  broken(err) {
    console.warn('the face finder stopped: this picture is treated as a person', err);
    this.model = null;
  }
  async search(picture) {
    const S = 512;
    const k = S / Math.max(picture.width, picture.height);
    const view = new DOMMatrix().translate(S / 2, S / 2).scale(k).translate(-picture.width / 2, -picture.height / 2);
    const guess = this.through(picture, view, S);
    if (!guess) return { person: false, sure: false, spots: null };
    await this.model.setOptions(People.bar(SURE));
    const spots = this.through(picture, view, S);
    await this.model.setOptions(People.bar(UNSURE));
    if (!spots) return { person: true, sure: false, spots: guess };
    // a "face" lying on its side in an upright picture is a paw or a cushion: let the visitor say where it is
    if (Math.abs(frameOf(spots).turn) > 40) return { person: true, sure: false, spots: null };
    return { person: true, sure: true, spots };
  }

  /** Second look, at the very face that will move: level, and at several distances. */
  isPerson(picture, spots) {
    try {
      return !this.model || this.near(picture, spots);
    } catch (err) {
      this.broken(err);
      return true;
    }
  }
  near(picture, spots) {
    const f = frameOf(spots);
    for (const wide of [2.6, 3.8, 6]) {
      const S = 384;
      const view = new DOMMatrix().translate(S / 2, S * 0.45).scale(S / wide / f.unit).rotate(-f.turn).translate(-f.x, -f.y);
      if (this.through(picture, view, S)) return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------- the face's own frame
// Below here a face has its own coordinates: the middle of the eyes is 0,0, y goes down to the
// mouth, and 1 is the distance between the eyes (or a little more on a long muzzle).

function frameOf({ eyes, mouth }) {
  let [a, b] = eyes;
  const x = (a.x + b.x) / 2;
  const y = (a.y + b.y) / 2;
  // whichever way up the picture is, the mouth is below the eyes
  if ((b.x - a.x) * (mouth.y - y) - (b.y - a.y) * (mouth.x - x) < 0) [a, b] = [b, a];
  const apart = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const turn = Math.atan2(b.y - a.y, b.x - a.x);
  const drop = -(mouth.x - x) * Math.sin(turn) + (mouth.y - y) * Math.cos(turn);
  const aside = (mouth.x - x) * Math.cos(turn) + (mouth.y - y) * Math.sin(turn);
  const unit = Math.max(apart, drop * 0.8);
  return { x, y, unit, turn: (turn * 180) / Math.PI, eye: apart / unit / 2, mouth: { x: clamp(aside / unit, -0.4, 0.4), y: clamp(drop / unit, 0.45, 1.25) } };
}

export const SIZE = 1024; // the paper, in pixels
export const WIDE = 4.7; // and in face units
export const TOP = 2.62; // of them above the eyes
const U = SIZE / WIDE;
const G = 4; // masks are worked out on a grid this much coarser
const N = SIZE / G;

const inside = (points) => {
  // a closed shape in face units, as a grid of 0 and 1
  const c = canvas(N);
  const x = pen(c);
  x.setTransform(U / G, 0, 0, U / G, N / 2, (TOP * U) / G);
  x.beginPath();
  points.forEach(([px, py]) => x.lineTo(px, py));
  x.fill();
  const d = x.getImageData(0, 0, N, N).data;
  return Float32Array.from({ length: N * N }, (_, i) => +(d[i * 4 + 3] > 127));
};
/** What scissors make of an oval: short straight cuts, a little off. */
const snipped = (cx, cy, rx, up, down, roll, cuts = 22) => Array.from({ length: cuts }, (_, i) => {
  const a = ((i + (roll() - 0.5) * 0.5) / cuts) * Math.PI * 2;
  const r = 1 + (roll() - 0.5) * 0.07;
  const s = Math.sin(a);
  return [cx + Math.cos(a) * rx * r, cy + s * (s < 0 ? up : down) * r];
});

function blur(field, r) {
  const out = new Float32Array(field.length);
  let from = field;
  for (const [step, line] of [[1, N], [N, 1]]) {
    const to = step === 1 ? new Float32Array(field.length) : out;
    for (let j = 0; j < N; j++) {
      let sum = 0;
      const at = (i) => (i < 0 || i >= N ? 0 : from[j * line + i * step]);
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < N; i++) {
        to[j * line + i * step] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    from = to;
  }
  return out;
}
/** Everything reachable from `starts` over cells where `ok`. */
function flood(w, h, starts, ok) {
  const seen = new Uint8Array(w * h);
  const todo = starts.filter((i) => ok(i));
  todo.forEach((i) => (seen[i] = 1));
  while (todo.length) {
    const i = todo.pop();
    const x = i % w;
    for (const n of [x > 0 && i - 1, x < w - 1 && i + 1, i - w, i + w]) {
      if (n === false || n < 0 || n >= w * h || seen[n] || !ok(n)) continue;
      seen[n] = 1;
      todo.push(n);
    }
  }
  return seen;
}
const rimOf = (w, h) => [...Array(w).keys()].flatMap((x) => [x, (h - 1) * w + x]).concat([...Array(h).keys()].flatMap((y) => [y * w, y * w + w - 1]));

/** A plain sheet or an empty background round the subject, as a canvas that is opaque where the subject is. Null if there is none. */
function subject(picture) {
  const k = 300 / Math.max(picture.width, picture.height);
  const c = canvas(Math.max(8, picture.width * k), Math.max(8, picture.height * k));
  const x = pen(c);
  x.drawImage(picture, 0, 0, c.width, c.height);
  const image = x.getImageData(0, 0, c.width, c.height);
  const d = image.data;
  const rim = rimOf(c.width, c.height);
  const mid = [0, 1, 2].map((ch) => rim.map((i) => d[i * 4 + ch]).sort((a, b) => a - b)[rim.length >> 1]);
  const empty = (i) => d[i * 4 + 3] < 100;
  const plain = (i) => empty(i) || Math.hypot(d[i * 4] - mid[0], d[i * 4 + 1] - mid[1], d[i * 4 + 2] - mid[2]) < 42;
  if (rim.filter(plain).length < rim.length * 0.8) return null;
  const out = flood(c.width, c.height, rim, plain);
  for (let i = 0; i < out.length; i++) d[i * 4 + 3] = out[i] ? 0 : 255;
  x.putImageData(image, 0, 0);
  return c;
}

/** Average colour of a ring, [r, g, b], or null where there is no picture. */
function ring(d, cx, cy, r, squash = 1) {
  const sum = [0, 0, 0];
  let n = 0;
  for (let a = 0; a < 48; a++) {
    const x = Math.round(SIZE / 2 + (cx + Math.cos((a / 48) * Math.PI * 2) * r) * U);
    const y = Math.round((TOP + cy + Math.sin((a / 48) * Math.PI * 2) * r * squash) * U);
    const i = (y * SIZE + x) * 4;
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || d[i + 3] < 200) continue;
    for (let ch = 0; ch < 3; ch++) sum[ch] += d[i + ch];
    n++;
  }
  return n > 12 ? sum.map((v) => v / n) : null;
}
const apart = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0);

/** How far out the drawn eye goes: the outermost clear change of colour. */
function eyeReach(d, x, y) {
  const steps = [];
  for (let r = 0.06; r < 0.46; r += 0.03) steps.push([r, apart(ring(d, x, y, r), ring(d, x, y, r + 0.05))]);
  const most = Math.max(...steps.map((s) => s[1]));
  return steps.findLast((s) => s[1] > Math.max(14, most * 0.4))?.[0] ?? 0.2;
}
/** Half the width of the drawn mouth: how far the ink goes on along it. */
function mouthReach(d, { x, y }) {
  const skin = ring(d, x, y, 0.36, 0.9);
  let reach = 0.3;
  for (let gap = 0, r = 0.05; r < 0.85 && gap < 3; r += 0.03) {
    let ink = 0;
    for (const side of [-1, 1]) for (let v = -0.3; v <= 0.16; v += 0.02) {
      const i = (Math.round((TOP + y + v) * U) * SIZE + Math.round(SIZE / 2 + (x + side * r) * U)) * 4;
      if (d[i + 3] > 200) ink = Math.max(ink, apart([d[i], d[i + 1], d[i + 2]], skin));
    }
    if (ink > 70) [reach, gap] = [Math.max(reach, r), 0];
    else gap++;
  }
  return reach;
}

/** Paint over an oval with the colours round it, as a skin of soap closes a hole. */
function heal(x, cx, cy, rx, ry, square = 2) {
  const n = 40;
  const pad = 1.35;
  const box = [SIZE / 2 + (cx - rx * pad) * U, (TOP + cy - ry * pad) * U, rx * pad * 2 * U, ry * pad * 2 * U];
  const c = canvas(n);
  const s = pen(c);
  s.imageSmoothingQuality = 'high';
  s.drawImage(x.canvas, ...box, 0, 0, n, n);
  const image = s.getImageData(0, 0, n, n);
  const d = image.data;
  const off = (k) => Math.abs((k + 0.5) / n - 0.5) * 2 * pad;
  const r = (i) => (off(i % n) ** square + off(Math.floor(i / n)) ** square) ** (1 / square);
  const known = [];
  const hole = [];
  for (let i = 0; i < n * n; i++) (r(i) < 1 ? hole : known).push(i);
  const solid = known.filter((i) => d[i * 4 + 3] > 200 && r(i) < 1.25);
  const mean = [0, 1, 2].map((ch) => (solid.length ? solid.reduce((a, i) => a + d[i * 4 + ch], 0) / solid.length : 200));
  const v = Float32Array.from({ length: n * n * 3 }, (_, k) => {
    const i = Math.floor(k / 3);
    return r(i) < 1 || d[i * 4 + 3] <= 200 ? mean[k % 3] : d[i * 4 + (k % 3)];
  });
  for (let pass = 0; pass < 260; pass++) for (const i of hole) for (let ch = 0; ch < 3; ch++) {
    v[i * 3 + ch] = (v[(i - 1) * 3 + ch] + v[(i + 1) * 3 + ch] + v[(i - n) * 3 + ch] + v[(i + n) * 3 + ch]) / 4;
  }
  for (let i = 0; i < n * n; i++) {
    for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = v[i * 3 + ch];
    d[i * 4 + 3] = 255 * clamp((1.12 - r(i)) / 0.12);
  }
  s.putImageData(image, 0, 0);
  x.save();
  x.imageSmoothingQuality = 'high';
  x.globalCompositeOperation = 'source-atop';
  x.drawImage(c, ...box);
  x.restore();
}

const PERSON = { count: 6, soften: 4, rounding: [7, 5, 4, 3], vivid: 1.5 };
const PHOTO = { count: 7, soften: 4, rounding: [5, 4, 3], vivid: 1.3 };
const DRAWING = { count: 12, soften: 2, rounding: [2], vivid: 1.2 }; // a crayon line has to survive
/** Redraw as stacked sheets of coloured paper: `count` flat colours, rounded shapes, a cut edge and a shadow at every step. */
function cartoon(x, { count, soften, rounding, vivid }) {
  const W = SIZE / 2;
  const small = canvas(W);
  const s = pen(small);
  s.imageSmoothingQuality = 'high';
  s.drawImage(x.canvas, 0, 0, W, W);
  const src = s.getImageData(0, 0, W, W).data;
  // more contrast, measured on the face and keeping its middle tone: nobody's skin or fur changes shade
  const lights = [];
  for (let y = Math.floor(W * 0.38); y < W * 0.92; y += 3) for (let px = Math.floor(W * 0.27); px < W * 0.73; px += 3) {
    const i = (y * W + px) * 4;
    if (src[i + 3] > 8) lights.push(src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11);
  }
  lights.sort((a, b) => a - b);
  const [dark, middle, pale] = [0.03, 0.5, 0.97].map((q) => lights[Math.floor(q * (lights.length - 1))] ?? 128);
  const gain = clamp(190 / Math.max(40, pale - dark), 1, 1.6);
  const level = (v) => clamp(middle + (v - middle) * gain, 0, 250);
  // soften first, so skin and hair fall into big shapes
  let col = new Float32Array(W * W * 3);
  for (let i = 0; i < W * W; i++) for (let ch = 0; ch < 3; ch++) col[i * 3 + ch] = src[i * 4 + 3] > 8 ? level(src[i * 4 + ch]) : 238 - ch * 12;
  for (let pass = 0; pass < soften; pass++) for (const step of [1, W]) {
    const to = new Float32Array(col.length);
    const r = 4;
    for (let i = 0; i < W * W; i++) {
      const at = step === 1 ? i % W : Math.floor(i / W);
      for (let ch = 0; ch < 3; ch++) {
        const own = col[i * 3 + ch];
        let sum = 0;
        let n = 0;
        for (let o = -r; o <= r; o += 2) {
          if (at + o < 0 || at + o >= W) continue;
          const v = col[(i + o * step) * 3 + ch];
          const w = 1 / (1 + ((v - own) / 26) ** 2); // keep strong edges
          sum += v * w;
          n += w;
        }
        to[i * 3 + ch] = sum / n;
      }
    }
    col = to;
  }
  // a palette of its own: k-means, started from evenly spaced brightnesses
  const picks = [];
  // most of the colours go to the face, not to the garden behind it
  const onFace = (px, y) => Math.hypot((px / W - 0.5) / 0.24, (y / W - 0.65) / 0.3) < 1;
  for (let y = 5; y < W; y += 5) for (let px = 5; px < W; px += 5) {
    if (src[(y * W + px) * 4 + 3] > 8 && (onFace(px, y) || (px % 15 === 0 && y % 15 === 0))) picks.push((y * W + px) * 3);
  }
  const light = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  const of = (i) => [col[i], col[i + 1], col[i + 2]];
  picks.sort((a, b) => light(of(a)) - light(of(b)));
  let palette = Array.from({ length: count }, (_, i) => of(picks[Math.floor(((i + 0.5) / count) * picks.length)]));
  const nearest = (c) => {
    let best = 0;
    let least = Infinity;
    palette.forEach((p, k) => {
      const e = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
      if (e < least) [best, least] = [k, e];
    });
    return best;
  };
  for (let round = 0; round < 8; round++) {
    const sums = palette.map(() => [0, 0, 0, 0]);
    for (const i of picks) {
      const c = of(i);
      const t = sums[nearest(c)];
      for (let ch = 0; ch < 3; ch++) t[ch] += c[ch];
      t[3]++;
    }
    palette = palette.map((p, k) => (sums[k][3] ? sums[k].slice(0, 3).map((v) => v / sums[k][3]) : p));
  }
  palette = palette.filter((c, k) => !palette.some((o, j) => j < k && apart(o, c) < 20)); // two near-equal sheets only make noise
  palette.sort((a, b) => light(b) - light(a)); // dark sheets lie on top of light ones
  let label = new Uint8Array(W * W);
  for (let i = 0; i < W * W; i++) label[i] = nearest(of(i * 3));
  // round the shapes off: each cell takes the commonest colour round it
  for (const r of rounding) {
    const to = label.slice();
    for (let y = r; y < W - r; y++) for (let px = r; px < W - r; px++) {
      const votes = new Uint8Array(count);
      for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) votes[label[(y + dy) * W + px + dx]]++;
      let best = 0;
      for (let k = 1; k < palette.length; k++) if (votes[k] > votes[best]) best = k;
      to[y * W + px] = best;
    }
    label = to;
  }
  // brighter than life, like a pack of craft paper
  const inks = palette.map((c) => {
    const l = light(c);
    return c.map((v) => clamp((l + (v - l) * vivid) / 255) * 255);
  });
  const image = x.getImageData(0, 0, SIZE, SIZE);
  const d = image.data;
  const sheet = (px, y) => {
    // the edge between two labels, without stairs
    const fx = clamp(px / 2 - 0.25, 0, W - 1.01);
    const fy = clamp(y / 2 - 0.25, 0, W - 1.01);
    const i = Math.floor(fy) * W + Math.floor(fx);
    const a = label[i], b = label[i + 1], c = label[i + W], e = label[i + W + 1];
    if (a === b && a === c && a === e) return a;
    const u = fx % 1, v = fy % 1;
    const w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
    const all = [a, b, c, e];
    let best = a, most = 0;
    for (const k of all) {
      const n = all.reduce((sum, o, j) => sum + (o === k ? w[j] : 0), 0);
      if (n > most) [best, most] = [k, n];
    }
    return best;
  };
  const on = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < on.length; i++) on[i] = sheet(i % SIZE, Math.floor(i / SIZE));
  const at = (px, y) => on[clamp(y, 0, SIZE - 1) * SIZE + clamp(px, 0, SIZE - 1)];
  for (let y = 0; y < SIZE; y++) for (let px = 0; px < SIZE; px++) {
    const i = y * SIZE + px;
    const k = on[i];
    // the lamp is up and to the right: higher sheets throw a shadow down and to the left
    let lit = 1;
    if (at(px + 3, y - 4) > k) lit = 0.72;
    else if (at(px + 6, y - 8) > k) lit = 0.86;
    const rim = at(px + 1, y - 2) < k || at(px + 2, y - 1) < k ? 0.38 : 0;
    for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = mix(inks[k][ch] * lit, 250 - ch * 8, rim);
  }
  x.putImageData(image, 0, 0);
}

/** Tooth and fibres. */
function grain(x, roll, strength = 13) {
  const image = x.getImageData(0, 0, SIZE, SIZE);
  const d = image.data;
  const coarse = Float32Array.from({ length: 256 * 256 }, () => roll() - 0.5);
  for (let i = 0; i < d.length; i += 4) {
    const p = i / 4;
    const n = coarse[((p >> 2) & 255) + (((p >> 12) & 255) << 8)] + (roll() - 0.5) * 0.9;
    for (let ch = 0; ch < 3; ch++) d[i + ch] += n * strength;
  }
  x.putImageData(image, 0, 0);
}

const CREAM = '#f8f0df';
/** `art` cut to a shape, on a slightly bigger piece of cream paper. */
function cutOut(art, field, line, rim) {
  const g = canvas(N);
  const gx = pen(g);
  const small = gx.createImageData(N, N);
  field.forEach((v, i) => (small.data[i * 4 + 3] = clamp(v) * 255));
  gx.putImageData(small, 0, 0);
  const c = canvas(SIZE);
  const x = pen(c);
  const shape = (over) => {
    const m = canvas(SIZE);
    const mx = pen(m);
    mx.imageSmoothingQuality = 'high';
    mx.drawImage(g, 0, 0, SIZE, SIZE);
    const im = mx.getImageData(0, 0, SIZE, SIZE);
    for (let i = 3; i < im.data.length; i += 4) im.data[i] = clamp((im.data[i] / 255 - over) * 14 + 0.5) * 255;
    mx.putImageData(im, 0, 0);
    return m;
  };
  const inner = shape(line);
  const ix = pen(inner);
  ix.globalCompositeOperation = 'source-in';
  ix.fillStyle = CREAM;
  ix.fillRect(0, 0, SIZE, SIZE);
  ix.globalCompositeOperation = 'source-atop';
  ix.drawImage(art, 0, 0);
  x.drawImage(shape(rim), 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = CREAM;
  x.fillRect(0, 0, SIZE, SIZE);
  x.globalCompositeOperation = 'source-over';
  x.drawImage(inner, 0, 0);
  return c;
}

/**
 * Cut a picture up. `spots` are {eyes: [a, b], mouth} in picture pixels, with `eyeWidth` and
 * `mouthWidth` if the face tracker measured them. Returns what paper.js builds with.
 */
export function cut(picture, spots, person) {
  const f = frameOf(spots);
  const roll = dice(7);
  const view = new DOMMatrix().translate(SIZE / 2, TOP * U).scale(U / f.unit).rotate(-f.turn).translate(-f.x, -f.y);
  const place = (c, size = SIZE) => {
    const out = canvas(size);
    const x = pen(out);
    x.imageSmoothingQuality = 'high';
    x.setTransform(new DOMMatrix().scale(size / SIZE).multiply(view));
    x.drawImage(c, 0, 0, picture.width, picture.height);
    x.setTransform(1, 0, 0, 1, 0, 0);
    return x;
  };

  // the outline: the subject's own if it stands on a plain sheet, else an oval cut with scissors
  const oval = inside(snipped(0, 0, 2.05, 2.3, f.mouth.y + 0.85, roll));
  const solid = (c) => {
    const d = place(c, N).getImageData(0, 0, N, N).data;
    return Float32Array.from(oval, (v, i) => v * +(d[i * 4 + 3] > 127));
  };
  const cell = (x, y) => Math.round((TOP + y) * (U / G)) * N + Math.round(N / 2 + x * (U / G));
  const marks = [cell(-f.eye, 0), cell(f.eye, 0), cell(f.mouth.x, f.mouth.y)];
  let shape = solid(picture);
  const own = subject(picture);
  if (own) {
    const near = blur(solid(own), 2);
    const whole = flood(N, N, marks, (i) => near[i] > 0.12);
    if (marks.every((m) => whole[m])) {
      const outside = flood(N, N, rimOf(N, N), (i) => !whole[i]);
      shape = Float32Array.from(outside, (v) => 1 - v);
    }
  }
  const soft = blur(blur(shape, 2), 2);

  // the art: real eyes and mouth painted out, and a person redrawn in flat paper
  const art = place(picture);
  const d = art.getImageData(0, 0, SIZE, SIZE).data;
  const reach = [-f.eye, f.eye].map((x) => (spots.eyeWidth ? (spots.eyeWidth / f.unit) * 0.62 : eyeReach(d, x, 0)));
  const wide = clamp(spots.mouthWidth ? (spots.mouthWidth / f.unit) * 0.5 : mouthReach(d, f.mouth), 0.3, 0.85);
  const eye = clamp(Math.max(...reach) * 1.2, 0.34, Math.min(0.44, f.eye * 0.9));
  const up = person ? 0.16 : 0; // a person's brows go too
  for (const [i, side] of [-1, 1].entries()) heal(art, side * f.eye, -up, Math.max(reach[i] + 0.09, person ? 0.42 : 0), Math.max(reach[i] + 0.09, person ? 0.42 : 0));
  heal(art, f.mouth.x, f.mouth.y - 0.04, wide + 0.1, person ? 0.27 : own ? 0.3 : 0.19, 4); // on an animal the nose is close by
  cartoon(art, person ? PERSON : own ? DRAWING : PHOTO);
  const flat = art.getImageData(0, 0, SIZE, SIZE).data;
  const paint = (x, y) => ring(flat, x, y, 0.13) ?? [200, 180, 150];
  grain(art, roll, person ? 11 : 16);

  const plate = inside(snipped(f.mouth.x * 0.5, f.mouth.y * 0.45, f.eye + 0.72, f.mouth.y * 0.45 + 0.78, f.mouth.y * 0.55 + 0.56, roll, 18));
  const inner = blur(shape, 5);
  const raised = blur(blur(Float32Array.from(plate, (v, i) => v * +(inner[i] > 0.93)), 1), 1);
  let [left, right, top, bottom] = [N, 0, N, 0];
  soft.forEach((v, i) => {
    if (v < 0.3) return;
    left = Math.min(left, i % N);
    right = Math.max(right, i % N);
    top = Math.min(top, Math.floor(i / N));
    bottom = Math.max(bottom, Math.floor(i / N));
  });
  const units = (v) => (v * G) / U;
  return {
    person,
    eye: { x: f.eye, r: eye },
    mouth: { ...f.mouth, w: clamp(wide, 0.44, 0.66) },
    box: { left: units(left) - WIDE / 2, right: units(right) - WIDE / 2, top: units(top) - TOP, bottom: units(bottom) - TOP },
    skin: [paint(-f.eye, 0.46), paint(f.eye, 0.46)], // lids match the cheeks: the eyes may have been dark glasses
    chin: paint(f.mouth.x, f.mouth.y),
    art: art.canvas,
    card: cutOut(art.canvas, soft, 0.62, 0.22),
    plate: cutOut(art.canvas, raised, 0.6, 0.25),
  };
}
