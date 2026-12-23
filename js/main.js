// The page: buttons, the clock, and one loop that goes face, controls, picture.
import { Raccoon } from './raccoon.js';
import { Stage } from './stage.js';
import { Idle, Motion, between, chase, controls } from './motion.js';
import { LONGEST, Take, save } from './recorder.js';

// The policy forbids framing where the host sends headers; this covers the rest.
if (window.top !== window) {
  document.body.replaceChildren('Open this page in its own tab.');
  throw new Error('framed');
}

const $ = (id) => document.getElementById(id);
const body = document.body;
const params = new URLSearchParams(location.search);

const stage = new Stage($('stage'));
const cast = {};
const live = new Motion();
const replay = new Motion();
const idle = new Idle();
const now = controls(); // where the puppet is heading, eased
const shown = controls(); // that, blended with idling
let motion = live;
let who = 'igor';
let tracker = null;
let stream = null;
let take = null;
let playing = null; // {take, start, next}
let seen = -Infinity; // when a face was last there, in loop time
let presence = 0; // 0 idling, 1 following a face

const setState = (s) => (body.dataset.state = s);
const state = () => body.dataset.state;
body.dataset.camera = 'off';

async function show(name) {
  if (name === 'paper' && !cast.paper) return (await paper()).choose();
  who = name;
  for (const b of $('cast').children) b.setAttribute('aria-checked', b.dataset.who === name);
  if (!cast[name]) {
    if (name === 'mask') {
      const { Mask } = await import('./mask.js');
      cast.mask ??= await Mask.load();
    } else cast[name] = new Raccoon(name);
    cast[name].setShells(LEVELS[level].shells);
  }
  if (who === name) stage.show(cast[name]);
  $('tools').hidden = who !== 'paper';
}

let picker;
/** The paper puppet's picture, asked for the first time someone wants it. */
async function paper() {
  const { Picker } = await import('./picker.js');
  return (picker ??= new Picker({
    made(puppet) {
      const old = cast.paper;
      cast.paper = puppet;
      show('paper').then(() => old?.dispose());
      say('Now make a face.');
    },
  }));
}
function removePicture() {
  picker.remove();
  const old = cast.paper;
  delete cast.paper;
  show('igor').then(() => old?.dispose());
  say('The picture is gone.');
}

// ---------------------------------------------------------------- quality

const LEVELS = [{ shells: 16, scale: 1 }, { shells: 12, scale: 0.85 }, { shells: 9, scale: 0.7 }, { shells: 6, scale: 0.55 }];
let level = 0;
const pace = { sum: 0, n: 0, before: 0, settled: params.has('level') };
function setLevel(n) {
  level = n;
  for (const p of Object.values(cast)) p.setShells(LEVELS[n].shells);
  stage.scale = LEVELS[n].scale;
  stage.resize();
}
/** Slow for two seconds: draw less. If that did not help, the cause is elsewhere (low power mode holds 30 a second), so put it back. */
function watchPace(dt) {
  if (pace.settled || document.hidden || dt > 0.5) return;
  pace.sum += dt;
  if (++pace.n < 30 || pace.sum < 2) return;
  const mean = pace.sum / pace.n;
  pace.sum = pace.n = 0;
  if (pace.before) {
    if (mean > pace.before * 0.92) {
      setLevel(level - 1);
      pace.settled = true;
      return;
    }
    pace.before = 0;
  }
  if (mean > 0.022 && level < LEVELS.length - 1) {
    pace.before = mean;
    setLevel(level + 1);
  }
}

// ---------------------------------------------------------------- the loop

let last = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(Math.max((t - last) / 1000, 0.001), 0.1);
  watchPace((t - last) / 1000);
  last = t;

  let f;
  if (playing) f = nextOfTake(t);
  else if (tracker && stream) f = readCamera(t);
  if (f) {
    seen = t;
    motion.feed(f);
  }

  const there = t - seen < 600;
  presence += ((there ? 1 : 0) - presence) * (1 - Math.exp(-dt / (there ? 0.12 : 0.45)));
  chase(now, motion.goal, dt);
  between(idle.tick(dt), now, presence, shown);
  cast[who]?.update(shown, dt, { values: motion.values, mirror: motion.mirror, presence });
  stage.render();
  tellClock(t, there);
}

function readCamera(t) {
  let f;
  try {
    f = tracker.read($('camera'), t);
  } catch (err) {
    console.error(err);
    say('The face tracker stopped. Reload the page.', 6000);
    tracker = null;
    return null;
  }
  if (f && state() === 'recording') {
    take.add(f);
    if (take.length >= LONGEST) stopRecording();
  }
  return f;
}

// ---------------------------------------------------------------- words on screen

let toastUntil = 0;
function say(text, ms = 2600) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastUntil = performance.now() + ms;
}
const clockText = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
let lost = false;
function tellClock(t, there) {
  const text = state() === 'recording' ? clockText(take.length) : 'Record';
  if ($('clock').textContent !== text) $('clock').textContent = text;
  if (t > toastUntil && !lost) $('toast').hidden = true;
  const missing = !playing && tracker && stream && t - seen > 2500 && t > toastUntil;
  if (missing && !lost) {
    $('toast').textContent = 'Looking for a face';
    $('toast').hidden = false;
  }
  if (lost && !missing && t > toastUntil) $('toast').hidden = true;
  lost = missing;
}

// ---------------------------------------------------------------- camera

