// A page for tests: no camera, no clock.
//   pose(who, controls)       hold one pose
//   track(url, t)             run the tracker on one picture, as if filmed at t ms
//   follow(frames, upTo, who) feed tracked frames to the motion code and draw the last
import { Raccoon } from './raccoon.js';
import { Stage } from './stage.js';
import { Motion, chase, controls } from './motion.js';

const stage = new Stage(document.getElementById('stage'));
const made = {};
const puppet = async (who) => {
  if (!made[who]) made[who] = who === 'mask' ? await (await import('./mask.js')).Mask.load() : new Raccoon(who);
  stage.show(made[who]);
  made[who].setShells(16);
  return made[who];
};
const draw = () => {
  const t0 = performance.now();
  stage.render();
  stage.renderer.getContext().finish();
  return performance.now() - t0;
};

window.pose = async (who, change = {}, { head = [0, 0, 0] } = {}) => {
  const p = await puppet(who);
  const c = Object.assign(controls(), structuredClone(change));
  c.head.set(...head);
  p.time = 0;
  // let the springs settle
  for (let i = 0; i < 90; i++) p.update(c, 1 / 60, { values: null, mirror: true, presence: 1 });
  return draw();
};

// paper(url, spots or null, person or null): make made.paper; nulls ask the face finder
let people;
window.paper = async (url, spots, person) => {
  const { cut, open, People } = await import('./picture.js');
  const { Paper } = await import('./paper.js');
  const picture = await open(await (await fetch(url)).blob());
  let found = {};
  if (!spots || person === null) {
    people ??= await People.load();
    const t0 = performance.now();
    found = await people.look(picture);
    spots ??= found.spots;
    if (!spots) return { found, size: [picture.width, picture.height] };
    found.close = people.isPerson(picture, spots);
    found.ms = performance.now() - t0;
    person ??= found.person || found.close;
  }
  const t0 = performance.now();
  const parts = cut(picture, spots, person);
  const ms = performance.now() - t0;
  made.paper?.dispose();
  made.paper = new Paper(parts);
  return { found, person, ms, size: [picture.width, picture.height], eye: parts.eye, mouth: parts.mouth };
};

let tracker;
window.track = async (url, t) => {
  tracker ??= await (await import('./tracker.js')).Tracker.load('CPU');
  const img = new Image();
  img.src = url;
  await img.decode();
  return tracker.see(img, t);
};

let motion;
let now;
let at;
window.follow = async (frames, upTo, whos, fresh) => {
  if (fresh || !motion) {
    motion = new Motion();
    now = controls();
    at = 0;
  }
  const out = {};
  const stepTo = [];
  for (; at <= upTo; at++) {
    if (frames[at]) motion.feed(frames[at]);
    chase(now, motion.goal, 1 / 24);
    stepTo.push(structuredClone({ ...now, head: now.head.toArray().slice(0, 3) }));
  }
  for (const who of whos) {
    const p = await puppet(who);
    for (const s of stepTo) {
      const c = Object.assign(controls(), structuredClone(s));
      c.head = controls().head.set(...s.head);
      p.update(c, 1 / 24, { values: motion.values, mirror: true, presence: 1 });
    }
    draw();
    out[who] = document.getElementById('stage').toDataURL('image/jpeg', 0.92);
  }
  return { out, goal: JSON.parse(JSON.stringify({ ...motion.goal, head: motion.goal.head.toArray().slice(0, 3) })) };
};
window.ready = true;
