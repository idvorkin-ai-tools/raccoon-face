// node tests/clip.cjs <video.mjpeg> <outdir> [who]: run the page on a filmed face through Chromium's fake camera.
// Writes a frame-by-frame log of the numbers and a picture every second or so, with the camera frame beside it.
const { pw: { chromium }, GL, site } = require('./lib.cjs');
const fs = require('node:fs');
(async () => {
  const home = await site();
  const [clip, dir, who = 'igor', seconds = 30] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ args: [
    ...GL,
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${clip}`,
  ] });
  const p = await b.newPage({ viewport: { width: 390, height: 620 } });
  const outside = [];
  p.on('request', (r) => !r.url().startsWith(home) && !/^(blob|data):/.test(r.url()) && outside.push(r.url()));
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 300)));
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`${home}?level=3&tracker=${process.env.TRACKER || 'cpu'}&who=${who}`);
  await p.waitForSelector('body[data-ready]');
  await p.screenshot({ path: `${dir}/start.png` });
  await p.click('#go');
  await p.waitForSelector('body[data-state=live]', { timeout: 120000 });
  await p.evaluate(() => {
    window.log = [];
    const feed = raccoon.live.feed.bind(raccoon.live);
    raccoon.live.feed = (f) => { feed(f); log.push({ v: document.getElementById('camera').currentTime, ...f }); };
  });
  const t0 = Date.now();
  for (let i = 0; Date.now() - t0 < seconds * 1000; i++) {
    await p.screenshot({ path: `${dir}/${who}-${String(i).padStart(3, '0')}.png` });
    await p.waitForTimeout(250);
  }
  fs.writeFileSync(`${dir}/log.json`, JSON.stringify(await p.evaluate(() => log)));
  console.log('delegate', await p.evaluate(() => [raccoon.tracker.delegate, raccoon.tracker.cost, log.length]), 'outside requests', outside);
  await b.close();
})();
