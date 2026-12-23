// The two raccoons: one skull, one set of shape keys, two wardrobes.
// Axes: x to the right of the screen, y up, z towards the viewer. The head is
// about 2.5 wide. Pairs are always [left of the screen, right of the screen].
import * as T from './three.js';
import { addShapes, blend, bump, clamp, dress, ellipsoid, mix, step, stick, taper, wrap } from './sculpt.js';
import { fur } from './fur.js';
import { Eye } from './eyes.js';

const C = (hex) => new T.Color(hex);
const EYE = { x: 0.455, y: 0.05, z: 0.64, r: 0.375 };
const MOUTH_Y = -0.50;
const NOSE = [0, -0.245, 1.17];

// ---------------------------------------------------------------- the head

function skull(beard) {
  const both = (make) => [make(-1), make(1)];
  const parts = [
    [ellipsoid([0, 0.12, 0], [1.10, 0.92, 0.90]), 0],
    ...both((s) => [ellipsoid([s * 0.66, -0.32, 0.20], [0.56, 0.42, 0.56]), 0.3]),
    ...both((s) => [ellipsoid([s * 1.10, -0.30, 0.02], [0.27, 0.115, 0.20], s * -0.32), 0.12]),
    ...both((s) => [ellipsoid([s * 0.99, -0.52, 0.04], [0.24, 0.10, 0.20], s * -0.12), 0.12]),
    [ellipsoid([0, -0.40, 0.74], [0.40, 0.29, 0.38]), 0.22],
    [ellipsoid([0, -0.14, 0.86], [0.15, 0.24, 0.22]), 0.2],
    [ellipsoid([0, -0.66, 0.48], [0.44, 0.24, 0.40]), 0.25],
  ];
  if (beard) {
    parts.push([ellipsoid([0, -0.80, 0.46], [0.66, 0.38, 0.42]), 0.2]);
    parts.push([ellipsoid([0, -1.10, 0.48], [0.38, 0.32, 0.30]), 0.25]);
    for (const s of [-1, 1]) parts.push([ellipsoid([s * 0.66, -0.52, 0.36], [0.24, 0.34, 0.36], s * -0.3), 0.15]);
  }
  return blend(parts);
}

// Every shape key is "how far does this point move when the control is at 1".
const SIDES = { L: -1, R: 1 };
function headShapes() {
  const shapes = {
    jaw: (p) => {
      const front = step(-0.1, 0.45, p[2]);
      const below = step(MOUTH_Y + 0.05, MOUTH_Y - 0.13, p[1]);
      const mid = 1 - 0.55 * step(0.45, 1.0, Math.abs(p[0]));
      const w = front * below * mid;
      return [0, -0.36 * w, -0.09 * w];
    },
    pucker: (p) => {
      const w = bump(p, [0, MOUTH_Y, 1.0], [0.42, 0.3, 0.5]);
      return [-p[0] * 0.34 * w, 0, 0.13 * w];
    },
    shift: (p) => [0.13 * bump(p, [0, MOUTH_Y, 0.95], [0.42, 0.34, 0.6]), 0, 0],
  };
  for (const [n, s] of Object.entries(SIDES)) {
    const own = (p) => step(-0.12, 0.12, p[0] * s);
    shapes[`smile${n}`] = (p) => {
      const cheek = bump(p, [s * 0.52, -0.36, 0.82], [0.30, 0.24, 0.45]);
      const corner = bump(p, [s * 0.32, MOUTH_Y, 0.95], [0.22, 0.2, 0.4]) * own(p);
      return [s * (0.05 * cheek + 0.09 * corner), 0.13 * cheek + 0.05 * corner, 0.12 * cheek - 0.03 * corner];
    };
    shapes[`frown${n}`] = (p) => {
      const w = bump(p, [s * 0.36, MOUTH_Y - 0.06, 0.9], [0.26, 0.24, 0.4]) * own(p);
      return [s * 0.02 * w, -0.10 * w, 0.02 * w];
    };
    shapes[`puff${n}`] = (p) => {
      const w = bump(p, [s * 0.58, -0.50, 0.70], [0.38, 0.27, 0.55]);
      return [s * 0.33 * w, 0, 0.32 * w];
    };
    shapes[`browUp${n}`] = (p) => {
      const w = bump(p, [s * 0.46, 0.52, 0.75], [0.36, 0.26, 0.5]);
      return [0, 0.09 * w, 0.05 * w];
    };
    shapes[`browDown${n}`] = (p) => {
      const w = bump(p, [s * 0.36, 0.44, 0.82], [0.32, 0.17, 0.4]);
      return [-s * 0.04 * w, -0.10 * w, 0.11 * w];
    };
    shapes[`sneer${n}`] = (p) => {
      const w = bump(p, [s * 0.17, -0.27, 1.05], [0.17, 0.17, 0.3]);
      return [0, 0.08 * w, 0.05 * w];
    };
  }
  return shapes;
}

