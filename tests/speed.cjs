// node tests/speed.cjs: what one frame costs. Script time is real; draw time here is a software renderer on
// this box's CPU, so it only compares versions with each other. A phone's own number is raccoon.stage + Safari's timeline.
const { pw: { chromium }, GL, site } = require('./lib.cjs');
(async () => {
  const b = await chromium.launch({ args: GL });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await p.goto(`${await site()}?level=0`);
  await p.waitForSelector('body[data-ready]');
  for (const who of ['igor', 'larry', 'mask']) {
    for (const level of who === 'mask' ? [0] : [0, 1, 2, 3]) {
      const r = await p.evaluate(async ([w, l]) => {
        const t = performance.now();
        await raccoon.show(w);
        const build = performance.now() - t;
        raccoon.setLevel(l);
        const { stage, shown, live } = raccoon;
        const gl = stage.renderer.getContext();
        const puppet = stage.puppet;
        const more = { values: live.values, mirror: true, presence: 1 };
        const px = new Uint8Array(4);
        const draw = () => { stage.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
        draw();
        const mid = (f, n) => Array.from({ length: n }, () => { const a = performance.now(); f(); return performance.now() - a; }).sort((a, c) => a - c)[n >> 1];
        const script = mid(() => { for (let i = 0; i < 20; i++) puppet.update(shown, 1 / 60, more); }, 9) / 20;
        const drawn = mid(draw, 7);
        const { calls, triangles } = stage.renderer.info.render;
        return { build, script, drawn, calls, triangles };
      }, [who, level]);
      console.log(who, 'level', level, Object.entries(r).map(([k, v]) => `${k} ${v < 10 ? v.toFixed(2) : Math.round(v)}`).join('  '));
    }
  }
  await b.close();
})();
