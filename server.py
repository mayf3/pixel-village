#!/usr/bin/env python3
"""
Pixel Village Studio Server (zero third-party dependencies, Python 3 stdlib + SQLite3).
Serves the game editor workbench on 127.0.0.1:18830, keeps /api/health & /api/manifest
for Mayf3 Portal & Pixel Game Lab, and provides shared SQLite persistence for:
  - Giant Community Board (posts, likes, comments)
  - Shared Character Repo (forged pixel avatars)
  - Shared Prop Repo (forged tables & furniture)
  - Shared Residents / Claimed Avatars
"""
import argparse
import json
import os
import sqlite3
import time
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
MANIFEST_PATH = os.path.join(ROOT, "workbench.manifest.json")
DEFAULT_DB = os.path.join(ROOT, "data", "village.db")


def init_db(db_path):
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS board_posts (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link TEXT DEFAULT '',
        author TEXT NOT NULL,
        avatar_src TEXT DEFAULT '',
        image_data TEXT DEFAULT '',
        likes INTEGER DEFAULT 0,
        comments_json TEXT DEFAULT '[]',
        created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS custom_chars (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT DEFAULT '群友居民',
        src TEXT NOT NULL,
        color TEXT DEFAULT '#e8a33d',
        recipe_json TEXT DEFAULT '{}',
        created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS custom_props (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        src TEXT NOT NULL,
        default_scale REAL DEFAULT 0.9,
        rx INTEGER DEFAULT 34,
        ry INTEGER DEFAULT 16,
        recipe_json TEXT DEFAULT '{}',
        created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS kv_state (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );
    """)
    conn.commit()
    conn.close()


def make_handler(db_path):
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
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()
            self.wfile.write(raw)

        def _read_json(self):
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 0 or length > 8 * 1024 * 1024:
                return {}
            raw = self.rfile.read(length)
            return json.loads(raw.decode("utf-8"))

        def _norm_api_path(self):
            path = urlparse(self.path).path
            if path.startswith("/village/api/"):
                return path[len("/village"):]
            return path

        def do_OPTIONS(self):
            self._send_json({"ok": True})

        def do_GET(self):
            path = self._norm_api_path()
            if path == "/api/health":
                self._send_json({
                    "ok": True,
                    "service": "pixel-village-studio",
                    "root": ROOT,
                    "sqlite": True,
                })
                return
            if path == "/api/manifest":
                if os.path.exists(MANIFEST_PATH):
                    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
                        self._send_json(json.load(f))
                else:
                    self._send_json({"error": "manifest_not_found"}, HTTPStatus.NOT_FOUND)
                return
            if path == "/api/state":
                conn = sqlite3.connect(db_path)
                conn.row_factory = sqlite3.Row
                posts = [
                    {
                        "id": r["id"],
                        "category": r["category"],
                        "title": r["title"],
                        "body": r["body"],
                        "link": r["link"],
                        "author": r["author"],
                        "avatarSrc": r["avatar_src"],
                        "imageData": r["image_data"],
                        "likes": r["likes"],
                        "comments": json.loads(r["comments_json"] or "[]"),
                        "createdAt": r["created_at"],
                    }
                    for r in conn.execute("SELECT * FROM board_posts ORDER BY created_at DESC LIMIT 120")
                ]
                chars = [
                    {
                        "id": r["id"],
                        "name": r["name"],
                        "defaultRole": r["role"],
                        "src": r["src"],
                        "color": r["color"],
                        "recipe": json.loads(r["recipe_json"] or "{}"),
                    }
                    for r in conn.execute("SELECT * FROM custom_chars ORDER BY created_at DESC LIMIT 100")
                ]
                props = [
                    {
                        "id": r["id"],
                        "label": r["label"],
                        "src": r["src"],
                        "defaultScale": r["default_scale"],
                        "rx": r["rx"],
                        "ry": r["ry"],
                        "recipe": json.loads(r["recipe_json"] or "{}"),
                    }
                    for r in conn.execute("SELECT * FROM custom_props ORDER BY created_at DESC LIMIT 100")
                ]
                kv = {}
                for r in conn.execute("SELECT key, value_json FROM kv_state"):
                    kv[r["key"]] = json.loads(r["value_json"])
                conn.close()
                self._send_json({
                    "ok": True,
                    "boardPosts": posts,
                    "customChars": chars,
                    "customProps": props,
                    "kv": kv,
                })
                return
            super().do_GET()

        def do_POST(self):
            path = self._norm_api_path()
            try:
                data = self._read_json()
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, HTTPStatus.BAD_REQUEST)
                return

            now = int(time.time() * 1000)
            conn = sqlite3.connect(db_path)
            try:
                if path == "/api/board":
                    pid = data.get("id") or f"post_{now}"
                    conn.execute(
                        """INSERT OR REPLACE INTO board_posts
                           (id, category, title, body, link, author, avatar_src, image_data, likes, comments_json, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            pid,
                            str(data.get("category", "note"))[:32],
                            str(data.get("title", "无题"))[:120],
                            str(data.get("body", ""))[:2000],
                            str(data.get("link", ""))[:500],
                            str(data.get("author", "神秘群友"))[:40],
                            str(data.get("avatarSrc", "")),
                            str(data.get("imageData", "")),
                            int(data.get("likes", 0)),
                            json.dumps(data.get("comments", []), ensure_ascii=False),
                            int(data.get("createdAt") or now),
                        ),
                    )
                    conn.commit()
                    self._send_json({"ok": True, "id": pid})
                    return

                if path == "/api/board/like":
                    pid = str(data.get("id", ""))
                    conn.execute("UPDATE board_posts SET likes = likes + 1 WHERE id = ?", (pid,))
                    conn.commit()
                    row = conn.execute("SELECT likes FROM board_posts WHERE id = ?", (pid,)).fetchone()
                    self._send_json({"ok": True, "likes": row[0] if row else 0})
                    return

                if path == "/api/board/comment":
                    pid = str(data.get("id", ""))
                    row = conn.execute("SELECT comments_json FROM board_posts WHERE id = ?", (pid,)).fetchone()
                    if not row:
                        self._send_json({"ok": False, "error": "not_found"}, HTTPStatus.NOT_FOUND)
                        return
                    comments = json.loads(row[0] or "[]")
                    comments.append({
                        "author": str(data.get("author", "群友"))[:40],
                        "text": str(data.get("text", ""))[:300],
                        "ts": now,
                    })
                    conn.execute(
                        "UPDATE board_posts SET comments_json = ? WHERE id = ?",
                        (json.dumps(comments, ensure_ascii=False), pid),
                    )
                    conn.commit()
                    self._send_json({"ok": True, "comments": comments})
                    return

                if path == "/api/assets/char":
                    cid = data.get("id") or f"char_{now}"
                    conn.execute(
                        """INSERT OR REPLACE INTO custom_chars
                           (id, name, role, src, color, recipe_json, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?)""",
                        (
                            cid,
                            str(data.get("name", "新群友"))[:40],
                            str(data.get("defaultRole", "群友居民"))[:60],
                            str(data.get("src", "")),
                            str(data.get("color", "#e8a33d"))[:24],
                            json.dumps(data.get("recipe", {}), ensure_ascii=False),
                            now,
                        ),
                    )
                    conn.commit()
                    self._send_json({"ok": True, "id": cid})
                    return

                if path == "/api/assets/prop":
                    pid = data.get("id") or f"prop_{now}"
                    conn.execute(
                        """INSERT OR REPLACE INTO custom_props
                           (id, label, src, default_scale, rx, ry, recipe_json, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            pid,
                            str(data.get("label", "自定义家具"))[:40],
                            str(data.get("src", "")),
                            float(data.get("defaultScale", 0.9)),
                            int(data.get("rx", 34)),
                            int(data.get("ry", 16)),
                            json.dumps(data.get("recipe", {}), ensure_ascii=False),
                            now,
                        ),
                    )
                    conn.commit()
                    self._send_json({"ok": True, "id": pid})
                    return

                if path == "/api/kv":
                    key = str(data.get("key", ""))[:64]
                    if not key:
                        self._send_json({"ok": False, "error": "missing_key"}, HTTPStatus.BAD_REQUEST)
                        return
                    conn.execute(
                        "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES (?, ?, ?)",
                        (key, json.dumps(data.get("value"), ensure_ascii=False), now),
                    )
                    conn.commit()
                    self._send_json({"ok": True})
                    return

                self._send_json({"ok": False, "error": "unknown_endpoint"}, HTTPStatus.NOT_FOUND)
            finally:
                conn.close()

    return PixelVillageHandler


def main():
    ap = argparse.ArgumentParser(description="Pixel Village Studio Server")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=18830)
    ap.add_argument("--db", default=DEFAULT_DB)
    args = ap.parse_args()

    init_db(args.db)
    srv = ThreadingHTTPServer((args.host, args.port), make_handler(args.db))
    print(f"Pixel Village Studio running at http://{args.host}:{args.port}/ (db={args.db})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