/** Paint the face as seen from the front. Returns [colour, fur length]. */
function facePaint(look) {
  const c = Object.fromEntries(Object.entries(look.coat).map(([k, v]) => [k, C(v)]));
  const beard = look.beard && C(look.beard);
  const mask1 = ellipsoid([0.47, 0.03, 0], [0.45, 0.42, 1], -0.25);
  const mask2 = ellipsoid([0.88, -0.20, 0], [0.34, 0.17, 1], -0.62);
  const out = new T.Color();
  return (x, y) => {
    const ax = Math.abs(x);
    // the outline of the mask wobbles, as fur does
    const wob = 0.018 * Math.sin(x * 23 + y * 9) + 0.014 * Math.sin(y * 31 - x * 7);
    const m1 = mask1(ax, y, 0);
    const m2 = mask2(ax, y, 0);
    const h = Math.max(0.16 - Math.abs(m1 - m2), 0) / 0.16;
    const mask = Math.min(m1, m2) - h * h * 0.04 + wob;
    out.copy(c.top);
    out.lerp(c.crown, 0.75 * (1 - step(0.05, 0.22, ax + wob)) * step(0.0, 0.35, y));
    // pale cheeks and chin, and the pale arch over the mask
    out.lerp(c.pale, 1 - step(-0.30, -0.10, y - ax * 0.10 + wob));
    out.lerp(c.pale, (1 - step(0.09, 0.17, mask)) * step(0.02, 0.2, y) * step(0.12, 0.26, ax));
    out.lerp(c.mask, 1 - step(-0.02, 0.05, mask));
    // the bridge of the nose runs dark down the middle, the muzzle is palest
    out.lerp(c.mask, 0.8 * (1 - step(0.10, 0.2, ax)) * step(-0.28, -0.12, y) * (1 - step(0.05, 0.3, y)));
    const muzzle = Math.hypot(x / 0.42, (y + 0.44) / 0.27);
    out.lerp(c.muzzle, 1 - step(0.82, 1.12, muzzle + wob));
    let len = mix(1, 0.55, 1 - step(0.7, 1.3, muzzle));
    len *= mix(1, 0.45, 1 - step(0.28, 0.46, Math.hypot(ax - EYE.x, y - EYE.y)));
    len *= 1 + 0.5 * step(0.85, 1.2, ax);
    if (beard) {
      // a line from the sideburns down under the nose
      const line = -0.50 + 0.42 * step(0.18, 0.95, ax) + wob;
      const inside = (1 - step(line - 0.05, line + 0.05, y)) * (1 - step(0.86, 1.0, ax));
      out.lerp(beard, inside);
      out.multiplyScalar(1 + 0.15 * inside * (1 - step(-1.1, -0.6, y)));
      len = mix(len, 2.6, inside * (1 - step(line - 0.2, line, y)));
    }
    return [out, len];
  };
}

