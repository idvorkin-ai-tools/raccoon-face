// "How it works": the site's own tracker, motion code and puppets, side by side with the numbers between them.
import './unframed.js';
import { Mask } from './mask.js';
import { Idle, Motion, NAMES, between, chase, controls } from './motion.js';
import { Raccoon } from './raccoon.js';
import { SCORED, moved, routes } from './routes.js';
import { clamp, mix, step } from './sculpt.js';
import { Stage } from './stage.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- the list of scores

const all = routes();
const labelOf = NAMES.map((n, i) => {
  const r = all.find((r) => r.scores.includes(i));
  return r.label + (r.scores.length < 2 ? '' : r.scores[0] === i ? ', left' : ', right');
});
const fateOf = NAMES.map((n, i) => all.find((r) => r.scores.includes(i)).fate);
const toOf = NAMES.map((n, i) => all.find((r) => r.scores.includes(i)).to);
const bars = [];

const GROUPS = [
  ['lost', 'Lost', 'Nothing on the raccoon moves.'],
  ['faint', 'Hardly seen', 'They arrive, but change under 1% of the raccoon’s picture.'],
  ['kept', 'Kept', 'You can see these on the raccoon.'],
];
for (const [fate, title, about] of GROUPS) {
  const group = make('div', {}, make('h3', { textContent: title }), make('p', { textContent: about }));
  group.dataset.fate = fate;
  for (const r of all.filter((r) => r.fate === fate)) {
    const to = r.to ? `→ ${r.to}` : 'stops here';
    const name = make('span', {}, r.label, make('small', { textContent: r.merged ? `${to} (left and right share a control)` : to }));
    const buttons = make('div', {}, ...r.scores.map((i, side) => {
      const b = make('button', { className: 'bar' }, make('b', { textContent: r.scores.length < 2 ? '' : 'LR'[side] }));
      b.setAttribute('aria-label', `Send only: ${labelOf[i]}`);
      b.setAttribute('aria-pressed', false);
      b.addEventListener('click', () => test(i));
      return (bars[i] = b);
    }));
    group.append(make('div', { className: 'score' }, name, buttons));
  }
  $('list').append(group);
}

// ---------------------------------------------------------------- what is on show

const poses = await (await fetch(new URL('../samples/head.json', import.meta.url))).json();
const rest = poses[0];
const STORY = {
  rest: ['Rest', 'Every score is measured from this resting face.'],
  smile: ['Smile', 'Both puppets smile. Two scores and most of a face are enough for that.'],
  wink: ['Wink', 'One eyelid down: it reaches both puppets.'],
  brows: ['Brows up', 'Both puppets raise their brows. The raccoon’s ears go up too.'],
  lips: ['Lips rolled in', 'The scores see it and the Mask copies it. The raccoon hardly changes.'],
  puff: ['Cheeks puffed', 'The points barely move and the score stays at 0. Neither puppet puffs.'],
  open: ['Mouth open', 'Both puppets open their mouths.'],
  tongue: ['Tongue out', 'The scores are almost the same as for an open mouth. Neither puppet can tell.'],
};

let mode = 'sample'; // or 'camera'
let pose = rest;
let from = rest;
let since = 0; // when `pose` was chosen
let held = calm; // by a tap: the tour stops
let one = null; // {score, left}: a single score sent by hand, and its seconds left
const HOLD = 3200;

function choose(next, t = performance.now()) {
  from = pose;
  pose = next;
  since = t;
  for (const b of $('poses').children) b.setAttribute('aria-pressed', b.dataset.pose === pose.name);
}
for (const p of poses) {
  const b = make('button', { className: 'chip', textContent: STORY[p.name][0] });
  b.dataset.pose = p.name;
  b.addEventListener('click', () => {
    held = true;
    letGo();
    choose(p);
  });
  $('poses').append(b);
}
choose(rest);

/** The sample between two poses, in the shape the tracker gives. */
function sampleAt(t) {
  const k = calm ? 1 : step(0, 450, t - since);
  const shapes = {};
  for (const n of new Set([...Object.keys(from.shapes), ...Object.keys(pose.shapes)])) shapes[n] = mix(from.shapes[n] ?? 0, pose.shapes[n] ?? 0, k);
  return {
    shapes, points: pose.points.map((v, i) => mix(from.points[i], v, k)),
    frame: { t, b: pose.b.map((v, i) => mix(from.b[i], v, k)), q: rest.q, p: rest.p },
  };
}

const sample = new Motion();
sample.prepare({ neutral: rest.b, frames: [rest] });
const live = new Motion();
const single = new Motion();
single.prepare({ neutral: NAMES.map(() => 0), frames: [{ p: [0, 0, 0] }] });

