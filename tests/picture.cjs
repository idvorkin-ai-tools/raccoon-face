// node tests/picture.cjs [outdir]: the paper puppet's picture, start to finish, in WebKit and Chromium.
// PORTRAIT=<photo of a person, not in this repo> also proves the rule about people. PET=<photo> tries a pet.
const { pw, GL, site } = require('./lib.cjs');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const out = process.argv[2] || 'out';
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-'));
let home;

/** A page with the dock showing, as if the camera were on, that notes every request and error. */
async function visit(engine, viewport = { width: 390, height: 844 }) {
  const b = await pw[engine].launch(engine === 'chromium' ? { args: GL } : {});
  const page = await b.newPage({ viewport, isMobile: engine === 'webkit', hasTouch: true, acceptDownloads: true });
  page.setDefaultTimeout(120000);
  const bad = [];
  page.on('pageerror', (e) => bad.push(`error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/XNNPACK|Refused to apply a stylesheet/.test(m.text()) && bad.push(m.text()));
  page.on('request', (r) => {
    if (/^(blob|data):/.test(r.url())) return;
    if (!r.url().startsWith(home) || r.method() !== 'GET' || r.postData()) bad.push(`${r.method()} ${r.url()}`);
  });
  await page.goto(`${home}?level=3`);
  await page.waitForSelector('body[data-ready]');
  await page.evaluate(() => (document.body.dataset.state = 'live'));
  return { b, page, bad };
}
const puppet = (page) => page.waitForFunction(() => raccoon.puppet?.parts && !document.body.dataset.paper);
/** Open the chooser, and wait for it: it loads on the first press. */
const chooser = async (page) => {
  await page.click('[data-who=paper]');
  await page.waitForSelector('#pick', { state: 'visible' });
};
const tap = async (page, x, y) => {
  const r = await page.locator('#frame').boundingBox();
  await page.touchscreen.tap(r.x + r.width * x, r.y + r.height * y);
};
const asks = (page, text) => page.waitForFunction((t) => document.body.dataset.paper === 'place' && document.getElementById('place-ask').textContent === t && !document.getElementById('place').inert, text);
const cramped = (page) => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.checkVisibility()).map((b) => [b.id || b.textContent || b.ariaLabel, b.getBoundingClientRect()])
  .filter(([, r]) => r.height < 43.5 || r.width < 43.5 || r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5).map(([n, r]) => `${n} ${JSON.stringify(r)}`));

/** Shapes nobody would take for a face: two dots and a line. As a file of any kind and size. */
function drawing(name, args = []) {
  const file = path.join(tmp, name);
  execFileSync('magick', ['-size', '900x1200', 'xc:#fdfcf6', '-fill', '#5aa84f', '-stroke', '#22331f', '-strokewidth', '10', '-draw', 'roundrectangle 150,250 750,1000 60,60',
    '-fill', '#ffffff', '-draw', 'circle 330,480 330,430', '-draw', 'circle 570,480 570,430', '-draw', 'line 330,760 570,760', '-depth', '8', ...args, file]);
  return file;
}

const tests = [];
const test = (name, run) => tests.push([name, run]);

for (const engine of ['webkit', 'chromium']) {
  test(`${engine}: a picture in three taps, adjust, new, remove`, async () => {
    const { b, page, bad } = await visit(engine);
    await page.click('[data-who=paper]');
    await page.waitForSelector('#pick', { state: 'visible' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${engine}-pick.png` });
    assert.deepEqual(await cramped(page), []);
    await page.setInputFiles('#photo', drawing('d.png'));
    await asks(page, 'Tap one eye');
    await tap(page, 0.367, 0.4);
    await asks(page, 'Tap the other eye');
    await page.screenshot({ path: `${out}/${engine}-place.png` });
    assert.deepEqual(await cramped(page), []);
    await tap(page, 0.633, 0.4);
    await asks(page, 'Tap the mouth');
    await tap(page, 0.5, 0.633);
    await puppet(page);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/${engine}-puppet.png` });
    assert.deepEqual(await cramped(page), []);
    assert.equal(await page.getAttribute('[data-who=paper]', 'aria-checked'), 'true');
    const marks = await page.evaluate(() => raccoon.picker.marks.map((m) => [m.x / raccoon.picker.picture.width, m.y / raccoon.picker.picture.height]));
    [[0.367, 0.4], [0.633, 0.4], [0.5, 0.633]].forEach(([x, y], i) => assert.ok(Math.hypot(marks[i][0] - x, marks[i][1] - y) < 0.02, `mark ${i} is where the tap was`));

    // cancel keeps the puppet and its picture
    await page.click('#adjust');
    await asks(page, 'Drag a mark if it is off');
    await page.click('#again');
    await page.click('#place-close');
    assert.equal(await page.evaluate(() => raccoon.picker.marks.length), 3);
    // a dragged mark changes it
    await page.click('#adjust');
    const r = await page.locator('#frame').boundingBox();
    await page.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.633);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.56, { steps: 4 });
    await page.mouse.up();
    const was = await page.evaluate(() => raccoon.puppet.parts.mouth.y);
    await page.click('#done');
    await page.waitForFunction((y) => raccoon.puppet.parts?.mouth.y < y - 0.1, was);

    // other puppets and back
    await page.click('[data-who=larry]');
    await page.waitForSelector('[data-who=larry][aria-checked=true]');
    assert.equal(await page.isVisible('#tools'), false);
    await page.click('[data-who=paper]');
    await puppet(page);

    // remove: nothing of it is left in the page or on the device
    await page.click('#remove');
    await page.waitForSelector('[data-who=igor][aria-checked=true]');
    const left = await page.evaluate(async () => ({
      picture: raccoon.picker.picture, marks: raccoon.picker.marks.length, shown: document.getElementById('shown').width,
      local: localStorage.length, session: sessionStorage.length, cookies: document.cookie,
      caches: 'caches' in window ? (await caches.keys()).length : 0, bases: (await indexedDB.databases?.())?.length ?? 0,
    }));
    assert.deepEqual(left, { picture: null, marks: 0, shown: 0, local: 0, session: 0, cookies: '', caches: 0, bases: 0 });
    await page.click('[data-who=paper]');
    await page.waitForSelector('#pick', { state: 'visible' });
    assert.deepEqual(bad, []);
    await b.close();
  });

  test(`${engine}: files a phone really has: sideways, huge, HEIC, not a picture`, async () => {
    const { b, page, bad } = await visit(engine);
    await chooser(page);
    // 48 megapixels, stored on its side with an EXIF note to turn it (orientation 6)
    const big = drawing('big.jpg', ['-resize', '6000x8000!', '-rotate', '-90', '-quality', '80']);
    const jpeg = fs.readFileSync(big);
    const tiff = Buffer.from('49492a0008000000010012010300010000000600000000000000', 'hex');
    const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
    const head = Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]);
    fs.writeFileSync(big, Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]));
    await page.setInputFiles('#photo', big);
    await asks(page, 'Tap one eye');
    const [w, h, top, left] = await page.evaluate(() => {
      const p = raccoon.picker.picture;
      const at = (x, y) => [...p.getContext('2d').getImageData(p.width * x, p.height * y, 1, 1).data];
      return [p.width, p.height, at(0.5, 0.1), at(0.1, 0.5)];
    });
    assert.ok(h === 1400 && w === 1050, `upright and small: ${w}x${h}`);
    assert.ok(top[0] > 230 && left[0] > 230, 'sheet round the drawing');
    assert.ok(await page.evaluate(() => { const p = raccoon.picker.picture; return p.getContext('2d').getImageData(p.width * 0.367, p.height * 0.4, 1, 1).data[0] > 230; }), 'the eye is where an upright picture has it');
    await page.click('#place-close');

    for (const [name, bytes, want] of [
      ['a.heic', Buffer.concat([Buffer.from('00000018667479706865696300000000', 'hex'), Buffer.alloc(900)]), /HEIC/],
      ['b.jpg', Buffer.from('hello'), /did not open as a picture/],
      ['c.png', fs.readFileSync(drawing('tiny.png', ['-resize', '9x12'])), /too small/],
    ]) {
      await chooser(page);
      await page.setInputFiles('#photo', { name, mimeType: 'image/jpeg', buffer: bytes });
      await page.waitForFunction((w) => new RegExp(w).test(document.getElementById('pick-trouble').textContent), want.source);
      if (name === 'a.heic') await page.screenshot({ path: `${out}/${engine}-heic.png` });
      assert.deepEqual(await cramped(page), []);
      await page.click('#pick-close');
    }
    assert.deepEqual(bad.filter((m) => !/decod|image/i.test(m)), []);
    await b.close();
  });
}

test('small screens: every button in reach', async () => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1024, height: 1366 }]) {
    const { b, page } = await visit('chromium', viewport);
    const name = `${out}/${viewport.width}`;
    await page.click('[data-who=paper]');
    await page.waitForSelector('#samples img');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${name}-pick.png` });
    assert.ok(await page.evaluate(() => document.getElementById('pick').getBoundingClientRect().top >= 0), 'the whole card is on the screen');
    assert.deepEqual(await cramped(page), []);
    await page.click('[data-sample=robot]');
    await puppet(page);
    await page.evaluate(() => { document.getElementById('take').hidden = false; document.getElementById('took').textContent = '0:12'; });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${name}-puppet.png` });
    assert.deepEqual(await cramped(page), []);
    await page.click('#adjust');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${name}-place.png` });
    assert.deepEqual(await cramped(page), []);
    await b.close();
  }
});

