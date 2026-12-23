// node tests/shot.cjs out.png who '{"blink":[1,0]}' '[0,0,0]' [w] [h]
const { pw: { chromium }, GL, site } = require('./lib.cjs');
(async () => {
  const [out, who, change = '{}', head = '[0,0,0]', w = 600, h = 800] = process.argv.slice(2);
  const b = await chromium.launch({ args: GL });
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DPR || 1) });
  p.on('console', (m) => console.log(m.text().slice(0, 1500)));
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`${await site()}sheet.html`);
  await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  console.log('ms', await p.evaluate(([a, c, d]) => window.pose(a, JSON.parse(c), { head: JSON.parse(d) }), [who, change, head]));
  await p.screenshot({ path: out });
  await b.close();
})();
