"""Serves the page's files (app/) to the window, on 127.0.0.1 only.

It serves files and nothing else: the bridge to the machine does not travel over HTTP.
"""
from __future__ import annotations

import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
}


def start(root: str) -> tuple[ThreadingHTTPServer, str]:
    """Starts the file server on a free port. Returns it with its origin, e.g. http://127.0.0.1:51234"""
    root = os.path.realpath(root)

    class Handler(BaseHTTPRequestHandler):
        server_version = "RavenDrive"

        def log_message(self, *a):
            pass

        def do_GET(self):
            # Only the window may ask: a request that names another host is refused.
            if self.headers.get("Host", "") != f"127.0.0.1:{self.server.server_address[1]}":
                return self._plain(403, b"forbidden")
            rel = unquote(urlparse(self.path).path).lstrip("/") or "index.html"
            path = os.path.realpath(os.path.join(root, rel))
            if os.path.commonpath([root, path]) != root or not os.path.isfile(path):
                return self._plain(404, b"not found")
            with open(path, "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", TYPES.get(os.path.splitext(path)[1].lower(), "application/octet-stream"))
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(data)

        def _plain(self, code, body):
            self.send_response(code)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"