function paintTexture(paint, size = 320) {
  const data = new Uint8Array(size * size * 4);
  const s = new T.Color();
  for (let j = 0, o = 0; j < size; j++) {
    for (let i = 0; i < size; i++, o += 4) {
      const [c] = paint(((i + 0.5) / size - 0.5) * 3, ((j + 0.5) / size - 0.5) * 3);
      s.copy(c).convertLinearToSRGB();
      data[o] = Math.min(255, s.r * 255);
      data[o + 1] = Math.min(255, s.g * 255);
      data[o + 2] = Math.min(255, s.b * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new T.DataTexture(data, size, size);
  tex.colorSpace = T.SRGBColorSpace;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------- small parts

const gloss = (color, extra = {}) => new T.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2, ...extra });
const matte = (color, extra = {}) => new T.MeshStandardMaterial({ color, roughness: 1, envMapIntensity: 0.25, ...extra });
const mesh = (geo, mat, cast = true) => {
  const m = new T.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
};

function ear(side, coat) {
  const shape = blend([
    [ellipsoid([0, 0.30, 0], [0.27, 0.37, 0.14]), 0],
    [ellipsoid([0, 0.02, 0], [0.33, 0.24, 0.17]), 0.18],
  ]);
  const geo = wrap(shape, { center: [0, 0.2, 0], rings: 30, sides: 36, front: 1, far: 1 });
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // scoop out the front
    const w = Math.exp(-((p.getX(i) / 0.17) ** 4) - ((p.getY(i) - 0.27) / 0.25) ** 4);
    if (p.getZ(i) > 0) p.setZ(i, p.getZ(i) - 0.17 * w);
  }
  geo.computeVertexNormals();
  const rim = C(coat.ear);
  const inner = C(coat.earInner);
  dress(geo, (x, y, z) => {
    const w = z > -0.06 ? Math.exp(-((x / 0.18) ** 4) - ((y - 0.25) / 0.27) ** 4) : 0;
    return [rim.clone().lerp(inner, step(0.25, 0.6, w)), 1 - 0.4 * w];
  });
  const g = new T.Group();
  g.add(fur(geo, { length: 0.05, comb: [0, 0.3, 0], share: 0.7 }));
  g.position.set(side * 0.76, 0.74, -0.05);
  return g;
}

function brow(side, look) {
  const big = !!look.beard;
  const s = side;
  const shape = big
    ? blend([[stick([s * -0.17, 0.0, 0], [s * 0.13, 0.05, 0], 0.075, 0.085), 0], [stick([s * 0.10, 0.05, 0], [s * 0.24, -0.03, -0.03], 0.075, 0.03), 0.06]])
    : ellipsoid([0, 0, 0], [0.17, 0.078, 0.07], s * 0.12);
  const geo = wrap(shape, { rings: 18, sides: 22, front: 1, far: 0.7 });
  dress(geo, () => [C(look.coat.brow), 1]);
  const g = new T.Group();
  g.add(fur(geo, { length: big ? 0.085 : 0.045, comb: big ? [s * 0.5, -0.2, 0.2] : [s * 0.2, 0.1, 0], share: 0.8, cast: false }));
  return g;
}

function whiskers(side, color) {
  const g = new T.Group();
  const mat = matte(color, { roughness: 0.6, envMapIntensity: 0.4 });
  for (let i = 0; i < 3; i++) {
    const up = 0.12 - i * 0.12;
    const geo = taper(
      [[0, 0, 0], [side * 0.26, up * 0.55 + 0.02, 0.03], [side * 0.56, up * 1.25 - 0.02, -0.06]],
      (t) => 0.0085 * (1 - t * 0.85), { along: 14, around: 5 });
    const w = mesh(geo, mat, false);
    w.position.set(side * (0.27 + 0.02 * i), -0.39 - i * 0.055, 1.0 - i * 0.01);
    g.add(w);
  }
  return g;
}

function mouthInside() {
  const g = new T.Group();
  const cave = new T.Mesh(new T.SphereGeometry(1, 28, 20), new T.MeshBasicMaterial({ color: C('#3d0d10'), side: T.BackSide }));
  const toothMat = gloss('#fff6e6', { roughness: 0.3 });
  const teeth = new T.Group();
  for (let i = -2; i <= 2; i++) {
    const fang = Math.abs(i) === 2;
    const t = mesh(new T.SphereGeometry(1, 14, 10), toothMat, false);
    t.scale.set(fang ? 0.036 : 0.044, fang ? 0.082 : 0.046, 0.03);
    t.position.set(i * 0.075, fang ? -0.03 : -0.008, -Math.abs(i) * 0.018);
    teeth.add(t);
  }
  const tongueGeo = wrap(ellipsoid([0, 0, 0], [0.19, 0.075, 0.30]), { rings: 22, sides: 26, front: 1, far: 0.6 });
  const tp = tongueGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) if (tp.getY(i) > 0) tp.setY(i, tp.getY(i) - 0.035 * Math.exp(-((tp.getX(i) / 0.035) ** 2)));
  tongueGeo.computeVertexNormals();
  const tongue = mesh(tongueGeo, gloss('#d9606a', { roughness: 0.45, clearcoat: 0.5 }), false);
  g.add(cave, teeth, tongue);
  return { group: g, cave, teeth, tongue };
}

function glasses(look) {
  const g = new T.Group();
  const { ring, tube, color, metal } = look.glasses;
  const rainbow = ['#d81f0c', '#ee6a00', '#f0b400', '#1f9a2a', '#0a6fc4', '#2a2fa0', '#7a1fa0', '#d81f0c'].map(C);
  const z = 1.10;
  const wire = () => matte(color, { metalness: metal, roughness: 0.22, envMapIntensity: 1 });
  for (const s of [-1, 1]) {
    const geo = new T.TorusGeometry(ring, tube, 14, 72);
    let mat;
    if (color === 'rainbow') {
      const p = geo.attributes.position;
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        // red at the outside top, running down the outside and round
        const a = (Math.atan2(p.getY(i), p.getX(i) * s) / (Math.PI * 2) + 1.84) % 1;
        const k = a * (rainbow.length - 1);
        const c = rainbow[Math.floor(k)].clone().lerp(rainbow[Math.ceil(k)], k % 1);
        col.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new T.BufferAttribute(col, 3));
      mat = gloss('#ffffff', { vertexColors: true, clearcoat: 0.5, roughness: 0.5 });
    } else mat = wire();
    const r = mesh(geo, mat);
    r.position.set(s * EYE.x, EYE.y, z);
    r.rotation.y = s * 0.16;
    g.add(r);
    const arm = taper([[s * (EYE.x + ring), EYE.y + 0.02, z - 0.07], [s * 1.02, EYE.y + 0.05, 0.62], [s * 1.13, EYE.y + 0.06, 0.05]],
      () => tube * 0.75, { along: 16, around: 8 });
    g.add(mesh(arm, color === 'rainbow' ? gloss('#39424a') : mat));
  }
  const gap = EYE.x - ring;
  const bridge = taper([[-gap - 0.02, EYE.y + 0.03, z + 0.02], [0, EYE.y + 0.055, z + 0.08], [gap + 0.02, EYE.y + 0.03, z + 0.02]], () => tube * 0.9, { along: 14, around: 10 });
  g.add(mesh(bridge, color === 'rainbow' ? gloss('#2f9e58') : wire()));
  return g;
}

