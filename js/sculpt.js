// Clay: shapes are written as distance functions and wrapped in a round grid,
// so a head is a dozen lines of ellipsoids and every vertex can be moved later.
import * as T from './three.js';

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const step = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};
/** A soft bump: 1 at the centre, gone two sigmas out. */
export const bump = (p, c, s) => {
  const [sx, sy, sz] = Array.isArray(s) ? s : [s, s, s];
  return Math.exp(-(((p[0] - c[0]) / sx) ** 2 + ((p[1] - c[1]) / sy) ** 2 + ((p[2] - c[2]) / sz) ** 2));
};

/** Distance to an ellipsoid; `turn` rolls it about z, in radians. */
export function ellipsoid(c, r, turn = 0) {
  const cs = Math.cos(turn);
  const sn = Math.sin(turn);
  return (x, y, z) => {
    const dx = x - c[0];
    const dy = y - c[1];
    const px = cs * dx + sn * dy;
    const py = -sn * dx + cs * dy;
    const pz = z - c[2];
    const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
    return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };
}

/** Distance to a stick with round ends of different sizes. */
export function stick(a, b, ra, rb) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return (x, y, z) => {
    const p = [x - a[0], y - a[1], z - a[2]];
    const t = clamp((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / len2);
    return Math.hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - mix(ra, rb, t);
  };
}

/** Blend [shape, softness] pairs into one lump. */
export function blend(parts) {
  return (x, y, z) => {
    let d = parts[0][0](x, y, z);
    for (let i = 1; i < parts.length; i++) {
      const [shape, k] = parts[i];
      const e = shape(x, y, z);
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  };
}

/**
 * Wrap a grid round a shape. The grid's pole faces +z, where it is densest:
 * on a head that puts the pole under the nose and the detail in the face.
 */
export function wrap(shape, { center = [0, 0, 0], rings = 40, sides = 56, front = 1.25, far = 2.6 } = {}) {
  const pos = [];
  const add = (theta, phi) => {
    const d = [Math.sin(theta) * Math.cos(phi), Math.sin(theta) * Math.sin(phi), Math.cos(theta)];
    let t = far;
    for (let i = 0; i < 90; i++) {
      const e = shape(center[0] + d[0] * t, center[1] + d[1] * t, center[2] + d[2] * t);
      if (e < 0.0006) break;
      t -= e * 0.85;
      if (t < 0.01) break;
    }
    pos.push(center[0] + d[0] * t, center[1] + d[1] * t, center[2] + d[2] * t);
  };
  add(0, 0);
  for (let i = 1; i < rings; i++) {
    const theta = Math.PI * (i / rings) ** front;
    for (let j = 0; j < sides; j++) add(theta, (j / sides) * Math.PI * 2);
  }
  add(Math.PI, 0);
  const index = [];
  const at = (i, j) => 1 + (i - 1) * sides + (j % sides);
  const last = pos.length / 3 - 1;
  for (let j = 0; j < sides; j++) {
    index.push(0, at(1, j), at(1, j + 1));
    for (let i = 1; i < rings - 1; i++) {
      index.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
    }
    index.push(last, at(rings - 1, j + 1), at(rings - 1, j));
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** Add named shape keys. Each is a function from a resting point to how far it moves. */
export function addShapes(geo, shapes) {
  const base = geo.attributes.position.array;
  const baseN = geo.attributes.normal.array;
  const names = Object.keys(shapes);
  const probe = new T.BufferGeometry();
  probe.setIndex(geo.index);
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [];
  geo.morphAttributes.normal = [];
  for (const name of names) {
    const move = shapes[name];
    const delta = new Float32Array(base.length);
    const moved = new Float32Array(base.length);
    for (let i = 0; i < base.length; i += 3) {
      const d = move([base[i], base[i + 1], base[i + 2]]);
      for (let k = 0; k < 3; k++) {
        delta[i + k] = d[k];
        moved[i + k] = base[i + k] + d[k];
      }
    }
    probe.setAttribute('position', new T.BufferAttribute(moved, 3));
    probe.computeVertexNormals();
    const n = Float32Array.from(probe.attributes.normal.array, (v, i) => v - baseN[i]);
    geo.morphAttributes.position.push(new T.BufferAttribute(delta, 3));
    geo.morphAttributes.normal.push(new T.BufferAttribute(n, 3));
    probe.deleteAttribute('normal');
  }
  return names;
}

/** Per-vertex colour and fur length. `paint` returns [colour, length]. */
export function dress(geo, paint) {
  const p = geo.attributes.position.array;
  const color = new Float32Array(p.length);
  const len = new Float32Array(p.length / 3);
  for (let i = 0; i < p.length; i += 3) {
    const [c, l] = paint(p[i], p[i + 1], p[i + 2]);
    color[i] = c.r;
    color[i + 1] = c.g;
    color[i + 2] = c.b;
    len[i / 3] = l;
  }
  geo.setAttribute('color', new T.BufferAttribute(color, 3));
  geo.setAttribute('aLen', new T.BufferAttribute(len, 1));
  return geo;
}

/** A tube along a curve whose thickness changes: whiskers, moustache, claws. */
export function taper(points, radius, { along = 24, around = 10, flat = 1 } = {}) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  const frames = curve.computeFrenetFrames(along, false);
  const pos = [];
  const index = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const c = curve.getPointAt(t);
    const r = Math.max(radius(t), 0.0004);
    for (let j = 0; j < around; j++) {
      const a = (j / around) * Math.PI * 2;
      const n = frames.normals[i];
      const b = frames.binormals[i];
      const u = Math.cos(a) * r;
      const v = Math.sin(a) * r * flat;
      pos.push(c.x + n.x * u + b.x * v, c.y + n.y * u + b.y * v, c.z + n.z * u + b.z * v);
      if (i < along) {
        const p = i * around + j;
        const q = i * around + ((j + 1) % around);
        index.push(p, q, p + around, q, q + around, p + around);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