function test(i) {
  if (one?.score === i) return letGo();
  letGo();
  one = { score: i, left: 4 };
  bars[i].setAttribute('aria-pressed', true);
}
function letGo() {
  if (one) bars[one.score].setAttribute('aria-pressed', false);
  one = null;
}

// ---------------------------------------------------------------- the camera

let stream = null;
let tracker = null;
let seen = -Infinity;
async function start() {
  const go = $('go');
  if (stream) return stop();
  go.disabled = true;
  go.textContent = 'Starting the camera…';
  $('trouble').hidden = true;
  let told = 'The face tracker did not load. Check the connection and try again.';
  try {
    const t = await import('./tracker.js');
    try {
      stream = await t.openCamera($('camera'));
    } catch (err) {
      told = t.cameraTrouble(err);
      throw err;
    }
    go.textContent = 'Loading the face tracker…';
    tracker ??= await t.Tracker.load(new URLSearchParams(location.search).get('tracker') === 'cpu' ? 'CPU' : 'GPU');
    stream.getVideoTracks()[0].addEventListener('ended', stop);
    live.reset();
    tracker.points = null;
    seen = -Infinity;
    letGo();
    mode = 'camera';
    $('camera').hidden = false;
    $('poses').hidden = true;
    go.textContent = 'Turn off the camera';
  } catch (err) {
    console.warn(err);
    stop();
    $('trouble').textContent = told;
    $('trouble').hidden = false;
    go.textContent = 'Try again';
  }
  go.disabled = false;
}
function stop() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  mode = 'sample';
  $('camera').srcObject = null;
  $('camera').hidden = true;
  $('poses').hidden = false;
  $('go').textContent = 'Use my face';
  choose(rest);
}
$('go').addEventListener('click', start);
// iOS pauses the picture when the page is away
document.addEventListener('visibilitychange', () => !document.hidden && stream && $('camera').play().catch(() => {}));

// ---------------------------------------------------------------- drawing

const stage = new Stage(document.createElement('canvas'));
const raccoon = new Raccoon('igor');
raccoon.setShells(12); // the picture is small
const mask = await Mask.load();
const panes = Object.fromEntries(['face', 'raccoon', 'mask'].map((id) => [id, { el: $(id), canvas: $(id).querySelector('canvas') }]));
function measure() {
  const all = Object.values(panes);
  for (const p of all) Object.assign(p, { w: p.el.clientWidth, h: p.el.clientHeight });
  stage.resize(Math.max(...all.map((p) => p.w)), Math.max(...all.map((p) => p.h)));
  const dpr = stage.renderer.getPixelRatio();
  for (const p of all) {
    p.canvas.width = Math.round(p.w * dpr);
    p.canvas.height = Math.round(p.h * dpr);
  }
}
new ResizeObserver(measure).observe($('panes'));
measure();