function moustache(color) {
  const g = new T.Group();
  const halves = [];
  for (const s of [-1, 1]) {
    const geo = taper(
      [[0, 0.02, 0.02], [s * 0.18, 0.0, 0.0], [s * 0.38, -0.07, -0.10], [s * 0.55, -0.02, -0.24], [s * 0.62, 0.07, -0.30]],
      (t) => 0.115 * Math.sin(Math.PI * (0.16 + 0.80 * t)) ** 0.8 * (1 - 0.35 * t), { along: 30, around: 18 });
    const base = C(color);
    dress(geo, (x, y) => [base.clone().multiplyScalar(1.02 + 0.5 * y), 1.8]);
    const half = new T.Group();
    half.add(fur(geo, { length: 0.05, density: 3.4, comb: [s * 0.8, -0.75, 0.2], long: true, share: 0.9 }));
    g.add(half);
    halves.push(half);
  }
  return { group: g, halves };
}

// ---------------------------------------------------------------- body

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function weave(ctx, size, colors, cell) {
  let n = 11;
  ctx.globalAlpha = 0.5;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
      ctx.fillStyle = colors[(n >> 12) % colors.length];
      ctx.fillRect(x, y, cell, cell);
    }
  }
  ctx.globalAlpha = 1;
}

// The torso texture covers x -1.1..1.1 and y -3.1..-0.9.
const TORSO = { x: 1.1, top: -0.9, tall: 2.2 };
const teeShirt = (ctx, n) => {
  ctx.fillStyle = '#2c6f45';
  ctx.fillRect(0, 0, n, n);
  weave(ctx, n, ['#27653e', '#33794d', '#2a6d43', '#377f52'], 3);
  ctx.fillStyle = '#f3efe2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${n * 0.104}px "Arial Narrow", "Avenir Next Condensed", "Liberation Sans Narrow", Arial, sans-serif`;
  ctx.fillText('TECHNOLOGIST', n / 2, n * 0.315, n * 0.53);
};
const waistcoat = (ctx, n) => {
  const line = (...pts) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](n * x, n * y));
  };
  ctx.fillStyle = '#e9e4d8';
  ctx.fillRect(0, 0, n, n);
  weave(ctx, n, ['#e4dfd2', '#efeade'], 4);
  ctx.save();
  line([0.5, 0.44], [0.30, 0], [0, 0], [0, 1], [1, 1], [1, 0], [0.70, 0]);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = '#63523f';
  ctx.fillRect(0, 0, n, n);
  weave(ctx, n, ['#54452f', '#75624b', '#615040', '#846f57', '#4a3c2e'], 4);
  ctx.restore();
  ctx.strokeStyle = '#3b2d1b';
  ctx.lineWidth = n * 0.008;
  for (const pts of [
    [[0.30, 0], [0.5, 0.44], [0.70, 0]], [[0.5, 0.44], [0.5, 1]],
    [[0.235, 0], [0.30, 0.20], [0.36, 0.16]], [[0.765, 0], [0.70, 0.20], [0.64, 0.16]],
  ]) {
    line(...pts);
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    for (const [r, color, d] of [[0.022, '#2c1c10', 0], [0.017, '#7a4a2b', 0.003]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(n * (0.525 - d), n * (0.50 + i * 0.115 - d), n * r, 0, 7);
      ctx.fill();
    }
  }
};

function torso(draw) {
  const shape = blend([
    [ellipsoid([0, -1.42, -0.12], [0.80, 0.52, 0.52]), 0],
    [ellipsoid([0, -2.15, -0.08], [0.86, 0.95, 0.62]), 0.3],
  ]);
  const geo = wrap(shape, { center: [0, -1.8, -0.1], rings: 40, sides: 56, front: 1, far: 2.4 });
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / (2 * TORSO.x) + 0.5;
    uv[i * 2 + 1] = 1 - (TORSO.top - p.getY(i)) / TORSO.tall;
  }
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return mesh(geo, matte('#ffffff', { map: canvasTexture(768, draw) }));
}

function paw(coat, side) {
  const parts = [[ellipsoid([0, -0.09, 0], [0.15, 0.15, 0.115]), 0]];
  for (let i = 0; i < 4; i++) {
    const x = -0.105 + i * 0.07;
    parts.push([stick([x * 0.8, -0.18, 0.02], [x * 1.25, -0.29 + Math.abs(i - 1.5) * 0.025, 0.05], 0.045, 0.038), 0.03]);
  }
  parts.push([stick([-side * 0.10, -0.06, 0.06], [-side * 0.19, -0.13, 0.12], 0.045, 0.036), 0.04]);
  const geo = wrap(blend(parts), { center: [0, -0.12, 0.01], rings: 34, sides: 44, front: 1, far: 0.6 });
  dress(geo, () => [C(coat.paw), 0.7]);
  return fur(geo, { length: 0.04, share: 0.5 });
}

