// The paper puppet: a picture cut out and pasted up in layers, with paper eyes, lids, brows
// and a hinged jaw, on a lolly stick. picture.js does the cutting; this moves the pieces.
// Same shape as Raccoon and Mask: root, setShells(), update().
//
// Sizes are in face units (1 = the distance between the eyes), x right, y up from the eyes.
import * as T from './three.js';
import { clamp, mix, step } from './sculpt.js';
import { TOP, WIDE } from './picture.js';

const CREAM = '#f8f0df';
const RIM = 0.035;
// how far each sheet stands off the card: the gaps make the shadows, and the sideways slip when the head turns
const Z = { card: 0, plate: 0.13, mouth: 0.17, teeth: 0.19, jaw: 0.23, lips: 0.29, eye: 0.22, iris: 0.25, pupil: 0.27, lid: 0.31, lash: 0.33, brow: 0.365, cheek: 0.2 };

/** Paper is never flat: it curls back at the sides. */
const curl = (x) => -0.055 * x * x;
const u = (x) => x / WIDE + 0.5;
const v = (y) => 1 - (TOP - y) / WIDE;

let fibres;
function grain() {
  if (fibres) return fibres;
  const c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  const x = c.getContext('2d');
  const im = x.createImageData(256, 256);
  for (let i = 0; i < im.data.length; i += 4) {
    im.data[i] = im.data[i + 1] = im.data[i + 2] = 236 + Math.random() * 19;
    im.data[i + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  x.lineWidth = 0.7;
  for (let i = 0; i < 130; i++) {
    const [a, b] = [Math.random() * 256, Math.random() * 256];
    x.strokeStyle = i % 2 ? 'rgba(120,90,60,.10)' : 'rgba(255,255,255,.35)';
    x.beginPath();
    x.moveTo(a, b);
    x.quadraticCurveTo(a + Math.random() * 14 - 7, b + Math.random() * 14 - 7, a + Math.random() * 26 - 13, b + Math.random() * 26 - 13);
    x.stroke();
  }
  fibres = new T.CanvasTexture(c);
  fibres.wrapS = fibres.wrapT = T.RepeatWrapping;
  fibres.colorSpace = T.SRGBColorSpace;
  return fibres;
}
const sheet = (color) => new T.MeshStandardMaterial({ color, map: grain(), roughness: 0.95, envMapIntensity: 0.45, side: T.DoubleSide });

/** A strip of paper between two curves, recut every frame. */
class Strip {
  constructor(material, z, columns = 28) {
    this.n = columns;
    this.z = z;
    const g = new T.BufferGeometry();
    const count = (columns + 1) * 2;
    this.at = new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage);
    this.uv = new T.BufferAttribute(new Float32Array(count * 2), 2).setUsage(T.DynamicDrawUsage);
    g.setAttribute('position', this.at);
    g.setAttribute('uv', this.uv);
    const flat = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) flat[i * 3 + 2] = 1;
    g.setAttribute('normal', new T.BufferAttribute(flat, 3));
    const index = [];
    for (let i = 0; i < columns; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setIndex(index);
    this.mesh = new T.Mesh(g, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** `top` and `bottom` give y for x; `grow` adds a rim all round; `slip` is how far a picture on it has moved down. */
  cut(x0, x1, top, bottom, { grow = 0, slip = null, tip = 0 } = {}) {
    const p = this.at.array;
    const t = this.uv.array;
    for (let i = 0; i <= this.n; i++) {
      // columns gather at the ends, where round things turn fastest
      const s = 0.5 - 0.5 * Math.cos((i / this.n) * Math.PI);
      const x = mix(x0, x1, s);
      const out = mix(x0 - grow, x1 + grow, s);
      const hi = top(x) + grow;
      const lo = Math.min(hi, bottom(x) - grow);
      [hi, lo].forEach((y, k) => {
        const j = i * 2 + k;
        p[j * 3] = out;
        p[j * 3 + 1] = y;
        p[j * 3 + 2] = this.z + curl(out) + (k ? tip : 0);
        t[j * 2] = slip === null ? out * 0.7 : u(out);
        t[j * 2 + 1] = slip === null ? y * 0.7 : v(y + slip);
      });
    }
    this.at.needsUpdate = this.uv.needsUpdate = true;
  }
}

/** A strip glued on a slightly bigger cream one: the cut edge. */
class Piece {
  constructor(group, material, z, rim = RIM) {
    this.rim = rim;
    this.back = new Strip(Piece.cream, z - 0.012);
    this.face = new Strip(material, z);
    group.add(this.back.mesh, this.face.mesh);
  }
  cut(x0, x1, top, bottom, more = {}) {
    this.back.cut(x0, x1, top, bottom, { ...more, slip: null, grow: this.rim });
    this.face.cut(x0, x1, top, bottom, more);
  }
}

const css = (c, light = 1) => new T.Color().setRGB(...c.map((x) => clamp((x / 255) * light)), T.SRGBColorSpace);

export class Paper {
  /** `parts` is what picture.js `cut` returns. */
  constructor(parts) {
    this.parts = parts;
    this.time = 0;
    this.flop = { x: 0, v: 0, was: 0 };
    Piece.cream = sheet(CREAM);
    const { box, eye, mouth, skin, chin } = parts;

    // face units to the room's: fill the frame the raccoons fill
    const scale = Math.min(2.75 / (box.right - box.left), 3.05 / (box.bottom - box.top));
    const middle = [(box.left + box.right) / 2, -(box.top + box.bottom) / 2];
    this.face = new T.Group();
    this.face.scale.setScalar(scale);
    this.face.position.set(-middle[0] * scale, -middle[1] * scale, 0);
    this.pivot = new T.Group();
    this.pivot.add(this.face);
    this.root = new T.Group();
    this.root.add(this.pivot);

    const picture = (c, cutout) => {
      const map = new T.CanvasTexture(c);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 4;
      return new T.MeshStandardMaterial({ map, roughness: 0.95, envMapIntensity: 0.45, side: T.DoubleSide, ...(cutout && { alphaTest: 0.5, alphaToCoverage: true }) });
    };
    this.card = this.layer(picture(parts.card, true), Z.card);
    this.plate = this.layer(picture(parts.plate, true), Z.plate);

    // the mouth: a dark hole, teeth, a tongue, and a jaw cut out of the picture that hangs from two brads
    const lipColor = css(chin, 0.42).lerp(new T.Color('#8c2f2a'), 0.45);
    this.hole = new Strip(sheet('#3a1216'), Z.mouth);
    this.teeth = new Strip(sheet('#fffaf0'), Z.teeth);
    this.tongue = new Piece(this.face, sheet('#e2707a'), Z.jaw - 0.02, 0.02);
    this.lolling = new Piece(this.face, sheet('#e2707a'), Z.lips + 0.03, 0.02);
    this.jaw = new Piece(this.face, picture(parts.art), Z.jaw, 0.03);
    this.upperLip = new Strip(sheet(lipColor), Z.lips);
    this.lowerLip = new Strip(sheet(lipColor), Z.lips - 0.01);
    this.face.add(this.hole.mesh, this.teeth.mesh, this.upperLip.mesh, this.lowerLip.mesh);
    const brass = new T.MeshStandardMaterial({ color: '#d9a441', metalness: 0.9, roughness: 0.32 });
    this.brads = [-1, 1].map(() => {
      const b = new T.Mesh(new T.SphereGeometry(0.052, 20, 12), brass);
      b.scale.z = 0.55;
      b.castShadow = true;
      this.face.add(b);
      return b;
    });

    // eyes: one of each per side
    const r = eye.r;
    const disc = (color, radius, z, group) => {
      const m = new T.Mesh(new T.CircleGeometry(radius, 40), color.isMaterial ? color : sheet(color));
      m.position.z = z;
      m.castShadow = m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const bright = skin.map((c) => (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255);
    const browColor = bright[0] + bright[1] > 0.7 ? css(skin[0], 0.28).lerp(new T.Color('#2b1a12'), 0.4) : css([240, 226, 200]);
    this.eyes = [-1, 1].map((side, i) => {
      const g = new T.Group();
      g.position.set(side * eye.x, 0, curl(eye.x));
      const ball = new T.Group();
      disc('#33241c', r + 0.03, Z.eye - 0.012, ball);
      disc('#fffdf6', r, Z.eye, ball);
      const look = new T.Group();
      disc('#7a4a24', r * 0.6, Z.iris, look);
      disc('#120c0a', r * 0.38, Z.pupil, look);
      const glint = disc('#ffffff', r * 0.13, Z.pupil + 0.012, look);
      glint.position.x = r * 0.16;
      glint.position.y = r * 0.18;
      ball.add(look);
      g.add(ball);
      const lid = sheet(css(skin[i], 0.86));
      const e = { side, g, ball, look, lid: new Strip(lid, Z.lid), lash: new Strip(sheet(bright[i] > 0.24 ? '#2a1a14' : '#d8c6a4'), Z.lash), under: new Strip(lid, Z.lid - 0.02), line: new Strip(sheet(css(skin[i], 0.5)), Z.lash - 0.025) };
      g.add(e.lid.mesh, e.lash.mesh, e.under.mesh, e.line.mesh);
      const brow = new T.Group();
      e.browCut = new Piece(brow, sheet(browColor), 0, 0.022);
      e.browCut.cut(-r * 1.02, r * 1.02, (x) => 0.075 * (1 - (x / r) ** 2) + 0.055, (x) => 0.075 * (1 - (x / r) ** 2) - 0.055 * (1 + 0.5 * side * (x / r) * -1));
      e.brow = brow;
      g.add(brow);
      this.face.add(g);
      return e;
    });

    // two rounds of pink paper: they swell with a puff, and lift with a grin
    this.cheeks = [-1, 1].map((side) => {
      const g = new T.Group();
      g.position.set(side * (eye.x + 0.2), mix(-eye.r, -mouth.y, 0.55), curl(eye.x + 0.2));
      disc(CREAM, 0.215, Z.cheek - 0.012, g);
      disc('#f08d86', 0.19, Z.cheek, g);
      this.face.add(g);
      return g;
    });

    // the lolly stick
    const wood = new T.MeshStandardMaterial({ color: '#dcb47c', roughness: 0.7, envMapIntensity: 0.5 });
    const stick = new T.Mesh(new T.BoxGeometry(0.2, 3.4, 0.05), wood);
    stick.position.set(0, (-(box.bottom - box.top) / 2) * scale - 1.2, -0.06);
    stick.castShadow = stick.receiveShadow = true;
    this.pivot.add(stick);
  }

  /** A whole cut-out card, with enough points in it to curl and flop. */
  layer(material, z) {
    const g = new T.PlaneGeometry(WIDE, WIDE, 12, 12);
    g.translate(0, TOP - WIDE / 2, 0);
    const m = new T.Mesh(g, material);
    m.userData.z = z;
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    this.face.add(m);
    return m;
  }

  setShells() {}

  update(c, dt) {
    this.time += dt;
    this.head(c, dt);
    this.eyes.forEach((e, i) => this.eye(e, i, c));
    this.mouth(c);
    this.cheeks.forEach((g, i) => {
      const size = Math.max(c.puff[i] * 1.5, 0.95 * step(0.35, 0.6, c.cheek[i]));
      g.visible = size > 0.05;
      g.scale.set(size, size, 1);
    });
  }

  head(c, dt) {
    const h = c.head;
    // a flat card turned as far as a head would vanish
    this.pivot.rotation.set(h.x * 0.75, clamp(h.y, -0.75, 0.75) * 0.9, h.z, 'YXZ');
    this.pivot.position.set(c.move.x, c.move.y, c.move.z);
    // the top of the card lags behind a quick nod or turn, then settles
    const f = this.flop;
    const speed = clamp((h.x + Math.abs(h.y) * 0.5 - f.was) / Math.max(dt, 0.004), -6, 6);
    f.was = h.x + Math.abs(h.y) * 0.5;
    const s = Math.min(dt, 0.033);
    f.v += (-f.x * 260 - f.v * 13 - speed * 9) * s;
    f.x = clamp(f.x + f.v * s, -0.35, 0.35);
    for (const m of [this.card, this.plate]) {
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const over = Math.max(0, p.getY(i) - 0.75);
        p.setZ(i, m.userData.z + curl(p.getX(i)) + (m === this.card ? f.x * over * over : 0));
      }
      p.needsUpdate = true;
    }
    this.card.geometry.computeVertexNormals();
  }

  eye(e, i, c) {
    const r = this.parts.eye.r;
    const { side } = e;
    const shut = clamp(c.blink[i]);
    const wide = c.wide[i] * (1 - shut);
    e.ball.scale.set(1 + 0.12 * wide, 1 + 0.2 * wide, 1);
    e.look.position.set(clamp(c.lookX * 1.5, -1, 1) * r * 0.36, clamp(c.lookY * 1.7, -1, 1) * r * 0.34, 0);
    e.look.scale.setScalar(1 - 0.16 * wide);

    // lids are half discs; the lid line slides down the eye, tilts with anger or worry, and shuts in a curve
    const R = r + 0.05;
    const arc = (x) => Math.sqrt(Math.max(0, R * R - x * x));
    const low = clamp(0.1 + c.squint[i] * 0.5 + c.cheek[i] * 0.22 + c.smile[i] * 0.1 - wide * 0.2, 0, 0.6) * (1 - shut) + shut * (0.12 + 0.42 * Math.max(c.smile[i], c.cheek[i]));
    const high = mix(Math.min(0.84 - low, clamp(0.2 + c.squint[i] * 0.22 + c.browDown[i] * 0.22 - c.browUp[i] * 0.14 - wide * 0.3 - c.lookY * 0.25, 0, 0.62)), 1 - low, shut);
    const tilt = (c.browDown[i] * 0.34 - c.browInner * 0.3) * (1 - shut); // + is down towards the nose
    // both are parts of an arc from the top (1) to the bottom (-1)
    const bow = (t) => (x) => arc(x) * t;
    const clip = (f) => (x) => clamp(f(x), -arc(x), arc(x));
    const lidLine = clip((x) => bow(1 - 2 * high)(x) + tilt * x * side);
    const underLine = clip(bow(-1 + 2 * low));
    e.lid.cut(-R, R, (x) => arc(x), lidLine);
    e.under.cut(-R, R, underLine, (x) => -arc(x));
    const lash = 0.045 + 0.02 * shut;
    e.lash.cut(-R - 0.02, R + 0.02, (x) => lidLine(x) + lash * 0.5, (x) => lidLine(x) - lash * 0.5);
    e.line.cut(-R, R, (x) => underLine(x) + 0.012, (x) => underLine(x) - 0.012);

    const up = c.browUp[i];
    const down = c.browDown[i];
    e.brow.position.set(-side * 0.05 * down, r + 0.13 + 0.26 * up - 0.13 * down + 0.05 * wide, Z.brow);
    e.brow.rotation.z = side * (0.42 * down - 0.4 * c.browInner - 0.1 * up) + side * -0.08;
  }

  mouth(c) {
    const m = this.parts.mouth;
    const smile = (c.smile[0] + c.smile[1]) / 2;
    const open = clamp(c.jaw * 0.62 + c.lowerDown * 0.12 + smile * c.upperUp * 0.1, 0, 0.62);
    const w = m.w * (1 + 0.32 * smile + 0.25 * c.stretch - 0.52 * c.pucker + 0.12 * (c.frown[0] + c.frown[1]) * 0.5);
    const mx = m.x + c.mouthX * 0.16;
    const puff = (c.puff[0] + c.puff[1]) * 0.02;
    const corner = [0, 1].map((i) => c.smile[i] * 0.27 - c.frown[i] * 0.24 + c.sneer[i] * 0.05 + 0.02);
    const my = -m.y - smile * 0.05 + (c.frown[0] + c.frown[1]) * 0.05;
    const t = (x) => clamp((x - mx) / w, -1, 1);
    const line = (x) => my + corner[t(x) < 0 ? 0 : 1] * Math.abs(t(x)) ** 1.8 + 0.03 * c.upperUp * (1 - t(x) ** 2);
    const round = mix(3.2, 2, c.pucker); // an "ooh" is round, a shout is a box
    const lift = open * 0.42 * c.pucker;
    const upper = (x) => line(x) + lift * Math.sqrt(1 - t(x) ** 2);
    const lower = (x) => line(x) - (open - lift) * (1 - Math.abs(t(x)) ** round);

    this.hole.cut(mx - w, mx + w, (x) => upper(x) + 0.01, (x) => lower(x) - 0.03);
    const bite = clamp((smile * 0.8 + c.upperUp + c.stretch * 0.5 + open) * (1 - c.pucker)) * 0.15;
    this.teeth.mesh.visible = open > 0.03 && bite > 0.02;
    this.teeth.cut(mx - w * 0.84, mx + w * 0.84, upper, (x) => Math.max(lower(x), upper(x) - bite * (1 - 0.35 * Math.abs(t(x)))));

    // the jaw keeps its own bit of picture and drops with it; the hinge tips it forward
    const jw = m.w * 0.98;
    const chin = -m.y - 0.5;
    const drop = open - lift;
    const top = (x) => Math.min(lower(clamp(x, mx - w, mx + w)), -m.y + 0.1 - drop * 0.2);
    this.jaw.cut(m.x + c.mouthX * 0.1 - jw, m.x + c.mouthX * 0.1 + jw, top, (x) => chin - drop + 0.16 * Math.abs((x - m.x) / jw) ** 3 - puff, { slip: drop, tip: 0.05 + 0.2 * drop });
    this.brads.forEach((b, i) => b.position.set(m.x + (i ? 1 : -1) * (jw - 0.075) + c.mouthX * 0.1, -m.y - 0.3 - drop * 0.75, Z.jaw + 0.06 + curl(jw)));

    // the tongue lies in the mouth, or hangs right out
    const tw = w * 0.58;
    this.tongue.back.mesh.visible = this.tongue.face.mesh.visible = open > 0.14;
    const heap = (x) => Math.sqrt(Math.max(0, 1 - ((x - mx) / tw) ** 2));
    this.tongue.cut(mx - tw, mx + tw, (x) => lower(mx) + open * 0.34 * heap(x), (x) => lower(mx) - 0.02 - 0.02 * heap(x));
    const out = clamp(c.tongue);
    this.lolling.back.mesh.visible = this.lolling.face.mesh.visible = out > 0.05;
    const lw = w * 0.42;
    const swing = Math.sin(this.time * 5) * 0.02;
    this.lolling.cut(mx - lw + swing, mx + lw + swing, () => lower(mx) + 0.09, (x) => lower(mx) - (0.1 + 0.3 * out) * Math.sqrt(Math.max(0, 1 - Math.abs((x - mx - swing) / lw) ** 2.4)));

    const fat = 0.05 + 0.055 * c.pucker - 0.018 * c.press;
    const thin = (x) => 0.35 + 0.65 * Math.sqrt(1 - t(x) ** 2);
    this.upperLip.cut(mx - w - 0.03, mx + w + 0.03, (x) => upper(x) + fat * thin(x), (x) => upper(x) - 0.012);
    this.lowerLip.cut(mx - w, mx + w, (x) => lower(x) + 0.012, (x) => lower(x) - fat * thin(x));
  }

  /** Let go of the picture. */
  dispose() {
    this.root.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) {
        if (o.material.map !== fibres) o.material.map?.dispose();
        o.material.dispose();
      }
    });
    this.parts = null;
  }
}
