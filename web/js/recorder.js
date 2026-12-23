// Takes: up to a minute of face numbers, kept in memory until saved or dropped.
// The format is described in README.md, for Blender. No picture is ever in it.
import { NAMES } from './motion.js';

export const LONGEST = 60_000;
const round = (v, places) => Math.round(v * 10 ** places) / 10 ** places;

export class Take {
  constructor(character) {
    this.character = character;
    this.when = new Date();
    this.frames = [];
    this.neutral = NAMES.map(() => 0); // the resting face the page subtracted while this was made
  }

  add(f) {
    this.start ??= f.t;
    this.frames.push({ ...f, t: f.t - this.start });
  }

  get length() {
    return this.frames.at(-1)?.t ?? 0;
  }

  toJSON() {
    const at = Object.fromEntries(NAMES.map((n, i) => [n, i]));
    const gaze = (b) => {
      const g = (n) => b[at[n]];
      return [
        g('eyeLookOutLeft') - g('eyeLookInLeft'), g('eyeLookUpLeft') - g('eyeLookDownLeft'),
        g('eyeLookInRight') - g('eyeLookOutRight'), g('eyeLookUpRight') - g('eyeLookDownRight'),
      ];
    };
    return {
      format: 'raccoon-face',
      version: 1,
      character: this.character,
      recorded: this.when.toISOString(),
      seconds: round(this.length / 1000, 3),
      names: NAMES,
      columns: ['t', 'face', 'head', 'position', 'gaze'],
      neutral: Array.from(this.neutral, (v) => round(v, 3)),
      frames: this.frames.map((f) => [
        Math.round(f.t), f.b.map((v) => round(v, 3)), f.q.map((v) => round(v, 4)), f.p.map((v) => round(v, 2)), gaze(f.b).map((v) => round(v, 3)),
      ]),
    };
  }

  /** Read a saved file; throws with a plain reason if it is not one. */
  static parse(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('That file is not a raccoon recording.');
    }
    const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
    if (data?.format !== 'raccoon-face' || !Array.isArray(data.frames)) throw new Error('That file is not a raccoon recording.');
    if (data.version !== 1) throw new Error('That recording was made by a newer version of this page.');
    if (!numbers(data.neutral, NAMES.length)) throw new Error('That recording is damaged.');
    const take = new Take(data.character === 'larry' ? 'larry' : data.character === 'mask' ? 'mask' : 'igor');
    take.neutral = data.neutral;
    take.frames = data.frames.map(([t, b, q, p]) => {
      if (!Number.isFinite(t) || !numbers(b, NAMES.length) || !numbers(q, 4) || !numbers(p, 3)) throw new Error('That recording is damaged.');
      return { t, b, q, p };
    });
    if (!take.frames.length) throw new Error('That recording is empty.');
    return take;
  }
}

/** Hand the file to the share sheet, or download it where there is none. */
export async function save(take) {
  const stamp = take.when.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const name = `raccoon-${take.character}-${stamp}.json`;
  const file = new File([JSON.stringify(take)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'downloaded';
}