/** Shoulder, elbow, hand. */
function limb(side, { sleeve, sleeveLen, coat, hand, clothed }) {
  const shoulder = new T.Group();
  shoulder.position.set(side * 0.70, -1.24, -0.08);
  const elbow = new T.Group();
  elbow.position.y = -0.46;
  const round = { rings: 48, sides: 40, front: 1, far: 1 };
  const upper = mesh(wrap(stick([0, 0.02, 0], [0, -sleeveLen, 0], 0.20, 0.215), { center: [0, -sleeveLen / 2, 0], ...round }), matte(sleeve));
  const armGeo = wrap(stick([0, 0.12, 0], [0, -0.36, 0], 0.135, 0.12), { center: [0, -0.1, 0], ...round });
  if (clothed) {
    elbow.add(mesh(armGeo.scale(1.25, 1, 1.25), matte(sleeve)), hand);
  } else {
    dress(armGeo, () => [C(coat.paw), 1]);
    elbow.add(fur(armGeo, { length: 0.05, share: 0.5 }), hand);
  }
  hand.position.y = -0.38;
  shoulder.add(upper, elbow);
  return { shoulder, elbow, hand };
}

function claw() {
  const g = new T.Group();
  const red = gloss('#cf2316', { roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.18 });
  const bumpy = (geo, amount) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const n = 1 + amount * Math.sin(x * 47 + z * 13) * Math.sin(y * 41 - x * 17) * Math.sin(z * 43 + y * 11);
      p.setXYZ(i, x * n, y, z * n);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const cuff = mesh(bumpy(wrap(blend([
    [ellipsoid([0, 0.02, 0], [0.15, 0.10, 0.14]), 0], [ellipsoid([0, 0.17, 0], [0.19, 0.11, 0.17]), 0.04],
  ]), { center: [0, 0.1, 0], rings: 26, sides: 32, front: 1, far: 0.6 }), 0.035), red);
  const palm = mesh(bumpy(wrap(blend([
    [ellipsoid([0.02, 0.47, 0], [0.27, 0.29, 0.19]), 0], [ellipsoid([0.10, 0.66, 0], [0.17, 0.22, 0.15]), 0.12],
  ]), { center: [0.02, 0.5, 0], rings: 34, sides: 40, front: 1, far: 0.9 }), 0.035), red);
  const finger = (pts, r) => mesh(bumpy(taper(pts, r, { along: 30, around: 18, flat: 0.82 }), 0.02), red);
  const big = finger([[0.13, 0.62, 0], [0.27, 0.84, 0], [0.25, 1.08, 0], [0.09, 1.27, 0]], (t) => 0.155 * (1 - t) ** 0.55 + 0.012);
  const thumb = new T.Group();
  thumb.position.set(-0.12, 0.62, 0);
  thumb.add(finger([[0, -0.06, 0], [-0.09, 0.14, 0], [-0.06, 0.32, 0], [0.05, 0.46, 0]], (t) => 0.115 * (1 - t) ** 0.55 + 0.01));
  const tooth = new T.SphereGeometry(0.026, 10, 8);
  for (let i = 0; i < 4; i++) {
    const a = mesh(tooth, red, false);
    a.position.set(0.158 + i * 0.004, 0.84 + i * 0.085, 0.03);
    big.add(a);
    if (i === 3) break;
    const b = mesh(tooth, red, false);
    b.position.set(0.004 + i * 0.004, 0.12 + i * 0.075, 0.03);
    thumb.add(b);
  }
  g.add(cuff, palm, big, thumb);
  g.userData.thumb = thumb;
  return g;
}

function pencil() {
  const g = new T.Group();
  const rod = (len, r1, r2, color, y) => {
    const m = mesh(new T.CylinderGeometry(r1, r2, len, 6), matte(color, { roughness: 0.5, envMapIntensity: 0.5 }));
    m.position.y = y;
    return m;
  };
  g.add(rod(0.62, 0.032, 0.032, '#eda52b', 0), rod(0.10, 0.032, 0.006, '#e8c79b', -0.36), rod(0.05, 0.034, 0.034, '#b9bec2', 0.335), rod(0.06, 0.03, 0.03, '#d9808a', 0.39));
  return g;
}

// ---------------------------------------------------------------- the wardrobes

const IGOR = {
  coat: {
    top: '#8a6f58', crown: '#57412f', mask: '#35261d', pale: '#dcc09c', muzzle: '#f2dfc2',
    ear: '#4b3527', earInner: '#e2c6a4', brow: '#f6e6ca', paw: '#4a3426',
  },
  lid: '#a88a6c', iris: '#4f3116', whisker: '#f2e2c6',
  glasses: { ring: 0.392, tube: 0.043, color: 'rainbow' },
};
const LARRY = {
  coat: {
    top: '#867362', crown: '#5c4a3b', mask: '#3a2d24', pale: '#d5bd9e', muzzle: '#e4d2b8',
    ear: '#4d3b2e', earInner: '#cfb291', brow: '#c0c1c4', paw: '#4b382b',
  },
  beard: '#acaeb2', lid: '#a58d74', iris: '#4a2f18', whisker: '#e9e6df',
  glasses: { ring: 0.385, tube: 0.021, color: '#e0ae45', metal: 1 },
};

// ---------------------------------------------------------------- the puppet

/** A weight on a spring: ears lag behind the head and settle. */
class Spring {
  constructor(stiff = 120, damp = 11) {
    Object.assign(this, { stiff, damp, x: 0, v: 0 });
  }
  to(target, dt) {
    const h = Math.min(dt, 0.033);
    this.v += ((target - this.x) * this.stiff - this.v * this.damp) * h;
    this.x += this.v * h;
    return this.x;
  }
}

