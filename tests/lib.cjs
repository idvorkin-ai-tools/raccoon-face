// Shared by the tests: Playwright, a browser with software 3D, and where the site is.
//   URL=<address>/   test that address (end it with a slash)
//   URL=pages        serve web/ here the way GitHub Pages does: under /raccoon-face/, no headers of our own
//   neither          the server from ./serve.sh
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
exports.pw = require(process.env.PLAYWRIGHT || 'playwright');
exports.GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const WEB = path.join(__dirname, '../web');
const TYPES = { html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', mjs: 'application/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', json: 'application/json', webmanifest: 'application/manifest+json' };
function likePages() {
  const server = http.createServer((req, res) => {
    const at = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(WEB, at.replace(/^\/raccoon-face\//, '/').replace(/\/$/, '/index.html'));
    if (!at.startsWith('/raccoon-face/') || !file.startsWith(WEB) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).slice(1)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  server.unref();
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${server.address().port}/raccoon-face/`)));
}
exports.site = async () => (process.env.URL === 'pages' ? likePages() : process.env.URL || 'http://127.0.0.1:8799/');

/** Collect what must stay empty: page errors and requests to anywhere else.
 * (XNNPACK is the model saying hello. The stylesheet line is Playwright's own, one per WebKit screenshot.) */
exports.watch = (page, home) => {
  const bad = [];
  page.setDefaultTimeout(120000); // software drawing on a busy machine is slow
  page.on('pageerror', (e) => bad.push(`error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/XNNPACK|Refused to apply a stylesheet/.test(m.text()) && bad.push(`console: ${m.text()}`));
  page.on('request', (r) => !r.url().startsWith(home) && !/^(blob|data):/.test(r.url()) && bad.push(`outside: ${r.url()}`));
  return bad;
};
/** Refuse the camera the way a person does. */
exports.refuse = (page) => page.addInitScript(() => {
  const no = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  if (window.MediaDevices) MediaDevices.prototype.getUserMedia = no;
  else Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: no } });
});
/** test(name, run) collects, run() runs them all, or those with ONLY=<words> in the name. */
exports.runner = (setHome) => {
  const tests = [];
  return {
    test: (name, body) => tests.push([name, body]),
    async run() {
      setHome(await exports.site());
      let failed = 0;
      for (const [name, body] of tests) {
        if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
        try {
          await body();
          console.log('ok  ', name);
        } catch (err) {
          failed++;
          console.log('FAIL', name, '\n    ', String(err.message).slice(0, 900));
        }
      }
      process.exit(failed ? 1 : 0);
    },
  };
};
