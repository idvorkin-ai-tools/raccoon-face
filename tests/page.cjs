// node tests/page.cjs [outdir]: the page itself, in WebKit and Chromium.
// Set CLIP=<video.mjpeg> to also run camera, record, play and save on a filmed face.
const { pw, GL, site } = require('./lib.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
let URL_;
const out = process.argv[2] || 'out';
fs.mkdirSync(out, { recursive: true });
const SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 1024, height: 1366 }, sideways: { width: 844, height: 390 } };

/** Collect what must stay empty: page errors and requests to anywhere else.
 * (XNNPACK is the model saying hello. The stylesheet line is Playwright's own, one per WebKit screenshot.) */
function watch(page) {
  const bad = [];
  page.setDefaultTimeout(120000); // software drawing on a busy machine is slow
  page.on('pageerror', (e) => bad.push(`error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/XNNPACK|Refused to apply a stylesheet/.test(m.text()) && bad.push(`console: ${m.text()}`));
  page.on('request', (r) => !r.url().startsWith(URL_) && !/^(blob|data):/.test(r.url()) && bad.push(`outside: ${r.url()}`));
  return bad;
}
/** Every visible button is big enough to hit and inside the screen. */
const cramped = (page) => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.checkVisibility()).map((b) => [b.id || b.textContent, b.getBoundingClientRect()])
  .filter(([, r]) => r.height < 44 || r.width < 44 || r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5).map(([n, r]) => `${n} ${JSON.stringify(r)}`));

const tests = [];
const test = (name, run) => tests.push([name, run]);

for (const engine of ['webkit', 'chromium']) {
  for (const [size, viewport] of Object.entries(SIZES)) {
    test(`${engine} ${size}: start screen, refused camera, idle raccoon`, async () => {
      const b = await pw[engine].launch(engine === 'chromium' ? { args: GL } : {});
      const page = await b.newPage({ viewport, isMobile: engine === 'webkit', hasTouch: true });
      const bad = watch(page);
      // refuse the way a person does
      await page.addInitScript(() => {
        const no = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
        if (window.MediaDevices) MediaDevices.prototype.getUserMedia = no;
        else Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: no } });
      });
      await page.goto(`${URL_}?level=3`);
      await page.waitForSelector('body[data-ready]', { timeout: 90000 });
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${out}/${engine}-${size}-start.png` });
      assert.deepEqual(await cramped(page), []);
      await page.click('#go');
      await page.waitForSelector('#trouble:not([hidden])', { timeout: 60000 });
      assert.match(await page.textContent('#trouble'), /camera is blocked/);
      assert.equal(await page.textContent('#go'), 'Try again');
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/${engine}-${size}-refused.png` });
      assert.deepEqual(await cramped(page), []);
      // the dock, as it looks with a camera on
      await page.evaluate(() => { document.body.dataset.state = 'live'; document.body.dataset.camera = 'on'; document.getElementById('take').hidden = false; document.getElementById('took').textContent = '0:12'; });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/${engine}-${size}-live.png` });
      assert.deepEqual(await cramped(page), []);
      assert.deepEqual(bad, []);
      await b.close();
    });
  }
}