export class Raccoon {
  constructor(who) {
    const look = who === 'larry' ? LARRY : IGOR;
    this.look = look;
    this.root = new T.Group();
    this.body = new T.Group();
    this.neck = new T.Group();
    this.head = new T.Group();
    this.head.position.set(0, 0.72, 0.05);
    this.neck.add(this.head);
    this.root.add(this.body, this.neck);

    const paint = facePaint(look);
    const geo = wrap(skull(!!look.beard), { center: [0, -0.1, 0.1], rings: 96, sides: 132, front: 1.3 });
    this.shapeNames = addShapes(geo, headShapes());
    this.shape = {};
    dress(geo, (x, y, z) => {
      const r = paint(x, y);
      // only the front of the chin is beard
      if (look.beard && r[1] > 1.6) r[1] = mix(1, r[1], step(0.0, 0.35, z));
      return r;
    });
    this.face = {
      uMouth: { value: new T.Vector4(0, MOUTH_Y, 0.27, 0.27) },
      uLips: { value: new T.Vector4(0.02, 0.02, 0, 0) },
      uCat: { value: new T.Vector2(0.035, NOSE[1] - 0.06) },
    };
    this.coat = fur(geo, {
      length: 0.05, density: 5, comb: [0, -0.45, 0], radial: 0.35, paint: paintTexture(paint), face: this.face, long: !!look.beard,
    });
    this.head.add(this.coat);

    this.eyes = [-1, 1].map((side) => new Eye({ side, center: [side * EYE.x, EYE.y, EYE.z], radius: EYE.r, iris: look.iris, lid: look.lid, lash: '#1a0f0a' }));
    this.head.add(...this.eyes.map((e) => e.group));

    this.nose = new T.Group();
    const noseGeo = wrap(blend([[ellipsoid([0, 0.02, 0], [0.155, 0.092, 0.10]), 0], [ellipsoid([0, -0.045, 0.0], [0.07, 0.06, 0.08]), 0.06]]), { rings: 24, sides: 30, front: 1, far: 0.6 });
    this.nose.add(mesh(noseGeo, gloss('#1d1310', { roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.25 })));
    this.head.add(this.nose);

    this.mouth = mouthInside();
    this.head.add(this.mouth.group);

    this.ears = [-1, 1].map((s) => ear(s, look.coat));
    this.brows = [-1, 1].map((s) => brow(s, look));
    this.whiskers = [-1, 1].map((s) => whiskers(s, look.whisker));
    this.glasses = glasses(look);
    this.head.add(...this.ears, ...this.brows, ...this.whiskers, this.glasses);

    // the cowlick
    const tuftGeo = wrap(blend([
      [stick([0, 0, 0], [-0.10, 0.17, 0.02], 0.075, 0.02), 0], [stick([0, 0, 0], [0.02, 0.21, 0.04], 0.08, 0.02), 0.03], [stick([0, 0, 0], [0.13, 0.15, 0.0], 0.07, 0.02), 0.03],
    ]), { center: [0, 0.03, 0], rings: 26, sides: 30, front: 1, far: 0.5 });
    dress(tuftGeo, () => [C(look.coat.top), 1]);
    this.tuft = fur(tuftGeo, { length: 0.04, comb: [0, 0.3, 0], share: 0.6 });
    this.tuft.position.set(0, 0.99, 0.18);
    this.head.add(this.tuft);

    if (look.beard) {
      this.moustache = moustache(look.beard);
      this.head.add(this.moustache.group);
    }
    this.buildBody();

    this.lag = { x: new Spring(), y: new Spring(), z: new Spring(), ears: [new Spring(150, 9), new Spring(150, 9)], arms: new Spring(60, 9), glasses: new Spring(180, 14) };
    this.last = new T.Euler();
    this.time = 0;
    this.furs = [];
    this.root.traverse((o) => o.isFur && this.furs.push(o));
  }

  buildBody() {
    const { look, body } = this;
    const larry = !!look.beard;
    body.add(torso(larry ? waistcoat : teeShirt));
    if (larry) {
      for (const s of [-1, 1]) {
        const at = [s * 0.21, -1.09, 0.36];
        body.add(mesh(wrap(ellipsoid(at, [0.22, 0.10, 0.07], s * 0.55), { center: at, rings: 18, sides: 24, front: 1, far: 0.6 }), matte('#efeadf')));
      }
      const shirt = { sleeve: '#e9e4d8', sleeveLen: 0.40, coat: look.coat };
      this.left = limb(-1, { ...shirt, hand: paw(look.coat, -1) });
      const p = pencil();
      p.position.set(0.02, -0.20, 0.13);
      p.rotation.set(0.2, 0, 1.15);
      this.left.hand.add(p);
      this.claw = claw();
      this.claw.rotation.z = Math.PI;
      this.claw.scale.setScalar(0.86);
      const holder = new T.Group();
      holder.add(this.claw);
      this.right = limb(1, { ...shirt, hand: holder, clothed: true });
      holder.position.y = -0.24;
    } else {
      const collar = mesh(new T.TorusGeometry(0.40, 0.065, 14, 48), matte('#235c38'));
      collar.rotation.x = Math.PI / 2 - 0.16;
      collar.scale.set(1.12, 0.9, 1);
      collar.position.set(0, -1.0, -0.02);
      body.add(collar);
      const tee = { sleeve: '#2e7147', sleeveLen: 0.30, coat: look.coat };
      this.left = limb(-1, { ...tee, hand: paw(look.coat, -1) });
      this.right = limb(1, { ...tee, hand: paw(look.coat, 1) });
    }
    body.add(this.left.shoulder, this.right.shoulder);
  }