test('no face finder: every picture is treated as a person', async () => {
  const { b, page } = await visit('chromium');
  await page.route('**/face_landmarker.task', (r) => r.abort());
  await chooser(page);
  await page.setInputFiles('#photo', drawing('e.png'));
  await asks(page, 'Tap one eye');
  for (const [x, y] of [[0.367, 0.4], [0.633, 0.4], [0.5, 0.633]]) await tap(page, x, y);
  await puppet(page);
  assert.equal(await page.evaluate(() => raccoon.puppet.parts.person), true);
  await b.close();
});

/** How flat the art is: the share of near-identical neighbours, and the number of colours (coarsely, past the paper's grain). */
const flatness = (page) => page.evaluate(() => {
  const { art } = raccoon.puppet.parts;
  const small = Object.assign(document.createElement('canvas'), { width: 128, height: 128 });
  const x = small.getContext('2d');
  x.drawImage(art, 0, 0, 128, 128);
  const d = x.getImageData(0, 0, 128, 128).data;
  let same = 0;
  for (let i = 0; i < d.length - 4; i += 4) if (Math.hypot(d[i] - d[i + 4], d[i + 1] - d[i + 5], d[i + 2] - d[i + 6]) < 14) same++;
  return same / (128 * 128);
});
if (process.env.PORTRAIT) {
  for (const engine of ['webkit', 'chromium']) {
    test(`${engine}: a person becomes a flat cartoon with drawn eyes and mouth, whatever anyone does`, async () => {
      const { b, page, bad } = await visit(engine);
      await chooser(page);
      await page.setInputFiles('#photo', process.env.PORTRAIT);
      await page.waitForFunction(() => raccoon.puppet?.parts || document.body.dataset.paper === 'place');
      const check = async (when, person = true) => {
        await puppet(page);
        assert.equal(await page.evaluate(() => raccoon.puppet.parts.person), person, when);
        assert.ok(await flatness(page) > 0.7, `${when}: flat`);
        // the real eyes and mouth are gone from the paper: each place is one plain colour or two
        const spread = await page.evaluate(() => {
          const { art, eye, mouth } = raccoon.puppet.parts;
          const x = art.getContext('2d');
          return [[-eye.x, 0], [eye.x, 0], [mouth.x, mouth.y]].map(([u, v]) => {
            const d = x.getImageData(512 + (u * 1024) / 4.7 - 25, ((2.62 + v) * 1024) / 4.7 - 12, 50, 24).data;
            const lights = Array.from({ length: d.length / 4 }, (_, i) => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]).sort((a, b) => a - b);
            return (lights[Math.floor(lights.length * 0.95)] - lights[Math.floor(lights.length * 0.05)]) / 3;
          });
        });
        assert.ok(Math.max(...spread) < 75, `${when}: eyes and mouth painted out ${spread}`);
      };
      if (await page.evaluate(() => document.body.dataset.paper === 'place')) await page.click('#done');
      await check('at once');
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${out}/${engine}-portrait.png` });
      // moving the marks off the face does not let the photo through
      await page.click('#adjust');
      await page.click('#again');
      for (const [x, y] of [[0.05, 0.1], [0.2, 0.1], [0.12, 0.2]]) await tap(page, x, y);
      await page.waitForFunction(() => !document.body.dataset.paper);
      await check('marks elsewhere');
      // there is no button for it
      const words = await page.evaluate(() => [...document.querySelectorAll('button, input')].map((e) => `${e.id} ${e.textContent}`).join('|'));
      assert.doesNotMatch(words, /cartoon|photo real|original/i);
      // a face the finder misses (say in profile) is still redrawn, its eyes and mouth painted out
      await page.evaluate(async () => {
        const { People } = await import('./js/picture.js');
        const seen = People.prototype.search;
        People.prototype.search = async function (p) { window.spots = (await seen.call(this, p)).spots; return { person: false, sure: false, spots: null }; };
        People.prototype.near = () => false;
      });
      await page.click('#other');
      await page.setInputFiles('#photo', process.env.PORTRAIT);
      await asks(page, 'Tap one eye');
      const at = await page.evaluate(() => [...spots.eyes, spots.mouth].map((s) => [s.x / raccoon.picker.picture.width, s.y / raccoon.picker.picture.height]));
      for (const [x, y] of at) await tap(page, x, y);
      await page.waitForFunction(() => !document.body.dataset.paper);
      await check('missed by the finder', false);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${out}/${engine}-portrait-missed.png` });
      assert.deepEqual(bad, []);
      await b.close();
    });
  }
}

