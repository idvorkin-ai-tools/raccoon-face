"""Static files for Raccoon Face, and nothing else: no route takes data in.

Loopback only: put an https proxy in front for a phone. The page's promise that a
face never leaves the phone is held up here twice: the server has no POST, and
the Content-Security-Policy lets the page talk to nobody but this server.
"""

import gzip
import hashlib
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

WEB = (Path(__file__).parent / "web").resolve()
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".wasm": "application/wasm",
    ".txt": "text/plain; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
}
PLAIN = "text/plain; charset=utf-8"
SQUEEZE = {".html", ".js", ".mjs", ".css", ".wasm", ".bin", ".json"}
# The same policy sits in a meta tag in web/*.html, for hosts that send no headers.
# `frame-ancestors` only works here; main.js refuses to run in a frame.
POLICY = "; ".join(
    [
        "default-src 'none'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob: mediastream:",
        "connect-src 'self'",
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ]
)
HEADERS = {
    "Content-Security-Policy": POLICY,
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
}

# path -> (mtime, gzipped body); the 11 MB wasm is worth squeezing once
_squeezed: dict[Path, tuple[float, bytes]] = {}


def squeezed(path: Path) -> bytes:
    mtime = path.stat().st_mtime
    hit = _squeezed.get(path)
    if hit and hit[0] == mtime:
        return hit[1]
    body = gzip.compress(path.read_bytes(), 6)
    _squeezed[path] = (mtime, body)
    return body


def find(url_path: str) -> Path | None:
    """The file a URL names, or None if it is missing, hidden or outside web/."""
    path = (WEB / unquote(url_path).lstrip("/")).resolve()
    if path.is_dir():
        path = path / "index.html"
    if not path.is_relative_to(WEB) or not path.is_file() or path.name.startswith("."):
        return None
    return path


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "raccoon-face"
    sys_version = ""

    def answer(self, status: int, body: bytes, kind: str, extra: dict[str, str] | None = None) -> None:
        self.send_response(status)
        for name, value in {**HEADERS, "Content-Type": kind, **(extra or {})}.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self) -> None:
        url_path = urlsplit(self.path).path
        if url_path == "/health":
            return self.answer(200, b"ok", PLAIN)
        path = find(url_path)
        if path is None:
            return self.answer(404, b"not here", PLAIN)
        stat = path.stat()
        etag = '"' + hashlib.sha256(f"{path}{stat.st_mtime_ns}{stat.st_size}".encode()).hexdigest()[:20] + '"'
        # vendor paths carry their version, so a phone may keep them for good
        forever = "/vendor/" in url_path
        extra = {
            "ETag": etag,
            "Cache-Control": "public, max-age=31536000, immutable" if forever else "no-cache",
            "Vary": "Accept-Encoding",
        }
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            for name, value in {**HEADERS, **extra}.items():
                self.send_header(name, value)
            self.end_headers()
            return None
        if path.suffix in SQUEEZE and "gzip" in self.headers.get("Accept-Encoding", ""):
            body = squeezed(path)
            extra["Content-Encoding"] = "gzip"
        else:
            body = path.read_bytes()
        return self.answer(200, body, TYPES.get(path.suffix, "application/octet-stream"), extra)

    do_HEAD = do_GET

    def log_message(self, format: str, *args: object) -> None:
        """Errors only: no record of who looked, or when."""
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            super().log_message(format, *args)


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8799
    print(f"raccoon-face on http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