  setShells(n) {
    for (const f of this.furs) f.setShells(n);
  }

  /** One frame. `c` is what motion.js makes of a face; see `controls` there. */
  update(c, dt) {
    this.time += dt;
    const t = this.time;
    const s = this.shape;
    const smile = (c.smile[0] + c.smile[1]) / 2;

    // --- skin
    s.jaw = c.jaw;
    s.pucker = c.pucker;
    s.shift = c.mouthX;
    ['L', 'R'].forEach((n, i) => {
      s[`smile${n}`] = c.smile[i] * (1 - 0.3 * c.pucker);
      s[`frown${n}`] = c.frown[i];
      s[`puff${n}`] = c.puff[i];
      s[`browUp${n}`] = c.browUp[i];
      s[`browDown${n}`] = c.browDown[i];
      s[`sneer${n}`] = c.sneer[i];
    });
    this.coat.morph(this.shapeNames.map((n) => s[n]));

    // --- mouth
    const mx = c.mouthX * 0.12;
    const half = (i) => 0.265 + 0.115 * c.smile[i] + 0.075 * c.jaw * (1 - c.pucker) + 0.03 * c.stretch - 0.155 * c.pucker - 0.06 * Math.max(...c.puff) - 0.03 * c.frown[i];
    const corner = (i) => 0.015 + 0.155 * c.smile[i] - 0.15 * c.frown[i];
    const drop = c.jaw * 0.40 + c.lowerDown * 0.05 + c.pucker * (0.022 + c.jaw * 0.05);
    const raise = c.upperUp * 0.045 + c.jaw * 0.03 + c.pucker * 0.018;
    const open = drop + raise;
    this.face.uMouth.value.set(mx, MOUTH_Y + 0.035 * c.upperUp - 0.03 * c.press, half(0), half(1));
    this.face.uLips.value.set(corner(0), corner(1), raise, drop);
    this.face.uCat.value.x = 0.042 * (1 - 0.7 * c.pucker) * (1 - clamp(open * 5)) * (1 - 0.8 * Math.max(...c.frown));
    this.nose.position.set(mx * 0.45, NOSE[1] + 0.035 * (c.sneer[0] + c.sneer[1]) / 2 + 0.012 * smile, NOSE[2] + 0.02 * c.pucker);
    this.nose.rotation.z = -mx * 0.8;
    this.nose.scale.set(1 + 0.08 * smile, 1, 1);
    const m = this.mouth;
    m.group.visible = open > 0.004;
    m.group.position.set(mx, MOUTH_Y, 0);
    m.cave.position.set(0, -drop * 0.45, 0.52);
    m.cave.scale.set(0.42 + 0.1 * smile, 0.20 + drop * 0.75, 0.44);
    m.teeth.position.set(0, 0.012 + raise, 0.985);
    m.teeth.scale.x = clamp((half(0) + half(1)) / 0.60, 0.45, 1.2);
    m.teeth.visible = c.pucker < 0.6;
    m.tongue.position.set(0, -drop * 0.80 - 0.02, 0.74 + 0.07 * c.jaw + 0.12 * c.tongue);
    m.tongue.rotation.x = 0.12 + 0.25 * c.jaw + 0.3 * c.tongue;
    m.tongue.scale.set(0.9 + 0.3 * smile - 0.3 * c.pucker, 1, 1);

    // --- eyes and brows
    this.eyes.forEach((eye, i) => {
      eye.set({
        blink: c.blink[i], squint: c.squint[i], wide: c.wide[i], smile: clamp(c.smile[i] * 0.9 + c.cheek[i] * 0.4),
        angry: c.browDown[i], sad: c.browInner, lookX: c.lookX, lookY: c.lookY, rest: this.look.beard ? 0.48 : 0.66,
      });
      const side = i ? 1 : -1;
      const up = c.browUp[i];
      const down = c.browDown[i];
      const b = this.brows[i];
      const y = 0.60 + 0.20 * up - 0.13 * down + 0.05 * c.browInner;
      b.position.set(side * (0.46 - 0.07 * down - 0.02 * c.browInner), y, 0.885 - 0.20 * Math.max(0, y - 0.60) + 0.24 * down);
      b.rotation.set(-0.45, side * 0.35, side * (-0.10 + 0.55 * down - 0.50 * c.browInner - 0.06 * up));
      b.scale.set(1 + 0.08 * down, 1 + 0.12 * up, 1);
    });

    // --- the head and what trails behind it
    const e = c.head;
    const rate = (a, b) => (dt > 0 ? clamp((a - b) / dt, -8, 8) : 0);
    const lx = this.lag.x.to(rate(e.x, this.last.x), dt);
    const ly = this.lag.y.to(rate(e.y, this.last.y), dt);
    const lz = this.lag.z.to(rate(e.z, this.last.z), dt);
    this.last.copy(e);
    const breath = Math.sin(t * 1.5);
    this.neck.rotation.set(e.x + 0.008 * breath, e.y, e.z);
    this.neck.position.set(c.move.x, -0.72 + c.move.y + 0.012 * breath, -0.05 + c.move.z);

    this.ears.forEach((ear, i) => {
      const side = i ? 1 : -1;
      const perk = c.browUp[i] + c.wide[i] * 0.3 - c.browDown[i] - c.blink[i] * 0.16 - 0.35 * c.frown[i] - 0.4 * c.browInner;
      const k = this.lag.ears[i].to(perk, dt);
      ear.rotation.set(-0.12 + 0.18 * k - lx * 0.03, side * (0.32 - 0.18 * k), side * (-0.42 + 0.30 * k) - lz * 0.035 + ly * 0.02);
      ear.position.y = 0.74 + 0.045 * k;
      ear.scale.set(1 - 0.05 * k, 1 + 0.13 * k, 1);
    });
    this.tuft.rotation.set(-0.1 - lx * 0.05, 0, -lz * 0.06 + ly * 0.04);
    this.whiskers.forEach((w, i) => {
      const side = i ? 1 : -1;
      const lift = 0.42 * c.smile[i] - 0.34 * c.frown[i] + 0.3 * c.sneer[i] + 0.02 * Math.sin(t * 2.2 + i);
      w.children.forEach((hair, k) => {
        hair.rotation.set(0, side * (0.10 - 0.45 * c.pucker - 0.2 * c.puff[i]), side * (lift * (1 - k * 0.12)) - lz * 0.03);
      });
      w.position.set(mx + side * 0.05 * c.smile[i], 0.05 * c.smile[i], 0.03 * c.pucker + 0.06 * c.puff[i]);
    });
    this.glasses.position.y = this.lag.glasses.to(0.022 * smile + 0.03 * (c.sneer[0] + c.sneer[1]) + 0.012 * (c.browUp[0] + c.browUp[1]), dt);
    if (this.moustache) {
      this.moustache.group.position.set(mx, -0.375 + 0.05 * c.upperUp + 0.025 * smile, 1.10 + 0.07 * c.pucker);
      this.moustache.halves.forEach((h, i) => {
        const side = i ? 1 : -1;
        h.rotation.set(0, side * 0.45 * c.pucker, side * (0.40 * c.smile[i] - 0.42 * c.frown[i] + 0.02 * Math.sin(t * 1.9)));
        h.scale.setScalar(1 - 0.12 * c.pucker);
      });
    }

    // --- body
    this.body.rotation.set(0, e.y * 0.22, e.z * 0.18);
    this.body.position.set(c.move.x * 0.5, c.move.y * 0.3, c.move.z * 0.4);
    this.body.scale.set(1 + 0.008 * breath, 1, 1 + 0.02 * breath);
    const up = (c.browUp[0] + c.browUp[1]) / 2;
    if (this.claw) this.waveClaw(up, t, dt, breath);
    else this.gasp(up, c.jaw, dt, breath);
  }

