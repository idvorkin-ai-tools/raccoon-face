// The room: lamp light, a blurred attic behind, and the camera that frames the head.
import * as T from './three.js';

/** What the glasses, eyes and claw reflect: a dark room, a warm lamp, a cool window. */
function reflections(renderer) {
  const room = new T.Scene();
  room.background = new T.Color('#20140d');
  const panel = (color, power, size, at) => {
    const m = new T.Mesh(new T.PlaneGeometry(...size), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel('#ffd9a0', 14, [2.2, 1.6], [4, 3.4, 3.6]);
  panel('#ffcf98', 3, [5, 2], [-4, 3, 3]);
  panel('#7fa6d8', 5, [1.8, 3], [-5, 1.5, -2]);
  panel('#8a5a34', 1.2, [12, 12], [0, -5, 0]);
  const pm = new T.PMREMGenerator(renderer);
  const map = pm.fromScene(room, 0.03).texture;
  pm.dispose();
  return map;
}

/** The attic, out of focus. Drawn small, so the browser's own scaling does the blurring. */
function attic() {
  const W = 512;
  const c = document.createElement('canvas');
  c.width = c.height = W;
  const x = c.getContext('2d');
  const fill = (color, ...r) => {
    x.fillStyle = color;
    x.fillRect(...r);
  };
  fill('#26384c', 0, 0, W, W);
  for (let i = 0; i < 9; i++) fill(i % 2 ? '#5a3a20' : '#51331c', 0, 330 + i * 21, W, 22);
  // sloping roof beams
  x.lineWidth = 34;
  for (const [a, b, col] of [[-40, 230, '#5b3a20'], [70, 330, '#482c17']]) {
    x.strokeStyle = col;
    x.beginPath();
    x.moveTo(a, 250);
    x.lineTo(b, -30);
    x.stroke();
    x.beginPath();
    x.moveTo(W - a, 250);
    x.lineTo(W - b, -30);
    x.stroke();
  }
  // shelves of books, left
  const books = ['#7b2f25', '#2e5b46', '#a37a35', '#35506e', '#6a4a7a', '#8c5a2e'];
  for (let s = 0; s < 3; s++) {
    let at = 8;
    for (let i = 0; at < 150; i++) {
      const w = 9 + ((i * 7 + s * 5) % 9);
      const h = 34 + ((i * 11 + s * 3) % 18);
      fill(books[(i * 5 + s) % books.length], at, 230 + s * 66 - h, w, h);
      at += w + 1;
    }
    fill('#3b2413', 0, 230 + s * 66, 165, 9);
  }
  // the green armchair, right
  x.fillStyle = '#2d4a30';
  x.beginPath();
  x.roundRect(372, 270, 190, 200, 46);
  x.fill();
  // the lamp
  fill('#8a6233', 424, 150, 7, 150);
  x.fillStyle = '#ffdf9e';
  x.beginPath();
  x.moveTo(398, 78);
  x.lineTo(456, 78);
  x.lineTo(482, 156);
  x.lineTo(372, 156);
  x.fill();
  const glow = x.createRadialGradient(427, 128, 8, 427, 128, 330);
  glow.addColorStop(0, 'rgba(255,196,110,.85)');
  glow.addColorStop(0.25, 'rgba(255,165,80,.38)');
  glow.addColorStop(1, 'rgba(255,140,60,0)');
  x.globalCompositeOperation = 'lighter';
  fill(glow, 0, 0, W, W);
  x.globalCompositeOperation = 'source-over';
  // two trips through a tiny canvas: a wide soft blur that works in every browser
  const small = document.createElement('canvas');
  small.width = small.height = 40;
  const sx = small.getContext('2d');
  sx.imageSmoothingQuality = 'high';
  sx.filter = 'none';
  const mid = document.createElement('canvas');
  mid.width = mid.height = 130;
  const mxx = mid.getContext('2d');
  mxx.imageSmoothingQuality = 'high';
  mxx.drawImage(c, 0, 0, 130, 130);
  sx.drawImage(mid, 0, 0, 40, 40);
  x.imageSmoothingQuality = 'high';
  mxx.drawImage(small, 0, 0, 130, 130);
  x.drawImage(mid, 0, 0, W, W);
  const dark = x.createRadialGradient(W / 2, W * 0.45, W * 0.2, W / 2, W * 0.45, W * 0.75);
  dark.addColorStop(0, 'rgba(12,6,3,.10)');
  dark.addColorStop(1, 'rgba(12,6,3,.72)');
  fill(dark, 0, 0, W, W);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** The desk they sit at. On a tall phone it carries the buttons. */
function desk() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#7a4f2e';
  x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 260; i++) {
    const y = (i * 97) % 256;
    x.strokeStyle = i % 3 ? 'rgba(60,32,14,.13)' : 'rgba(190,130,80,.12)';
    x.lineWidth = 1 + (i % 3);
    x.beginPath();
    x.moveTo(0, y);
    x.bezierCurveTo(150, y + ((i * 13) % 17) - 8, 340, y - ((i * 7) % 15) + 7, 512, y);
    x.stroke();
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  const wood = new T.MeshStandardMaterial({ map: tex, roughness: 0.55, envMapIntensity: 0.5 });
  const g = new T.Group();
  const add = (w, h, d, y, z) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), wood);
    m.position.set(0, y, z);
    m.receiveShadow = true;
    g.add(m);
  };
  add(9, 0.13, 1.6, -2.19, 0.62);
  add(8.6, 3, 0.1, -3.75, 1.2);
  return g;
}

