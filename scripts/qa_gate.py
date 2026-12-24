#!/usr/bin/env python3
"""
Pixel Village Automated QA Gate (read-only verification for village-qa-auditor).

Checks:
  1. Binary alpha (alpha in {0, 255}) for all assets/sprites/*.png and assets/props/*.png
  2. Nav graph connectivity & coordinate bounds for assets/stage4_walk_nav.json AND index.html wide map (2688x756)
  3. JavaScript syntax (`node --check`) for primitives/*.js and inline <script> blocks in index.html
  4. server.py `py_compile` + isolated temporary SQLite HTTP smoke tests:
     /api/health, /api/manifest, /api/state, /api/board, /api/board/like, /api/board/comment,
     /api/assets/char, /api/assets/prop
  5. Optional headless browser PC (1440x900) + Mobile (390x844) viewport screenshots (--screenshots <dir>)

Exit code: 0 on PASS, 1 on REJECT.
"""

from __future__ import annotations

import argparse
import http.client
import importlib.util
import json
import os
import py_compile
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent


def find_node_binary() -> str | None:
    for candidate in (
        shutil.which("node"),
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
    ):
        if candidate and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def check_binary_alpha() -> dict[str, Any]:
    from PIL import Image

    targets = sorted((ROOT / "assets" / "sprites").glob("*.png")) + sorted(
        (ROOT / "assets" / "props").glob("*.png")
    )
    failures: list[dict[str, Any]] = []
    checked: list[str] = []

    if not targets:
        return {
            "name": "binary_alpha",
            "passed": False,
            "checked_count": 0,
            "failures": [{"error": "No PNG files found under assets/sprites or assets/props"}],
        }

    for path in targets:
        rel = str(path.relative_to(ROOT))
        checked.append(rel)
        try:
            with Image.open(path) as img:
                rgba = img.convert("RGBA")
                alpha = rgba.getchannel("A")
                hist = alpha.histogram()
                non_binary = sum(hist[1:255])
                if non_binary > 0:
                    bad_values = [v for v in range(1, 255) if hist[v] > 0][:8]
                    failures.append(
                        {
                            "file": rel,
                            "size": list(rgba.size),
                            "non_binary_pixels": non_binary,
                            "sample_alpha_values": bad_values,
                        }
                    )
        except Exception as exc:
            failures.append({"file": rel, "error": str(exc)})

    return {
        "name": "binary_alpha",
        "passed": len(failures) == 0,
        "checked_count": len(checked),
        "checked_files": checked,
        "failures": failures,
    }


def _validate_graph(
    label: str,
    nodes: dict[str, dict[str, Any]],
    edges: list[list[str]],
    width: int,
    height: int,
) -> list[str]:
    errs: list[str] = []
    if not nodes:
        return [f"{label}: nav graph has 0 nodes"]

    for nid, n in nodes.items():
        x, y = n.get("x"), n.get("y")
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            errs.append(f"{label}: node '{nid}' has non-numeric coordinates ({x}, {y})")
            continue
        if not (0 <= x <= width and 0 <= y <= height):
            errs.append(
                f"{label}: node '{nid}' out of bounds ({x}, {y}) for map {width}x{height}"
            )

    adj: dict[str, set[str]] = {nid: set() for nid in nodes}
    for pair in edges:
        if not isinstance(pair, list) or len(pair) != 2:
            errs.append(f"{label}: malformed edge {pair!r}")
            continue
        a, b = pair[0], pair[1]
        if a not in nodes or b not in nodes:
            errs.append(f"{label}: edge [{a}, {b}] references missing node")
            continue
        adj[a].add(b)
        adj[b].add(a)

    start = next(iter(nodes))
    seen: set[str] = {start}
    q = deque([start])
    while q:
        cur = q.popleft()
        for nxt in adj[cur]:
            if nxt not in seen:
                seen.add(nxt)
                q.append(nxt)

    unreachable = sorted(set(nodes.keys()) - seen)
    if unreachable:
        errs.append(f"{label}: disconnected/isolated nodes: {unreachable}")
    return errs


