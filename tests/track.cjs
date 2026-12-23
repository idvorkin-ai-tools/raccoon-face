// node tests/track.cjs <framesdir> <out.json>: the tracker's numbers for f-001.jpg, f-002.jpg, … at 24 a second.
const { pw: { chromium }, GL, site } = require('./lib.cjs');
const fs = require('node:fs');
(async () => {
  const [dir, out] = process.argv.slice(2);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
  const b = await chromium.launch({ args: GL });
  const p = await b.newPage({ viewport: { width: 100, height: 100 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.route('**/__frames/*', (r) => r.fulfill({ path: `${dir}/${r.request().url().split('/').pop()}` }));
  await p.goto(`${await site()}sheet.html`);
  await p.waitForFunction(() => window.ready);
  const frames = [];
  for (let i = 0; i < files.length; i++) frames.push(await p.evaluate(([u, t]) => window.track(u, t), [`/__frames/${files[i]}`, (i * 1000) / 24]));
  fs.writeFileSync(out, JSON.stringify(frames));
  console.log(files.length, 'frames,', frames.filter(Boolean).length, 'with a face');
  await b.close();
})();