  /** Larry: raise the brows and the claw goes up, waves and snaps. */
  waveClaw(up, t, dt, breath) {
    const k = this.lag.arms.to(step(0.38, 0.7, up), dt);
    const wag = Math.sin(t * 9) * k;
    this.right.shoulder.rotation.set(mix(-0.75, -1.25, k), 0, mix(0.04, 0.44, k));
    // the upper arm leans forward; the elbow undoes that, or the claw would go behind the head
    this.right.elbow.rotation.set(mix(0.95, 1.6, k), 0, mix(2.60, 2.66, k) + wag * 0.17 + 0.02 * breath);
    this.claw.userData.thumb.rotation.z = mix(0.05, 0.10, k) + Math.max(0, Math.sin(t * 9 + 1)) * 0.38 * k + 0.05 * breath;
    this.left.shoulder.rotation.set(-0.35, 0, -0.18);
    this.left.elbow.rotation.set(-1.25 + 0.03 * breath, 0, 0.35);
  }

  /** Igor: a real shock (brows up, mouth open) brings both paws to the cheeks. */
  gasp(up, jaw, dt, breath) {
    const k = this.lag.arms.to(step(0.35, 0.7, up) * step(0.35, 0.65, jaw), dt);
    [this.left, this.right].forEach((arm, i) => {
      const side = i ? 1 : -1;
      arm.shoulder.rotation.set(mix(-0.55, -1.85, k), 0, side * (mix(0.16, 0.20, k) + 0.012 * breath));
      arm.elbow.rotation.set(mix(-0.80, -0.85, k), 0, side * -0.10);
      arm.hand.rotation.set(mix(0, 0.2, k), -side * mix(0.2, Math.PI + 0.5, k), 0);
    });
  }
}
