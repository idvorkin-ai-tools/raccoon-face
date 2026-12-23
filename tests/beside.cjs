// node tests/beside.cjs <framesdir> <tracked.json> <out.jpg> [who,who] [every] [from] [to]: camera frame beside each puppet.
const { pw: { chromium }, GL, site } = require('./lib.cjs');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
(async () => {
  const [dir, tracked, out, whos = 'igor,larry', every = 24, from = 0, to = 1e9] = process.argv.slice(2);
  const frames = JSON.parse(fs.readFileSync(tracked));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beside-'));
  const b = await chromium.launch({ args: GL });
  const p = await b.newPage({ viewport: { width: 300, height: 340 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`${await site()}sheet.html`);
  await p.waitForFunction(() => window.ready);
  const rows = [];
  for (let i = 0; i < frames.length && i <= +to; i += +every) {
    const r = await p.evaluate(([f, n, w, fresh]) => window.follow(f, n, w, fresh), [frames, i, i < +from ? [] : whos.split(','), i === 0]);
    if (i < +from) continue;
    const cell = [path.join(tmp, `${i}-cam.jpg`)];
    execFileSync('magick', [path.join(dir, `f-${String(i + 1).padStart(3, '0')}.jpg`), '-flop', '-resize', '300x340^', '-gravity', 'center', '-extent', '300x340', cell[0]]);
    for (const w of whos.split(',')) {
      const f = path.join(tmp, `${i}-${w}.jpg`);
      fs.writeFileSync(f, Buffer.from(r.out[w].split(',')[1], 'base64'));
      cell.push(f);
    }
    const row = path.join(tmp, `row-${i}.jpg`);
    execFileSync('magick', [...cell, '+append', '-font', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '-pointsize', '22', '-fill', 'white', '-gravity', 'SouthWest', '-annotate', '+8+6', `${(i / 24).toFixed(1)}s`, row]);
    rows.push(row);
  }
  const wide = whos.split(',').length > 1 ? 2 : 3;
  execFileSync('montage', [...rows, '-font', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '-tile', `${wide}x`, '-geometry', '+6+6', '-background', '#111', out]);
  await b.close();
})();
