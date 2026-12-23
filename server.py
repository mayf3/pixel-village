#!/usr/bin/env python3
"""
Pixel Village Studio Local Server (zero third-party dependencies).
Serves the game editor workbench on 127.0.0.1:18830 and exposes /api/health & /api/manifest
for integration with Mayf3 Portal (:18900) and Pixel Game Lab (game-workbench).
"""
import argparse
import json
import os
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
MANIFEST_PATH = os.path.join(ROOT, "workbench.manifest.json")


class PixelVillageHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        pass

    def _send_json(self, obj, status=HTTPStatus.OK):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/health":
            self._send_json({
                "ok": True,
                "service": "pixel-village-studio",
                "root": ROOT,
            })
            return
        if path == "/api/manifest":
            if os.path.exists(MANIFEST_PATH):
                with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
                    self._send_json(json.load(f))
            else:
                self._send_json({"error": "manifest_not_found"}, HTTPStatus.NOT_FOUND)
            return
        super().do_GET()


def main():
    ap = argparse.ArgumentParser(description="Pixel Village Studio Local Server")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=18830)
    args = ap.parse_args()

    srv = ThreadingHTTPServer((args.host, args.port), PixelVillageHandler)
    print(f"Pixel Village Studio running at http://{args.host}:{args.port}/", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