test('a broken or foreign file is refused in words', async () => {
  const b = await pw.chromium.launch({ args: GL });
  const page = await b.newPage({ viewport: SIZES.phone });
  await page.goto(`${URL_}?level=3`);
  await page.waitForSelector('body[data-ready]');
  for (const [text, want] of [['hello', /not a raccoon recording/], ['{"format":"raccoon-face","version":2,"frames":[]}', /newer version/], ['{"format":"raccoon-face","version":1,"frames":[[0,[1],[],[]]]}', /damaged/]]) {
    await page.setInputFiles('#file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await page.waitForFunction((w) => new RegExp(w).test(document.getElementById('trouble').textContent), want.source);
  }
  await b.close();
});

const policyOf = (html) => html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
test('every page carries the policy, before anything it governs, and it names no other host', async () => {
  const pages = await Promise.all(['', 'sheet.html', 'licenses.html'].map(async (p) => (await fetch(URL_ + p)).text()));
  for (const html of pages) {
    const csp = policyOf(html);
    assert.equal(csp, policyOf(pages[0]));
    assert.match(csp, /^default-src 'none'; .*connect-src 'self'/);
    assert.doesNotMatch(csp, /https?:|\*|unsafe-inline|'unsafe-eval'/);
    assert.ok(html.indexOf('Content-Security-Policy') < html.search(/<(script|link|title|body|canvas)/));
  }
});

test('the policy holds: another host is refused, inline script too, and so is a frame', async () => {
  for (const engine of ['webkit', 'chromium']) {
    const b = await pw[engine].launch(engine === 'chromium' ? { args: GL } : {});
    const page = await b.newPage();
    const tried = [];
    await page.route(/example\.com/, (r) => { tried.push(r.request().url()); return r.fulfill({ body: 'x', headers: { 'Access-Control-Allow-Origin': '*' } }); });
    await page.goto(`${URL_}licenses.html`);
    const got = await page.evaluate(async () => {
      const img = new Image();
      const failed = new Promise((ok) => { img.onerror = () => ok('refused'); img.onload = () => ok('loaded'); });
      img.src = 'https://example.com/a.png';
      const s = document.createElement('script');
      s.textContent = 'window.pwned = 1';
      document.body.append(s);
      navigator.sendBeacon?.('https://example.com/beacon', 'x');
      return [await fetch('https://example.com/').then(() => 'loaded', () => 'refused'), await failed, window.pwned ?? 'refused'];
    });
    assert.deepEqual(got, ['refused', 'refused', 'refused'], engine);
    assert.deepEqual(tried, [], engine);
    await b.close();
  }
  const b = await pw.chromium.launch({ args: GL });
  const page = await b.newPage();
  await page.goto('about:blank');
  await page.setContent(`<iframe src="${URL_}"></iframe>`);
  await page.waitForTimeout(3000);
  assert.equal(await page.frames()[1].evaluate(() => typeof window.raccoon).catch(() => 'undefined'), 'undefined');
  await b.close();
});

test('the link preview and the licenses are there', async () => {
  const html = await (await fetch(URL_)).text();
  const og = (n) => html.match(new RegExp(`property="og:${n}" content="([^"]+)"`))?.[1];
  assert.ok(og('title') && og('description'));
  const picture = await fetch(URL_ + og('image').replace(/^https:\/\/[^/]+\/raccoon-face\//, ''));
  assert.equal(picture.status, 200);
  assert.ok((await picture.arrayBuffer()).byteLength < 300_000, 'chat apps skip big previews');
  const credits = await (await fetch(`${URL_}licenses.html`)).text();
  for (const [, link] of credits.matchAll(/href="([^"]+LICENSE.txt)"/g)) assert.equal((await fetch(URL_ + link)).status, 200, link);
});

if (!process.env.URL) {
  test('the server only reads, only from web/, and its policy is the page\'s', async () => {
    const page = await fetch(URL_);
    assert.equal(page.headers.get('content-security-policy'), `${policyOf(await page.text())}; frame-ancestors 'none'`);
    assert.equal((await fetch(URL_, { method: 'POST', body: 'x' })).status, 501);
    assert.equal((await fetch(`${URL_}..%2fserver.py`)).status, 404);
  });
}

if (process.env.CLIP) {
  test('a filmed face: follow, switch, record, play, save, open again', async () => {
    const b = await pw.chromium.launch({ args: [...GL, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${process.env.CLIP}`] });
    const page = await b.newPage({ viewport: SIZES.phone, acceptDownloads: true });
    const bad = watch(page);
    await page.goto(`${URL_}?level=3&tracker=${process.env.TRACKER || 'cpu'}`);
    await page.waitForSelector('body[data-ready]');
    await page.click('#go');
    await page.waitForSelector('body[data-state=live]', { timeout: 120000 });
    await page.waitForFunction(() => raccoon.presence > 0.8, null, { timeout: 60000 });
    for (const who of ['mask', 'larry']) {
      await page.click(`[data-who=${who}]`);
      await page.waitForSelector(`[data-who=${who}][aria-checked=true]`);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/clip-${who}.png` });
    }
    await page.click('#record');
    await page.waitForFunction(() => raccoon.take?.frames.length > 12, null, { timeout: 60000 });
    await page.screenshot({ path: `${out}/clip-recording.png` });
    await page.click('#record');
    await page.waitForSelector('#take:not([hidden])');
    await page.click('#play');
    await page.waitForFunction(() => raccoon.playing);
    await page.waitForFunction(() => !raccoon.playing, null, { timeout: 60000 });
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
    const file = `${out}/take.json`;
    await download.saveAs(file);
    const take = JSON.parse(fs.readFileSync(file));
    assert.equal(take.character, 'larry');
    assert.equal(take.names.length, 52);
    assert.equal(take.neutral.length, 52);
    for (const f of take.frames) assert.deepEqual(f.map((c) => (Array.isArray(c) ? c.length : typeof c)), ['number', 52, 4, 3, 4]);
    // it opens on a page with no camera
    const again = await b.newPage({ viewport: SIZES.phone });
    await again.goto(`${URL_}?level=3`);
    await again.waitForSelector('body[data-ready]');
    await again.setInputFiles('#file', file);
    await again.waitForFunction(() => raccoon.playing && raccoon.presence > 0.5, null, { timeout: 60000 });
    assert.equal(await again.getAttribute('[data-who=larry]', 'aria-checked'), 'true');
    assert.deepEqual(bad, []);
    await b.close();
  });
}

(async () => {
  URL_ = await site();
  let failed = 0;
  for (const [name, run] of tests) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
    try {
      await run();
      console.log('ok  ', name);
    } catch (err) {
      failed++;
      console.log('FAIL', name, '\n    ', String(err.message).slice(0, 900));
    }
  }
  process.exit(failed ? 1 : 0);
})();