async function start() {
  const go = $('go');
  go.disabled = true;
  go.textContent = 'Starting the camera…';
  $('trouble').hidden = true;
  try {
    const t = await import('./tracker.js');
    try {
      stream = await t.openCamera($('camera'));
    } catch (err) {
      throw Object.assign(new Error(t.cameraTrouble(err)), { told: true });
    }
    go.textContent = 'Waking the raccoon…';
    tracker ??= await t.Tracker.load(params.get('tracker') === 'cpu' ? 'CPU' : 'GPU');
    stream.getVideoTracks()[0].addEventListener('ended', cameraEnded);
    live.reset();
    motion = live;
    seen = -Infinity;
    body.dataset.camera = 'on';
    pace.sum = pace.n = 0;
    setState('live');
    navigator.wakeLock?.request('screen').catch(() => {});
  } catch (err) {
    closeCamera();
    if (!err.told) console.error(err);
    $('trouble').textContent = err.told ? err.message : 'The face tracker did not load. Check the connection and try again.';
    $('trouble').hidden = false;
  }
  go.disabled = false;
  go.textContent = $('trouble').hidden ? 'Turn on the camera' : 'Try again';
}

function closeCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $('camera').srcObject = null;
  body.dataset.camera = 'off';
}

/** iOS stops the camera when the page is away for long. Ask for it back. */
function cameraEnded() {
  if (state() === 'recording') stopRecording();
  closeCamera();
  stopPlaying();
  setState('start');
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (state() === 'recording') stopRecording();
    return;
  }
  last = performance.now();
  pace.sum = pace.n = 0;
  if (!stream) return;
  if (stream.getVideoTracks()[0].readyState === 'ended') cameraEnded();
  else $('camera').play().catch(() => {});
  navigator.wakeLock?.request('screen').catch(() => {});
});

// ---------------------------------------------------------------- takes

function startRecording() {
  stopPlaying();
  take = new Take(who);
  setState('recording');
}
function stopRecording() {
  setState('live');
  if (!take?.frames.length) {
    take = null;
    say('No face was seen, so nothing was recorded.');
  } else take.neutral = Array.from(live.neutral);
  showTake();
}
function showTake() {
  $('take').hidden = !take;
  if (take) $('took').textContent = clockText(take.length);
  $('play').textContent = playing ? 'Stop' : 'Play';
}
function play() {
  replay.prepare(take);
  playing = { take, start: null, next: 0 };
  motion = replay;
  showTake();
}
function stopPlaying() {
  if (!playing) return;
  playing = null;
  motion = live;
  if (!stream) seen = -Infinity;
  showTake();
}
function nextOfTake(t) {
  playing.start ??= t;
  const at = t - playing.start;
  const { frames } = playing.take;
  let f;
  while (playing.next < frames.length && frames[playing.next].t <= at) {
    f = frames[playing.next++];
    replay.feed(f);
  }
  if (playing.next >= frames.length && at > frames.at(-1).t + 400) stopPlaying();
  if (f) seen = t;
  return undefined; // already fed
}

async function openFile(file) {
  try {
    take = Take.parse(await file.text());
  } catch (err) {
    $('trouble').textContent = err.message;
    $('trouble').hidden = false;
    return;
  }
  $('trouble').hidden = true;
  setState('live');
  // the file has no picture in it, so without one of your own a sample plays the part
  if (take.character === 'paper' && !cast.paper) await (await paper()).sample('monster');
  await show(take.character);
  play();
}

// ---------------------------------------------------------------- buttons

$('go').addEventListener('click', start);
$('open').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => {
  if (e.target.files[0]) openFile(e.target.files[0]);
  e.target.value = '';
});
$('cast').addEventListener('click', (e) => {
  const name = e.target.dataset.who;
  if (name) show(name).catch((err) => {
    console.error(err);
    say('That one did not load.');
    show('igor');
  });
});
$('other').addEventListener('click', () => picker.choose());
$('adjust').addEventListener('click', () => picker.adjust());
$('remove').addEventListener('click', removePicture);
$('record').addEventListener('click', () => {
  if (state() === 'recording') stopRecording();
  else if (stream) startRecording();
  else setState('start'); // watching a file with the camera off
});
$('play').addEventListener('click', () => (playing ? stopPlaying() : play()));
$('save').addEventListener('click', async () => {
  const how = await save(take);
  if (how !== 'cancelled') say(how === 'shared' ? 'Saved.' : 'Saved to your downloads.');
});
$('drop').addEventListener('click', () => {
  stopPlaying();
  take = null;
  showTake();
  if (!stream) setState('start');
});
$('reset').addEventListener('click', () => {
  live.reset();
  say('Relax your face for a second.');
});
$('hide').addEventListener('click', () => {
  $('me').hidden = true;
  $('unhide').hidden = false;
});
$('unhide').addEventListener('click', () => {
  $('me').hidden = false;
  $('unhide').hidden = true;
});
addEventListener('resize', () => stage.resize());

// For the tests, and for looking under the hood on a phone.
window.raccoon = {
  live, replay, shown, show, stage, setLevel, get tracker() { return tracker; }, get level() { return level; }, get take() { return take; },
  get playing() { return !!playing; }, get presence() { return presence; }, get picker() { return picker; }, get puppet() { return cast[who]; }, openFile,
};

if (params.has('level')) level = Number(params.get('level'));
const first = params.get('who');
if (first === 'paper') await (await paper()).sample('monster');
else await show(['larry', 'mask'].includes(first) ? first : 'igor');
setLevel(level);
requestAnimationFrame(frame);
body.dataset.ready = '';
// Have the big files at hand before the button is pressed.
setTimeout(() => {
  for (const f of ['vendor/mediapipe-0.10.35/vision_wasm_internal.wasm', 'models/face_landmarker.task']) fetch(f, { priority: 'low' }).then((r) => r.arrayBuffer()).catch(() => {});
}, 1200);