def check_nav_graphs() -> dict[str, Any]:
    errors: list[str] = []
    details: dict[str, Any] = {}

    nav_path = ROOT / "assets" / "stage4_walk_nav.json"
    if not nav_path.exists():
        errors.append("assets/stage4_walk_nav.json not found")
    else:
        data = json.loads(nav_path.read_text(encoding="utf-8"))
        mw, mh = data.get("map_size", [1344, 756])
        nodes = data.get("nodes") or {}
        edges = data.get("edges") or []
        details["stage4_walk_nav"] = {
            "map_size": [mw, mh],
            "node_count": len(nodes),
            "edge_count": len(edges),
        }
        errors.extend(_validate_graph("stage4_walk_nav.json", nodes, edges, mw, mh))

    index_path = ROOT / "index.html"
    node_bin = find_node_binary()
    if index_path.exists() and node_bin:
        extract_script = r"""
const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync(process.argv[1], 'utf8');
const m1 = html.match(/const WEST_NODES = \{[\s\S]*?\n    \};/);
const m2 = html.match(/const WEST_EDGES = \[[\s\S]*?\n    \];/);
const m3 = html.match(/function makeEastNodes\(offsetX\) \{[\s\S]*?\n    \}/);
const m4 = html.match(/const EAST_EDGES = \[[\s\S]*?\n    \];/);
if (!m1 || !m2 || !m3 || !m4) {
  console.error('Could not extract nav constants from index.html');
  process.exit(2);
}
const code = `${m1[0]}\n${m2[0]}\n${m3[0]}\n${m4[0]}\n({
  west: { nodes: WEST_NODES, edges: WEST_EDGES, width: 1344, height: 756 },
  east: { nodes: makeEastNodes(0), edges: EAST_EDGES, width: 1344, height: 756 },
  wide: {
    nodes: { ...WEST_NODES, ...makeEastNodes(1344) },
    edges: [...WEST_EDGES, ...EAST_EDGES, ['east_willow', 'east_entry']],
    width: 2688,
    height: 756
  }
})`;
const res = vm.runInNewContext(code);
console.log(JSON.stringify(res));
"""
        proc = subprocess.run(
            [node_bin, "-e", extract_script, str(index_path)],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode != 0:
            errors.append(f"index.html nav extraction failed: {proc.stderr.strip()}")
        else:
            parsed = json.loads(proc.stdout)
            for key in ("west", "east", "wide"):
                g = parsed[key]
                details[f"index_html_{key}"] = {
                    "map_size": [g["width"], g["height"]],
                    "node_count": len(g["nodes"]),
                    "edge_count": len(g["edges"]),
                }
                errors.extend(
                    _validate_graph(
                        f"index.html:{key}", g["nodes"], g["edges"], g["width"], g["height"]
                    )
                )

    return {
        "name": "nav_graph",
        "passed": len(errors) == 0,
        "details": details,
        "errors": errors,
    }


def check_js_syntax() -> dict[str, Any]:
    node_bin = find_node_binary()
    if not node_bin:
        return {
            "name": "js_syntax",
            "passed": False,
            "errors": ["`node` binary not found in PATH"],
        }

    errors: list[str] = []
    checked: list[str] = []

    for js_file in sorted((ROOT / "primitives").glob("*.js")):
        rel = str(js_file.relative_to(ROOT))
        checked.append(rel)
        proc = subprocess.run(
            [node_bin, "--check", str(js_file)], capture_output=True, text=True, timeout=15
        )
        if proc.returncode != 0:
            errors.append(f"{rel}: {proc.stderr.strip() or proc.stdout.strip()}")

    index_path = ROOT / "index.html"
    if not index_path.exists():
        errors.append("index.html not found")
    else:
        html = index_path.read_text(encoding="utf-8")
        inline_idx = 0
        for m in re.finditer(r"<script([^>]*)>(.*?)</script>", html, re.S | re.I):
            attrs, body = m.group(1), m.group(2)
            if re.search(r"\bsrc\s*=", attrs, re.I) or not body.strip():
                continue
            inline_idx += 1
            label = f"index.html#inline_script_{inline_idx}"
            checked.append(label)
            with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as tf:
                tf.write(body)
                tmp_js = tf.name
            try:
                proc = subprocess.run(
                    [node_bin, "--check", tmp_js], capture_output=True, text=True, timeout=15
                )
                if proc.returncode != 0:
                    errors.append(f"{label}: {proc.stderr.strip() or proc.stdout.strip()}")
            finally:
                try:
                    os.unlink(tmp_js)
                except OSError:
                    pass

    return {
        "name": "js_syntax",
        "passed": len(errors) == 0,
        "checked_count": len(checked),
        "checked_targets": checked,
        "errors": errors,
    }


def _http_json(
    port: int, method: str, path: str, payload: dict[str, Any] | None = None
) -> tuple[int, dict[str, Any]]:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
        headers = {"Content-Type": "application/json"} if body is not None else {}
        conn.request(method, path, body=body, headers=headers)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8")
        return resp.status, json.loads(raw) if raw else {}
    finally:
        conn.close()


def check_server_and_sqlite_smoke() -> dict[str, Any]:
    server_path = ROOT / "server.py"
    errors: list[str] = []
    endpoints_verified: list[str] = []

    try:
        py_compile.compile(str(server_path), doraise=True)
    except py_compile.PyCompileError as exc:
        return {
            "name": "server_sqlite_smoke",
            "passed": False,
            "errors": [f"py_compile failed: {exc}"],
        }

    spec = importlib.util.spec_from_file_location("pv_server_under_test", server_path)
    if spec is None or spec.loader is None:
        return {
            "name": "server_sqlite_smoke",
            "passed": False,
            "errors": ["Failed to load server.py module spec"],
        }
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    with tempfile.TemporaryDirectory(prefix="pv_qa_sqlite_") as tmpdir:
        db_path = os.path.join(tmpdir, "smoke.db")
        mod.init_db(db_path)
        httpd = mod.ThreadingHTTPServer(("127.0.0.1", 0), mod.make_handler(db_path))
        port = httpd.server_address[1]
        th = threading.Thread(target=httpd.serve_forever, daemon=True)
        th.start()
        try:
            st, js = _http_json(port, "GET", "/api/health")
            if st != 200 or not js.get("ok") or not js.get("sqlite"):
                errors.append(f"GET /api/health unexpected: status={st}, body={js}")
            else:
                endpoints_verified.append("GET /api/health")

            st, js = _http_json(port, "GET", "/village/api/health")
            if st != 200 or not js.get("ok"):
                errors.append(f"GET /village/api/health unexpected: status={st}, body={js}")
            else:
                endpoints_verified.append("GET /village/api/health")

            st, js = _http_json(port, "GET", "/api/manifest")
            if st != 200 or js.get("id") != "pixel-village":
                errors.append(f"GET /api/manifest unexpected: status={st}, body={js}")
            else:
                endpoints_verified.append("GET /api/manifest")

            st, js = _http_json(
                port,
                "POST",
                "/api/board",
                {
                    "id": "qa_post_1",
                    "category": "note",
                    "title": "QA Smoke Post",
                    "body": "Testing temp SQLite persistence",
                    "author": "qa-auditor",
                },
            )
            if st != 200 or not js.get("ok"):
                errors.append(f"POST /api/board failed: status={st}, body={js}")
            else:
                endpoints_verified.append("POST /api/board")

            st, js = _http_json(port, "POST", "/api/board/like", {"id": "qa_post_1"})
            if st != 200 or js.get("likes") != 1:
                errors.append(f"POST /api/board/like failed: status={st}, body={js}")
            else:
                endpoints_verified.append("POST /api/board/like")

            st, js = _http_json(
                port,
                "POST",
                "/api/board/comment",
                {"id": "qa_post_1", "author": "qa-auditor", "text": "smoke comment"},
            )
            if st != 200 or len(js.get("comments") or []) != 1:
                errors.append(f"POST /api/board/comment failed: status={st}, body={js}")
            else:
                endpoints_verified.append("POST /api/board/comment")

            st, js = _http_json(
                port,
                "POST",
                "/api/assets/char",
                {
                    "id": "qa_char_1",
                    "name": "QA测试员",
                    "defaultRole": "审计官",
                    "src": "data:image/png;base64,iVBORw0KGgo=",
                    "color": "#69c98d",
                    "recipe": {"skin": "ivory"},
                },
            )
            if st != 200 or not js.get("ok"):
                errors.append(f"POST /api/assets/char failed: status={st}, body={js}")
            else:
                endpoints_verified.append("POST /api/assets/char")

            st, js = _http_json(
                port,
                "POST",
                "/api/assets/prop",
                {
                    "id": "qa_prop_1",
                    "label": "QA测试桌",
                    "src": "data:image/png;base64,iVBORw0KGgo=",
                    "defaultScale": 0.9,
                    "rx": 34,
                    "ry": 16,
                    "recipe": {"baseType": "round_table"},
                },
            )
            if st != 200 or not js.get("ok"):
                errors.append(f"POST /api/assets/prop failed: status={st}, body={js}")
            else:
                endpoints_verified.append("POST /api/assets/prop")

            st, js = _http_json(port, "GET", "/api/state")
            if st != 200 or not js.get("ok"):
                errors.append(f"GET /api/state failed: status={st}, body={js}")
            else:
                post_ids = [p["id"] for p in js.get("boardPosts") or []]
                char_ids = [c["id"] for c in js.get("customChars") or []]
                prop_ids = [p["id"] for p in js.get("customProps") or []]
                if "qa_post_1" not in post_ids:
                    errors.append("GET /api/state missing persisted qa_post_1")
                if "qa_char_1" not in char_ids:
                    errors.append("GET /api/state missing persisted qa_char_1")
                if "qa_prop_1" not in prop_ids:
                    errors.append("GET /api/state missing persisted qa_prop_1")
                if not errors:
                    endpoints_verified.append("GET /api/state (roundtrip)")
        except Exception as exc:
            errors.append(f"HTTP smoke exception: {exc}")
        finally:
            httpd.shutdown()
            httpd.server_close()

    return {
        "name": "server_sqlite_smoke",
        "passed": len(errors) == 0,
        "endpoints_verified": endpoints_verified,
        "errors": errors,
    }


def capture_screenshots(out_dir: Path) -> dict[str, Any]:
    """Optional headless browser PC (1440x900) + Mobile (390x844) visual capture."""
    out_dir.mkdir(parents=True, exist_ok=True)
    server_path = ROOT / "server.py"
    spec = importlib.util.spec_from_file_location("pv_server_shot", server_path)
    if spec is None or spec.loader is None:
        return {"name": "screenshots", "passed": False, "errors": ["Cannot load server.py"]}
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    with tempfile.TemporaryDirectory(prefix="pv_qa_shot_") as tmpdir:
        db_path = os.path.join(tmpdir, "shot.db")
        mod.init_db(db_path)
        httpd = mod.ThreadingHTTPServer(("127.0.0.1", 0), mod.make_handler(db_path))
        port = httpd.server_address[1]
        th = threading.Thread(target=httpd.serve_forever, daemon=True)
        th.start()
        try:
            proto = "http"
            target_url = proto + f"://127.0.0.1:{port}/index.html"
            pc_png = out_dir / "pc_1440x900.png"
            mob_png = out_dir / "mobile_390x844.png"

            try:
                from playwright.sync_api import sync_playwright  # type: ignore

                with sync_playwright() as p:
                    browser = p.chromium.launch()
                    for w, h, target in ((1440, 900, pc_png), (390, 844, mob_png)):
                        page = browser.new_page(viewport={"width": w, "height": h})
                        page.goto(target_url, wait_until="networkidle", timeout=20000)
                        page.wait_for_timeout(800)
                        page.screenshot(path=str(target), full_page=False)
                        page.close()
                    browser.close()
                return {
                    "name": "screenshots",
                    "passed": True,
                    "driver": "playwright",
                    "files": [str(pc_png), str(mob_png)],
                }
            except ImportError:
                pass

            chrome_candidates = [
                shutil.which("google-chrome"),
                shutil.which("chromium"),
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Chromium.app/Contents/MacOS/Chromium",
            ]
            chrome = next((c for c in chrome_candidates if c and os.path.exists(c)), None)
            if not chrome:
                return {
                    "name": "screenshots",
                    "passed": False,
                    "errors": ["Neither playwright nor headless Chrome/Chromium is available"],
                }

            for w, h, target in ((1440, 900, pc_png), (390, 844, mob_png)):
                proc = subprocess.run(
                    [
                        chrome,
                        "--headless=new",
                        "--disable-gpu",
                        "--no-sandbox",
                        f"--window-size={w},{h}",
                        "--virtual-time-budget=2000",
                        f"--screenshot={target}",
                        target_url,
                    ],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if proc.returncode != 0 or not target.exists():
                    return {
                        "name": "screenshots",
                        "passed": False,
                        "driver": "chrome-headless",
                        "errors": [proc.stderr.strip() or f"Failed to capture {target.name}"],
                    }
            return {
                "name": "screenshots",
                "passed": True,
                "driver": "chrome-headless",
                "files": [str(pc_png), str(mob_png)],
            }
        finally:
            httpd.shutdown()
            httpd.server_close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Pixel Village Automated QA Gate")
    parser.add_argument(
        "--screenshots",
        metavar="DIR",
        default=None,
        help="Optional directory to capture PC (1440x900) and Mobile (390x844) viewport screenshots",
    )
    parser.add_argument("--json", action="store_true", help="Emit JSON report only")
    args = parser.parse_args(argv)

    t0 = time.time()
    checks = [
        check_binary_alpha(),
        check_nav_graphs(),
        check_js_syntax(),
        check_server_and_sqlite_smoke(),
    ]
    if args.screenshots:
        checks.append(capture_screenshots(Path(args.screenshots).resolve()))

    passed = all(c["passed"] for c in checks)
    report = {
        "verdict": "PASS" if passed else "REJECT",
        "elapsed_sec": round(time.time() - t0, 3),
        "repo_root": str(ROOT),
        "checks": checks,
    }

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"=== Pixel Village QA Gate: {report['verdict']} ({report['elapsed_sec']}s) ===")
        for c in checks:
            mark = "PASS" if c["passed"] else "FAIL"
            print(f"  [{mark}] {c['name']}")
            for err in c.get("errors") or []:
                print(f"         - {err}")
            for fail in c.get("failures") or []:
                print(f"         - {fail}")
        if args.screenshots and checks[-1].get("files"):
            print("  Screenshots:", ", ".join(checks[-1]["files"]))

    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
