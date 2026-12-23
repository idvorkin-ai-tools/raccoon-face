// node tests/sheet.cjs <outdir> [who,...] [pose,...]: every named pose of each raccoon, as pictures and one contact sheet each.
const { pw: { chromium }, GL, site } = require('./lib.cjs');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const [dir, whos = 'igor,larry', only] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  let poses = Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'poses.json'))));
  if (only) poses = poses.filter(([n]) => only.split(',').includes(n));
  const b = await chromium.launch({ args: GL });
  const p = await b.newPage({ viewport: { width: 400, height: 460 } });
  p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 1500)));
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`${await site()}sheet.html`);
  await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  for (const who of whos.split(',')) {
    const args = [];
    for (const [name, { _head = [0, 0, 0], ...change }] of poses) {
      await p.evaluate(([w, c, h]) => window.pose(w, c, { head: h }), [who, change, _head]);
      const file = path.join(dir, `${who}-${name.replace(/ /g, '-')}.png`);
      await p.screenshot({ path: file });
      args.push('-label', name, file);
    }
    execFileSync('montage', ['-font', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', ...args, '-tile', '6x', '-geometry', '300x345+4+4', '-background', '#1a100a', '-fill', '#f3e6cf', '-pointsize', '20', path.join(dir, `sheet-${who}.jpg`)]);
  }
  await b.close();
})();
