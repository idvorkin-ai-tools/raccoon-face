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
const TYPES = { html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', mjs: 'application/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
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
