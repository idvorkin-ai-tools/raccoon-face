// node tests/how.cjs [outdir]: the page that explains the site, web/how.html.
// Every number on it is counted again here, from the code and the model files.
// Set CLIP=<video.mjpeg> to also run it on a filmed face.
const { pw, GL, refuse, runner, watch } = require('./lib.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let URL_;
const { test, run } = runner((url) => (URL_ = url));
const out = process.argv[2] || 'out';
fs.mkdirSync(out, { recursive: true });

const chromium = (args = []) => pw.chromium.launch({ args: [...GL, ...args] });
const ready = async (page) => {
  await page.goto(`${URL_}how.html?tracker=cpu`);
  await page.waitForSelector('body[data-ready]', { timeout: 90000 });
};

for (const engine of ['webkit', 'chromium']) {
  for (const [size, viewport] of Object.entries({ phone: { width: 390, height: 844 }, wide: { width: 1200, height: 900 } })) {
    test(`${engine} ${size}: no camera, and the page still explains itself`, async () => {
      const b = await (engine === 'chromium' ? chromium() : pw.webkit.launch());
      const page = await b.newPage({ viewport, isMobile: engine === 'webkit' && size === 'phone', hasTouch: true });
      const bad = watch(page, URL_);
      await refuse(page);
      await page.goto(URL_);
      await page.click('text=How it works');
      await page.waitForSelector('body[data-ready]', { timeout: 90000 });
      assert.match(page.url(), /how\.html$/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'too wide');
      const small = await page.$$eval('button', (all) => all.filter((e) => e.checkVisibility()).map((e) => [e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44).map(([n]) => n));
      assert.deepEqual(small, []);

      await page.click('[data-pose=lips]');
      await page.waitForFunction(() => how.sample.values[40] > 0.6 && how.presence > 0.9);
      assert.match(await page.textContent('#caption'), /raccoon hardly changes/);
      await page.screenshot({ path: `${out}/how-${engine}-${size}.png`, fullPage: true });

      // one score alone, with the pictures still in view beside it
      const bar = page.getByLabel('Send only: mouth smile, left');
      await bar.scrollIntoViewIfNeeded();
      await bar.click();
      await page.waitForFunction(() => how.shown.smile[0] > 0.8 && how.shown.smile[1] < 0.2);
      assert.match(await page.textContent('#caption'), /Raccoon: .*mouth.* Mask: moves/);
      const seen = await page.$eval('#raccoon', (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
      assert.ok(seen, 'the raccoon has scrolled away from the bar that moves it');
      await page.screenshot({ path: `${out}/how-${engine}-${size}-one.png` });
      await page.getByLabel('Send only: mouth close').click();
      await page.waitForFunction(() => /Raccoon: nothing moves\. Mask: nothing moves/.test(document.getElementById('caption').textContent));

      await page.click('#go');
      await page.waitForSelector('#trouble:not([hidden])', { timeout: 60000 });
      assert.match(await page.textContent('#trouble'), /camera is blocked/);
      assert.equal(await page.evaluate(() => how.mode), 'sample');
      assert.ok(await page.isVisible('[data-pose=rest]'));
      assert.deepEqual(bad, []);
      await b.close();
    });
  }
}

test('every number on the page is what the code and the models say', async () => {
  const b = await chromium();
  const page = await b.newPage();
  await ready(page);
  const [says, is] = await page.evaluate(async () => {
    const [{ SCORED, CONTROL_COUNT, routes, controlsFor }, { NAMES }, { Mask }] = await Promise.all(['routes', 'motion', 'mask'].map((n) => import(`./js/${n}.js`)));
    const poses = Object.fromEntries((await (await fetch('samples/head.json')).json()).map((p) => [p.name, p]));
    const all = routes();
    const count = (fate) => all.filter((r) => r.fate === fate).flatMap((r) => r.scores).length;
    // which of GNM's shapes can the scores and the controls move at all?
    const mask = await Mask.load();
    const used = new Set();
    const zero = NAMES.map(() => 0);
    for (let i = 0; i < NAMES.length; i++) {
      const values = zero.with(i, 1);
      mask.weigh(controlsFor(values), { values, mirror: true, presence: 1 }).forEach((w, s) => w > 0.001 && used.add(mask.names[s]));
    }
    const jaw = NAMES.indexOf('jawOpen');
    const lolls = Array.from({ length: 1001 }, (_, k) => controlsFor(zero.with(jaw, k / 1000))).find((c) => c.tongue > 0).jaw;
    const furthest = Math.max(...poses.open.b.map((v, i) => Math.abs(v - poses.tongue.b[i])));
    return [
      [...document.querySelectorAll('[data-count]')].map((e) => [e.dataset.count, Number(e.textContent.replace(',', ''))]),
      {
        points: poses.rest.points.length / 2, scored: SCORED.size, scores: NAMES.length, controls: CONTROL_COUNT, shapes: mask.names.length, shapesUsed: used.size,
        vertices: mask.position.length / 3, tongueShapes: mask.names.filter((n) => n.startsWith('tongue')).filter((n) => !used.has(n)).length,
        tongueAt: Math.floor(lolls * 100), tongueChange: Math.ceil(furthest * 100) / 100, puff: Math.round(poses.puff.b[NAMES.indexOf('cheekPuff')] * 100) / 100,
        lost: count('lost'), faint: count('faint'), mergedLips: all.filter((r) => r.merged && r.label.startsWith('mouth')).length,
      },
    ];
  });
  for (const [what, n] of says) assert.equal(n, is[what], what);
  assert.deepEqual([...new Set(says.map(([w]) => w))].sort(), Object.keys(is).sort());
  // the same, as the shapes of tensors in the model file: 146 points of 2 numbers in, 478 of 3 out
  const model = fs.readFileSync(path.join(__dirname, '../web/models/face_landmarker.task'));
  const has = (...shape) => model.includes(Buffer.from(Int32Array.from([shape.length, ...shape]).buffer));
  assert.ok(has(1, is.scored, 2) && has(1, 1, 1, is.points * 3));
  await b.close();
});

test('a lost score is lost from any face, and a kept one moves the part it names', async () => {
  const b = await chromium();
  const page = await b.newPage();
  await ready(page);
  const wrong = await page.evaluate(async () => {
    const [{ PARTS, routes, moved }, { NAMES, controls }, { Raccoon }] = await Promise.all(['routes', 'motion', 'raccoon'].map((n) => import(`./js/${n}.js`)));
    const wrong = [];
    for (const r of routes().filter((r) => r.fate === 'lost')) {
      for (let k = 0; k < 200; k++) {
        const face = NAMES.map(() => Math.random());
        if (moved(face.with(r.scores[0], 0), face.with(r.scores[0], 1)).length) wrong.push(r.label);
      }
    }
    const p = new Raccoon('igor');
    const place = (o) => [...o.position, ...o.rotation.toArray().slice(0, 3), ...o.scale];
    const look = {
      eyelids: () => p.eyes.flatMap((e) => [...e.u.uUpper.value, ...e.u.uLower.value]), eyeballs: () => p.eyes.flatMap((e) => [...e.u.uLook.value]),
      brows: () => p.brows.flatMap(place), ears: () => p.ears.flatMap(place), whiskers: () => p.whiskers.flatMap((w) => [...place(w), ...w.children.flatMap(place)]),
      nose: () => place(p.nose), tongue: () => place(p.mouth.tongue), jaw: () => [p.shape.jaw], cheeks: () => ['smileL', 'smileR', 'puffL', 'puffR'].map((n) => p.shape[n]),
      lip: () => [...p.face.uLips.value], lips: () => [...p.face.uLips.value], mouth: () => [...p.face.uMouth.value], corners: () => [...p.face.uLips.value],
    };
    const after = (c) => {
      for (let i = 0; i < 400; i++) p.update(controls(), 1 / 60); // let every spring come to rest
      p.time = 0;
      for (let i = 0; i < 60; i++) p.update(c, 1 / 60);
      return Object.fromEntries(Object.entries(look).map(([n, f]) => [n, f()]));
    };
    const still = after(controls());
    for (const n of Object.keys(controls()).filter((n) => n !== 'head' && n !== 'move')) {
      const c = controls();
      if (!PARTS[n]) wrong.push(`${n} has no words`);
      c[n] = Array.isArray(c[n]) ? [1, 1] : 1;
      const now = after(c);
      const parts = PARTS[n].split(/, | and /).map((words) => words.split(' ').findLast((w) => look[w]));
      for (const part of parts) if (!now[part]?.some((v, i) => Math.abs(v - still[part][i]) > 0.003)) wrong.push(`${n} does not move ${part} (${PARTS[n]})`);
    }
    return wrong;
  });
  assert.deepEqual(wrong, []);
  await b.close();
});

test('"hardly seen" is measured: under 1% of the raccoon\'s picture, and the kept ones well over', async () => {
  const b = await chromium();
  const page = await b.newPage();
  await page.goto(`${URL_}sheet.html`);
  await page.waitForFunction(() => window.ready);
  const changed = await page.evaluate(async () => {
    const [{ routes, controlsFor }, { NAMES }, { Raccoon }, { Stage }] = await Promise.all(['routes', 'motion', 'raccoon', 'stage'].map((n) => import(`./js/${n}.js`)));
    const [w, h] = [300, 340];
    const canvas = document.createElement('canvas');
    const stage = new Stage(canvas);
    stage.resize(w, h);
    const p = new Raccoon('igor');
    stage.show(p);
    const copy = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    copy.globalCompositeOperation = 'copy'; // fur edges are partly see-through: do not let the last picture show
    const shot = (values) => {
      p.time = 0;
      for (let i = 0; i < 240; i++) p.update(controlsFor(values), 1 / 60);
      stage.render();
      copy.drawImage(canvas, 0, 0, w, h);
      return copy.getImageData(0, 0, w, h).data;
    };
    const zero = NAMES.map(() => 0);
    shot(zero);
    const rest = shot(zero);
    // a pixel has changed when red, green and blue together differ by more than 45 of 765
    const share = (a) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - rest[i]) + Math.abs(a[i + 1] - rest[i + 1]) + Math.abs(a[i + 2] - rest[i + 2]) > 45) n++;
      return (100 * n) / (w * h);
    };
    return routes().flatMap((r) => r.scores.map((i) => [r.fate, NAMES[i], share(shot(zero.with(i, 1)))]));
  });
  fs.writeFileSync(`${out}/how-changed.json`, JSON.stringify(changed));
  const wrong = changed.filter(([fate, , pc]) => (fate === 'lost' ? pc > 0 : fate === 'faint' ? pc >= 1 || pc === 0 : pc < 2));
  assert.deepEqual(wrong, []);
  await b.close();
});

if (process.env.CLIP) {
  test('a filmed face: its points, its scores, and off again', async () => {
    const b = await chromium(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${process.env.CLIP}`]);
    const page = await b.newPage({ viewport: { width: 390, height: 844 } });
    const bad = watch(page, URL_);
    await ready(page);
    await page.click('#go');
    await page.waitForFunction(() => how.mode === 'camera' && how.presence > 0.8 && !how.live.warmup, null, { timeout: 120000 });
    assert.equal(await page.evaluate(() => how.tracker.points.length), 478);
    await page.waitForFunction(() => /scores? (is|are) moving/.test(document.getElementById('caption').textContent));
    await page.locator('#panes').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/how-clip.png` });
    await page.click('#go');
    await page.waitForFunction(() => how.mode === 'sample' && !document.getElementById('camera').srcObject);
    assert.deepEqual(bad, []);
    await b.close();
  });
}

run();
