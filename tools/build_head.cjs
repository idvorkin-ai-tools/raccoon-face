// node tools/build_head.cjs: write web/samples/head.json, the sample face on how.html.
// Google's GNM head holds each pose, is drawn in the attic, and the page's own tracker reads the
// drawing. No person is involved. Needs ./serve.sh start; see tests/lib.cjs for URL and PLAYWRIGHT.
const { pw: { chromium }, GL, site } = require('../tests/lib.cjs');
const fs = require('node:fs');
const path = require('node:path');
const both = (...names) => Object.fromEntries(names.flatMap((n) => [[`${n}_l`, 1], [`${n}_r`, 1]]));
const POSES = {
  rest: {},
  smile: { ...both('lip_corner_puller'), cheek_raiser_l: 0.5, cheek_raiser_r: 0.5 },
  wink: { eyes_closed_l: 1 },
  brows: both('inner_brow_raiser', 'outer_brow_raiser'),
  lips: { lip_suck_lb: 1, lip_suck_rb: 1, lip_suck_lt: 1, lip_suck_rt: 1 },
  puff: both('cheek_puff'),
  open: { jaw_drop: 0.8 },
  tongue: { jaw_drop: 0.8, tongue_out: 1 },
};
(async () => {
  const b = await chromium.launch({ args: GL });
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`${await site()}sheet.html`);
  await p.waitForFunction(() => window.ready);
  const poses = await p.evaluate(async (all) => {
    const [{ Mask }, { Stage }, { Tracker }] = await Promise.all(['mask', 'stage', 'tracker'].map((n) => import(`./js/${n}.js`)));
    const canvas = document.createElement('canvas');
    const stage = new Stage(canvas);
    stage.resize(640, 640); // square, as the page draws it, or the points will not sit on the face
    const mask = await Mask.load();
    stage.show(mask);
    const tracker = await Tracker.load('CPU');
    const picture = new OffscreenCanvas(640, 640);
    const round = (v, places) => Math.round(v * 10 ** places) / 10 ** places;
    let t = 0;
    return Object.entries(all).map(([name, shapes]) => {
      mask.hold(shapes);
      stage.render();
      picture.getContext('2d').drawImage(canvas, 0, 0, 640, 640);
      let f;
      for (let i = 0; i < 12; i++) f = tracker.see(picture, (t += 33)); // it steadies itself over a few frames
      return {
        name, shapes, b: f.b.map((v) => round(v, 3)), q: f.q.map((v) => round(v, 4)), p: f.p.map((v) => round(v, 2)),
        points: tracker.points.flatMap(({ x, y }) => [round(x, 4), round(y, 4)]),
      };
    });
  }, POSES);
  fs.writeFileSync(path.join(__dirname, '../web/samples/head.json'), `${JSON.stringify(poses)}\n`);
  for (const { name, b: v } of poses) console.log(name.padEnd(8), v.map((x, i) => [i, x]).filter(([, x]) => x > 0.2).map((x) => x.join(':')).join(' '));
  await b.close();
})();