export class Stage {
  constructor(canvas) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    this.renderer = renderer;
    this.scene = new T.Scene();
    this.scene.environment = reflections(renderer);
    this.camera = new T.PerspectiveCamera(24, 1, 1, 40);

    const back = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: attic(), toneMapped: false, depthWrite: false }));
    back.position.z = -5;
    back.renderOrder = -10;
    this.back = back;

    const sky = new T.HemisphereLight('#fff0e2', '#6b5140', 1.35);
    const lamp = new T.DirectionalLight('#ffebd4', 2.7);
    lamp.position.set(2.8, 3.4, 4.6);
    lamp.target.position.set(0, -0.6, 0);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    Object.assign(lamp.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.4, near: 1, far: 12 });
    lamp.shadow.normalBias = 0.04;
    lamp.shadow.bias = -0.0008;
    lamp.shadow.radius = 5;
    const fill = new T.DirectionalLight('#ffdcc0', 0.5);
    fill.position.set(-3.5, 0.6, 4);
    const rim = new T.DirectionalLight('#8fb7f2', 2.0);
    rim.position.set(-3.6, 2.6, -3.2);
    this.scene.add(back, desk(), sky, lamp, lamp.target, fill, rim);

    this.scale = 1; // of the device's pixels; quality() lowers it on slow phones
    this.resize();
  }

  resize(w = innerWidth, h = innerHeight) {
    // never more than 2.6 million pixels, or an iPad would draw four times what a phone does
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2.6e6 / (w * h))) * this.scale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.frame(w, h);
  }

  /** Aim the camera for a picture of this shape. */
  frame(w, h) {
    const cam = this.camera;
    cam.aspect = w / h;
    // Fit the head and its ears with a little air: 2.86 wide, 3.3 tall.
    const half = Math.tan((cam.fov * Math.PI) / 360);
    const tall = Math.max(3.3 / half / 2, 2.86 / half / 2 / cam.aspect);
    // On a tall phone there is room under the chin: aim lower so the head sits high.
    const seen = tall * half * 2;
    this.dist = tall + 0.9;
    this.aim = 0.12 - Math.max(0, seen - 3.3) * 0.17 - 0.22;
    cam.position.set(0, this.aim + 0.12, this.dist);
    cam.lookAt(0, this.aim, 0);
    cam.updateProjectionMatrix();
    const depth = this.dist + 5;
    const size = Math.max(depth * half * 2, depth * half * 2 * cam.aspect) * 1.12;
    this.back.scale.set(size, size, 1);
    this.back.position.y = this.aim;
  }

  show(puppet) {
    if (this.puppet) this.scene.remove(this.puppet.root);
    this.puppet = puppet;
    this.scene.add(puppet.root);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
