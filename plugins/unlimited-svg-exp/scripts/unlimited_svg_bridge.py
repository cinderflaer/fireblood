#!/usr/bin/env python3
"""Local loopback bridge server for plugins/unlimited-svg-exp.

Binds strictly to 127.0.0.1:11439, classifies incoming raster images using
the exact same heuristic as gecko/img/src/classify.blood, and serves cached
Unlimited-SVG outputs (<sha256>.svg, <sha256[:12]>.svg, or <id>.svg) only
for Graphic images (logos, icons, buttons). Photographic images stay raster.
"""

import argparse
import base64
import hashlib
import io
import json
import os
import re
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from PIL import Image

DATA_URI_RE = re.compile(r"^data:image/([a-z0-9.+-]+);base64,(.+)$", re.I | re.S)


def classify_graphic_vs_photo(img_bytes: bytes) -> dict:
    im = Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    w, h = im.size
    if w == 0 or h == 0:
        return {"class": "Photo", "score": 0, "uniq4096": 0, "uniq512": 0, "uniq64": 0, "flat_pct": 0, "alpha_pct": 0}
    px = im.tobytes()
    n = w * h
    seen4096 = set()
    seen512 = set()
    seen64 = set()
    transparent = 0
    flat = 0
    edges = 0
    stride = w * 4
    for y in range(h):
        row = y * stride
        for x in range(w):
            o = row + x * 4
            r, g, b, a = px[o], px[o + 1], px[o + 2], px[o + 3]
            if a < 245:
                transparent += 1
            if a >= 16:
                seen4096.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4))
                seen512.add(((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5))
                seen64.add(((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6))
            if x + 1 < w:
                no = o + 4
                edges += 1
                if abs(r - px[no]) + abs(g - px[no + 1]) + abs(b - px[no + 2]) + abs(a - px[no + 3]) <= 12:
                    flat += 1
            if y + 1 < h:
                no = o + stride
                edges += 1
                if abs(r - px[no]) + abs(g - px[no + 1]) + abs(b - px[no + 2]) + abs(a - px[no + 3]) <= 12:
                    flat += 1
    u4096, u512, u64 = len(seen4096), len(seen512), len(seen64)
    flat_ratio = flat / max(1, edges)
    alpha_ratio = transparent / max(1, n)
    score = 0
    if u4096 <= 64: score += 45
    elif u4096 <= 140: score += 28
    elif u4096 <= 256: score += 10
    elif u4096 >= 400: score -= 25
    if u512 <= 32: score += 25
    elif u512 <= 64: score += 12
    elif u512 >= 100: score -= 20
    if u64 <= 12: score += 15
    elif u64 <= 20: score += 5
    elif u64 >= 24: score -= 15
    if flat_ratio >= 0.90: score += 15
    elif flat_ratio >= 0.70: score += 8
    elif flat_ratio < 0.55: score -= 15
    if alpha_ratio >= 0.05: score += 10
    mx = max(w, h)
    if mx <= 256: score += 10
    elif mx > 1024 and flat_ratio < 0.85: score -= 15
    score = max(0, min(100, score))
    return {
        "class": "Graphic" if score >= 55 else "Photo",
        "score": score,
        "uniq4096": u4096,
        "uniq512": u512,
        "uniq64": u64,
        "flat_pct": round(flat_ratio * 100),
        "alpha_pct": round(alpha_ratio * 100),
    }


def lookup_cached_svg(cache_dir: str, sha: str, img_id: str) -> bytes | None:
    if not cache_dir or not os.path.isdir(cache_dir):
        return None
    candidates = [f"{sha}.svg", f"{sha[:12]}.svg"]
    if img_id and "/" not in img_id and "\\" not in img_id and ".." not in img_id:
        candidates.append(f"{img_id}.svg")
    for name in candidates:
        path = os.path.join(cache_dir, name)
        if os.path.isfile(path):
            with open(path, "rb") as f:
                data = f.read()
            if data.strip():
                return data
    return None


def vectorize_via_fireblood_tool(tool_bin: str, raw: bytes, mime_ext: str) -> bytes | None:
    if not tool_bin or not os.path.isfile(tool_bin):
        return None
    ext = ".webp" if "webp" in mime_ext else ".png"
    with tempfile.TemporaryDirectory(prefix="usvg-fb-") as td:
        in_p = os.path.join(td, f"in{ext}")
        out_p = os.path.join(td, "out.svg")
        with open(in_p, "wb") as f:
            f.write(raw)
        proc = subprocess.run([tool_bin, "vectorize", in_p, out_p], capture_output=True, text=True, timeout=10)
        if proc.returncode == 0 and os.path.isfile(out_p):
            with open(out_p, "rb") as f:
                data = f.read()
            if data.strip():
                return data
    return None


def make_handler(cache_dir: str, tool_bin: str = ""):
    class BridgeHandler(BaseHTTPRequestHandler):
        def _send_json(self, code: int, body: dict):
            raw = json.dumps(body).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(raw)

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()

        def do_GET(self):
            if self.path == "/health":
                self._send_json(200, {"ok": True, "cache_dir": cache_dir})
            else:
                self._send_json(404, {"ok": False, "error": "not_found"})

        def do_POST(self):
            if self.path != "/vectorize":
                self._send_json(404, {"ok": False, "error": "not_found"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 16 * 1024 * 1024:
                    self._send_json(400, {"ok": False, "error": "invalid_length"})
                    return
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
                data_uri = payload.get("data_uri", "")
                m = DATA_URI_RE.match(data_uri)
                if not m:
                    self._send_json(400, {"ok": False, "error": "invalid_data_uri"})
                    return
                raw = base64.b64decode(re.sub(r"\s+", "", m.group(2)))
                sha = hashlib.sha256(raw).hexdigest()
                info = classify_graphic_vs_photo(raw)
                if info["class"] != "Graphic":
                    self._send_json(200, {"ok": True, "status": "skipped_photo", "sha256": sha, **info})
                    return
                svg_bytes = lookup_cached_svg(cache_dir, sha, payload.get("id", ""))
                status = "cached_svg"
                if svg_bytes is None and tool_bin:
                    svg_bytes = vectorize_via_fireblood_tool(tool_bin, raw, m.group(1).lower())
                    status = "vectorized_live"
                    if svg_bytes is not None and cache_dir and os.path.isdir(cache_dir):
                        with open(os.path.join(cache_dir, f"{sha}.svg"), "wb") as cf:
                            cf.write(svg_bytes)
                if svg_bytes is None:
                    self._send_json(200, {"ok": False, "status": "cache_miss", "sha256": sha, **info})
                    return
                b64 = base64.b64encode(svg_bytes).decode("ascii")
                self._send_json(200, {
                    "ok": True,
                    "status": status,
                    "sha256": sha,
                    "data_uri": f"data:image/svg+xml;base64,{b64}",
                    "svg": svg_bytes.decode("utf-8", errors="replace"),
                    **info,
                })
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)[:200]})

        def log_message(self, fmt, *args):
            pass

    return BridgeHandler


def main():
    ap = argparse.ArgumentParser(description="Unlimited-SVG local cache bridge (127.0.0.1)")
    ap.add_argument("--cache-dir", required=True, help="Directory containing <sha256>.svg outputs")
    ap.add_argument("--tool", default="", help="Optional path to fireblood-tool for live millisecond vectorization")
    ap.add_argument("--port", type=int, default=11439)
    args = ap.parse_args()
    server = HTTPServer(("127.0.0.1", args.port), make_handler(os.path.abspath(args.cache_dir), args.tool))
    print(f"unlimited-svg bridge listening on http://127.0.0.1:{args.port} (cache={args.cache_dir})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
