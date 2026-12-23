// What becomes of each of the 52 scores on the way to a raccoon. The routes are
// found by asking motion.js, one score at a time, so they cannot drift from it.
import { Motion, NAMES, controls } from './motion.js';

/** The 146 of the tracker's 478 points that its expression model reads: kLandmarksSubsetIdxs in
 * MediaPipe 0.10.35, tasks/cc/vision/face_landmarker/face_blendshapes_graph.cc (Apache 2.0). */
export const SCORED = new Set([
  0, 1, 4, 5, 6, 7, 8, 10, 13, 14, 17, 21, 33, 37, 39, 40, 46, 52, 53, 54, 55, 58, 61, 63, 65, 66, 67, 70, 78, 80, 81, 82, 84, 87, 88, 91, 93, 95,
  103, 105, 107, 109, 127, 132, 133, 136, 144, 145, 146, 148, 149, 150, 152, 153, 154, 155, 157, 158, 159, 160, 161, 162, 163, 168, 172, 173, 176,
  178, 181, 185, 191, 195, 197, 234, 246, 249, 251, 263, 267, 269, 270, 276, 282, 283, 284, 285, 288, 291, 293, 295, 296, 297, 300, 308, 310, 311,
  312, 314, 317, 318, 321, 323, 324, 332, 334, 336, 338, 356, 361, 362, 365, 373, 374, 375, 377, 378, 379, 380, 381, 382, 384, 385, 386, 387, 388,
  389, 390, 397, 398, 400, 402, 405, 409, 415, 454, 466, 468, 469, 470, 471, 472, 473, 474, 475, 476, 477,
]);

/** The part of the raccoon each control moves most, in words. */
export const PARTS = {
  blink: 'eyelids', squint: 'eyelids', wide: 'eyelids', cheek: 'lower eyelids', browUp: 'brows and ears', browDown: 'brows and ears',
  smile: 'mouth, cheeks, whiskers', frown: 'mouth corners, whiskers', sneer: 'nose, whiskers', puff: 'cheeks', browInner: 'brows and ears', jaw: 'jaw',
  pucker: 'lips', stretch: 'width of the mouth', upperUp: 'upper lip', lowerDown: 'lower lip', press: 'height of the mouth', mouthX: 'mouth, nose',
  tongue: 'tongue', lookX: 'eyeballs', lookY: 'eyeballs',
};

/** Scores that reach the raccoon and still change under 1% of its picture at full. tests/how.cjs measures them. */
export const FAINT = [
  'cheekSquintLeft', 'cheekSquintRight', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight',
  'mouthRollLower', 'mouthStretchLeft', 'mouthStretchRight',
];

/** What motion.js makes of 52 values with the head held still. */
export function controlsFor(values) {
  const m = new Motion();
  m.restHead = [0, 0, 0];
  m.toControls(values, { q: [0, 0, 0, 1], p: [0, 0, 0] }, 1 / 30);
  return m.goal;
}
const flat = (c) => Object.entries(c).filter(([n]) => n !== 'head' && n !== 'move')
  .flatMap(([n, v]) => (Array.isArray(v) ? v.map((x, side) => [n, side, x]) : [[n, null, v]]));

/** How many separate numbers steer the raccoon's face. */
export const CONTROL_COUNT = flat(controls()).length;

/** The controls that differ between two sets of values: [{name, side}], side null when there is one for the whole face. */
export function moved(before, after) {
  const a = flat(controlsFor(before));
  return flat(controlsFor(after)).filter(([, , v], i) => Math.abs(v - a[i][2]) > 0.02).map(([name, side]) => ({ name, side }));
}

const LABELS = { _neutral: 'neutral', jaw: 'jaw to the side', mouth: 'mouth to the side' };
const words = (n) => LABELS[n] ?? n.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);

/** One entry for each expression: {label, scores: [index] or [left, right], fate, to, merged}.
 * fate is 'lost' (moves nothing), 'faint' or 'kept'; merged says left and right share a control. */
export function routes() {
  const rest = NAMES.map(() => 0);
  const list = new Map();
  NAMES.forEach((n, i) => {
    const base = n.replace(/(Left|Right)$/, '');
    if (!list.has(base)) list.set(base, { label: words(base), scores: [], controls: [] });
    const r = list.get(base);
    r.scores[n.endsWith('Right') ? 1 : 0] = i;
    r.controls.push(...moved(rest, rest.with(i, 1)));
  });
  return [...list.values()].map((r) => ({
    label: r.label,
    scores: r.scores,
    fate: !r.controls.length ? 'lost' : FAINT.includes(NAMES[r.scores[0]]) ? 'faint' : 'kept',
    to: [...new Set(r.controls.map((c) => PARTS[c.name]))].join(', '),
    // mouthX is one control on purpose: its two scores are the two directions
    merged: r.scores.length === 2 && r.controls.some((c) => c.side === null && c.name !== 'mouthX'),
  }));
}
