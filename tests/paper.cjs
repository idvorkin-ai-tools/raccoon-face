// node tests/paper.cjs <outdir> <picture | cat | robot | monster> [ex,ey,ex,ey,mx,my | auto] [pose,...]
// One paper puppet in every pose, on one sheet. Spots are parts of the width and height, 0 to 1.
// PERSON=1 or 0 overrides the face finder. Pictures of people stay out of this repo.
const { pw: { chromium }, GL, site } = require('./lib.cjs');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const [dir, what, where = 'auto', only] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ args: GL });
  const p = await b.newPage({ viewport: { width: 390, height: 460 } });
  p.on('console', (m) => m.type() === 'error' && !/XNNPACK/.test(m.text()) && console.log(m.text().slice(0, 1500)));
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`${await site()}sheet.html`);
  await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  const person = process.env.PERSON ? process.env.PERSON === '1' : null;
  const name = path.parse(what).name;
  let got;
  if (fs.existsSync(what)) {
    await p.route('**/the-picture', (r) => r.fulfill({ path: what }));
    const size = await p.evaluate(async () => { const { open } = await import('./js/picture.js'); const c = await open(await (await fetch('the-picture')).blob()); return [c.width, c.height]; });
    const at = where === 'auto' ? null : where.split(',').map((v, i) => v * size[i % 2]);
    got = await p.evaluate(([s, who]) => paper('the-picture', s && { eyes: [{ x: s[0], y: s[1] }, { x: s[2], y: s[3] }], mouth: { x: s[4], y: s[5] } }, who), [at, person]);
  } else {
    got = await p.evaluate(async ([n, who]) => {
      const { SAMPLES, sampleUrl } = await import('./js/samples.js');
      const k = 1400 / 800;
      const big = ({ x, y }) => ({ x: x * k, y: y * k });
      const s = SAMPLES[n].spots;
      return paper(sampleUrl(n), { eyes: s.eyes.map(big), mouth: big(s.mouth) }, who);
    }, [what, person]);
  }
  console.log(name, JSON.stringify(got));
  if (!got.eye) return b.close();
  let poses = Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'poses.json'))));
  if (only) poses = poses.filter(([n]) => only.split(',').includes(n));
  const args = [];
  for (const [pose, { _head = [0, 0, 0], ...change }] of poses) {
    await p.evaluate(([c, h]) => window.pose('paper', c, { head: h }), [change, _head]);
    const file = path.join(dir, `${name}-${pose.replace(/ /g, '-')}.png`);
    await p.screenshot({ path: file });
    args.push('-label', pose, file);
  }
  execFileSync('montage', ['-font', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', ...args, '-tile', '6x', '-geometry', '300x354+4+4', '-background', '#1a100a', '-fill', '#f3e6cf', '-pointsize', '20', path.join(dir, `sheet-${name}.jpg`)]);
  await b.close();
})();
