// Pictures to try without your own. Drawn for this page; spots are where the eyes and mouth are.
const spots = (a, b, m) => ({ eyes: [{ x: a[0], y: a[1] }, { x: b[0], y: b[1] }], mouth: { x: m[0], y: m[1] } });
/** Spots are for the 800 by 800 the drawings are made at. */
export const SAMPLES = {
  cat: { name: 'Cat', spots: spots([300, 400], [504, 400], [402, 574]) },
  robot: { name: 'Robot', spots: spots([292, 372], [512, 372], [402, 577]) },
  monster: { name: 'Monster', spots: spots([312, 372], [490, 372], [400, 570]) },
};
export const sampleUrl = (name) => new URL(`../samples/${name}.svg`, import.meta.url).href;