/** One stage draws all three: each picture is copied to its own canvas. */
function draw(puppet, { canvas, w, h }) {
  const { renderer } = stage;
  stage.show(puppet);
  stage.frame(w, h);
  renderer.setViewport(0, 0, w, h);
  stage.render();
  const from = renderer.domElement;
  const x = canvas.getContext('2d');
  x.globalCompositeOperation = 'copy'; // fur edges are partly see-through: do not let the last picture show
  x.drawImage(from, 0, from.height - canvas.height, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  x.globalCompositeOperation = 'source-over';
}

/** `at` turns the tracker's 0..1 into the canvas's pixels. */
function dots(canvas, count, at) {
  const x = canvas.getContext('2d');
  const r = canvas.width / panes.face.w;
  for (const gold of [false, true]) {
    x.fillStyle = gold ? '#ffc56b' : 'rgba(255, 246, 226, .78)';
    x.strokeStyle = 'rgba(20, 11, 6, .55)';
    x.lineWidth = r * 0.5;
    const size = r * (gold ? 1.25 : 0.85) * (panes.face.w > 300 ? 1.5 : 1);
    x.beginPath();
    for (let i = 0; i < count; i++) {
      if (SCORED.has(i) !== gold) continue;
      const [px, py] = at(i);
      x.moveTo(px + size, py);
      x.arc(px, py, size, 0, 7);
    }
    x.stroke();
    x.fill();
  }
}

function drawFace(now) {
  const { canvas } = panes.face;
  const { width: W, height: H } = canvas;
  if (mode === 'sample') {
    mask.hold(now.shapes);
    draw(mask, panes.face);
    // the points were found on a square picture of the same height
    return dots(canvas, now.points.length / 2, (i) => [W / 2 + (now.points[i * 2] - 0.5) * H, now.points[i * 2 + 1] * H]);
  }
  canvas.getContext('2d').clearRect(0, 0, W, H);
  const { videoWidth: vw, videoHeight: vh } = $('camera');
  const p = tracker?.points;
  if (!p || !vw) return undefined;
  const s = Math.max(W / vw, H / vh); // as object-fit: cover does
  return dots(canvas, p.length, (i) => [W / 2 + (p[i].x - 0.5) * vw * s, H / 2 + (p[i].y - 0.5) * vh * s]);
}

// ---------------------------------------------------------------- words under the pictures

const say = (text) => $('caption').textContent !== text && ($('caption').textContent = text);
const names = (list) => list.slice(0, 3).map((i) => labelOf[i]).join('; ') + (list.length > 3 ? `; and ${list.length - 3} more` : '');
let nextWords = 0;
function tell(t, values, there) {
  if (one) return say(`Only “${labelOf[one.score]}”, at full. ${toOf[one.score] ? `Raccoon: ${toOf[one.score]}${fateOf[one.score] === 'faint' ? ', but look hard' : ''}.` : 'Raccoon: nothing moves.'} Mask: ${onMask(one.score) ? 'moves' : 'nothing moves'}.`);
  if (mode === 'sample') return say(STORY[pose.name][1]);
  if (!there) return say('Looking for a face…');
  if (live.warmup) return say('Relax your face for a second: this sets your resting face.');
  if (t < nextWords) return undefined;
  nextWords = t + 400;
  const moving = values.map((v, i) => [v, i]).filter(([v]) => v > 0.25).sort(([a], [b]) => b - a).map(([, i]) => i);
  const gone = moving.filter((i) => fateOf[i] !== 'kept');
  return say(`${moving.length} ${moving.length === 1 ? 'score is' : 'scores are'} moving. ${gone.length ? `Lost or hardly seen: ${names(gone)}.` : 'All of them show on the raccoon.'}`);
}
const alone = { mirror: true, presence: 1 };
/** Does this score move any of GNM's shapes, by itself? */
function onMask(i) {
  const zero = NAMES.map(() => 0);
  const values = zero.with(i, 1);
  const w = (v) => {
    single.toControls(v, { q: [0, 0, 0, 1], p: [0, 0, 0] }, 1 / 30);
    return Array.from(mask.weigh(single.goal, { ...alone, values: v }));
  };
  const before = w(zero);
  return w(values).some((x, s) => Math.abs(x - before[s]) > 0.02);
}

// ---------------------------------------------------------------- the loop

const idle = new Idle();
const now = controls();
const shown = controls();
let presence = 0;
let last = performance.now();
let onScreen = true;
new IntersectionObserver(([e]) => (onScreen = e.isIntersecting)).observe($('panes'));

function frame(t) {
  requestAnimationFrame(frame);
  const dt = clamp((t - last) / 1000, 0.001, 0.1);
  last = t;
  if (!onScreen) return;
  if (one && (one.left -= dt) < 0) letGo(); // dt is capped, so a slow device still sees it through
  if (mode === 'sample' && !held && !one && t - since > HOLD) choose(poses[(poses.indexOf(pose) + 1) % poses.length], t);

  let motion = sample;
  let there = true;
  const picture = mode === 'sample' ? sampleAt(t) : null;
  if (picture) sample.feed(picture.frame);
  else {
    motion = live;
    try {
      const f = tracker.read($('camera'), t);
      if (f) {
        seen = t;
        live.feed(f);
      }
    } catch (err) {
      console.error(err);
      stop();
      $('trouble').textContent = 'The face tracker stopped. Reload the page.';
      $('trouble').hidden = false;
      return;
    }
    there = t - seen < 600;
  }
  if (one) {
    motion = single;
    single.feed({ t, b: NAMES.map((_, i) => (i === one.score ? 1 : 0)), q: [0, 0, 0, 1], p: [0, 0, 0] });
  }

  presence += ((there || one ? 1 : 0) - presence) * (1 - Math.exp(-dt / (there ? 0.12 : 0.45)));
  chase(now, motion.goal, dt);
  between(idle.tick(dt), now, presence, shown);
  drawFace(picture);
  raccoon.update(shown, dt);
  draw(raccoon, panes.raccoon);
  mask.update(shown, dt, { values: motion.values, mirror: true, presence });
  draw(mask, panes.mask);
  motion.values.forEach((v, i) => bars[i].style.setProperty('--v', (v * presence).toFixed(3)));
  tell(t, motion.values, there);
}
requestAnimationFrame(frame);

// For the tests.
window.how = { routes: all, moved, stage, raccoon, mask, sample, live, get mode() { return mode; }, get presence() { return presence; }, get tracker() { return tracker; }, get pose() { return pose.name; }, get shown() { return shown; } };
document.body.dataset.ready = '';