test('recording has no trace of the picture', async () => {
  const clip = process.env.CLIP;
  const b = await pw.chromium.launch({ args: [...GL, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(clip ? [`--use-file-for-fake-video-capture=${clip}`] : [])] });
  const page = await b.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  page.setDefaultTimeout(120000);
  await page.goto(`${home}?level=3&tracker=cpu`);
  await page.waitForSelector('body[data-ready]');
  if (clip) {
    await page.click('#go');
    await page.waitForFunction(() => raccoon.presence > 0.8);
  } else await page.evaluate(() => (document.body.dataset.state = 'live'));
  await chooser(page);
  await page.setInputFiles('#photo', drawing('f.png'));
  await asks(page, 'Tap one eye');
  for (const [x, y] of [[0.367, 0.4], [0.633, 0.4], [0.5, 0.633]]) await tap2(page, x, y);
  await puppet(page);
  if (!clip) return b.close();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/clip-paper.png` });
  await page.click('#record');
  await page.waitForFunction(() => raccoon.take?.frames.length > 12);
  assert.equal(await page.isVisible('#tools'), false);
  await page.click('#record');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const file = path.join(tmp, 'take.json');
  await download.saveAs(file);
  const take = JSON.parse(fs.readFileSync(file));
  assert.equal(take.character, 'paper');
  assert.deepEqual(Object.keys(take).sort(), ['character', 'columns', 'format', 'frames', 'names', 'neutral', 'recorded', 'seconds', 'version']);
  assert.ok(take.frames.flat(2).every(Number.isFinite), 'frames are numbers only');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /data:|base64|blob:|f\.png/);
  // on a page that has no picture, a sample plays it
  const again = await b.newPage({ viewport: { width: 390, height: 844 } });
  again.setDefaultTimeout(120000);
  await again.goto(`${home}?level=3`);
  await again.waitForSelector('body[data-ready]');
  await again.setInputFiles('#file', file);
  await again.waitForFunction(() => raccoon.playing && raccoon.puppet.parts);
  assert.equal(await again.getAttribute('[data-who=paper]', 'aria-checked'), 'true');
  await b.close();
});
const tap2 = async (page, x, y) => {
  const r = await page.locator('#frame').boundingBox();
  await page.mouse.click(r.x + r.width * x, r.y + r.height * y);
};

(async () => {
  home = await site();
  let failed = 0;
  for (const [name, run] of tests) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
    try {
      await run();
      console.log('ok  ', name);
    } catch (err) {
      failed++;
      console.log('FAIL', name, '\n    ', String(err.message).slice(0, 900), err.stack.match(/picture\.cjs:\d+/g)?.slice(0, 2));
    }
  }
  fs.rmSync(tmp, { recursive: true });
  process.exit(failed ? 1 : 0);
})();
