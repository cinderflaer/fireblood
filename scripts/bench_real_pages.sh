#!/usr/bin/env bash
set -euo pipefail

# Real browser startup & page-load benchmark:
#   1) Stock Gecko baseline: raw fireblood-browser (no LD_PRELOAD, no fireblood-user.js, no fireblood-d)
#   2) Fireblood 0.1.9:      full /run/current-system/sw/bin/fireblood stack (--no-import)
#
# Safety: ALWAYS uses fresh isolated temp profiles + random Marionette ports + --no-remote --headless.
# Never reads, writes, or signals ~/.fireblood/default or any existing browser PID.

OUT_MD="${1:-/home/cinder/.gemini/antigravity/brain/a36ca87c-9de2-4355-b8b2-e71be429a354/scratch/real-browser-bench.md}"
RUNS="${RUNS:-3}"
STOCK_BIN="${STOCK_BIN:-/run/current-system/sw/lib/fireblood-runtime/bin/fireblood-browser}"
FB_BIN="${FB_BIN:-/run/current-system/sw/bin/fireblood}"

exec python3 - "$OUT_MD" "$RUNS" "$STOCK_BIN" "$FB_BIN" <<'PYEOF'
import http.server
import json
import os
import shutil
import signal
import socket
import statistics
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zlib

OUT_MD = sys.argv[1]
RUNS = int(sys.argv[2])
STOCK_BIN = sys.argv[3]
FB_BIN = sys.argv[4]

LIVE_SITES = [
    ("example.com", "https://example.com/"),
    ("news.ycombinator.com", "https://news.ycombinator.com/"),
    ("en.wikipedia.org/wiki/Firefox", "https://en.wikipedia.org/wiki/Firefox"),
    ("github.com/cinderflaer/fireblood", "https://github.com/cinderflaer/fireblood"),
]

# ---------- Helpers ----------

def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

def write_base_user_js(profile_dir, port):
    os.makedirs(profile_dir, exist_ok=True)
    # Write into prefs.js so `fireblood launch` can deploy its own user.js intact
    # while still binding Marionette to our isolated random free port.
    prefs_js = os.path.join(profile_dir, "prefs.js")
    prefs = [
        f'user_pref("marionette.port", {port});',
        'user_pref("marionette.log.level", "Error");',
        'user_pref("browser.shell.checkDefaultBrowser", false);',
        'user_pref("browser.startup.homepage_override.mstone", "ignore");',
        'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
        'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
        'user_pref("browser.tabs.warnOnClose", false);',
        'user_pref("browser.sessionstore.resume_from_crash", false);',
        'user_pref("browser.startup.page", 0);',
        'user_pref("browser.startup.homepage", "about:blank");',
    ]
    with open(prefs_js, "w", encoding="utf-8") as f:
        f.write("\n".join(prefs) + "\n")

def tree_pids(root_pid):
    children = {}
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        pid = int(name)
        try:
            with open(f"/proc/{pid}/stat", "r", encoding="utf-8") as f:
                stat = f.read()
            rparen = stat.rfind(")")
            ppid = int(stat[rparen + 2:].split()[1])
            children.setdefault(ppid, []).append(pid)
        except OSError:
            continue
    seen = []
    stack = [root_pid]
    while stack:
        p = stack.pop()
        if p in seen:
            continue
        seen.append(p)
        for c in children.get(p, []):
            stack.append(c)
    return seen

def measure_tree_mem_mib(root_pid):
    pids = tree_pids(root_pid)
    total_pss_kb = 0
    total_rss_kb = 0
    alive = 0
    for pid in pids:
        try:
            with open(f"/proc/{pid}/smaps_rollup", "r", encoding="utf-8") as f:
                text = f.read()
            alive += 1
            for line in text.splitlines():
                if line.startswith("Pss:"):
                    total_pss_kb += int(line.split()[1])
                elif line.startswith("Rss:"):
                    total_rss_kb += int(line.split()[1])
        except OSError:
            continue
    return {
        "procs": alive,
        "pss_mib": total_pss_kb / 1024.0,
        "rss_mib": total_rss_kb / 1024.0,
    }

def kill_tree(proc):
    if proc is None:
        return
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except OSError:
        pass
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            pass
        try:
            proc.wait(timeout=3)
        except Exception:
            pass

# ---------- Minimal Marionette Client ----------

class MarionetteClient:
    def __init__(self, host, port, timeout=60.0):
        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.sock.settimeout(timeout)
        self.buf = b""
        self.msg_id = 0
        self.greeting = self._recv_json()

    def _recv_exact(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("Marionette closed connection")
            self.buf += chunk
        data = self.buf[:n]
        self.buf = self.buf[n:]
        return data

    def _recv_json(self):
        while b":" not in self.buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("Marionette closed connection")
            self.buf += chunk
        idx = self.buf.index(b":")
        length = int(self.buf[:idx].decode("ascii"))
        self.buf = self.buf[idx + 1:]
        payload = self._recv_exact(length)
        return json.loads(payload.decode("utf-8"))

    def cmd(self, name, params=None):
        self.msg_id += 1
        mid = self.msg_id
        msg = [0, mid, name, params or {}]
        raw = json.dumps(msg).encode("utf-8")
        frame = f"{len(raw)}:".encode("ascii") + raw
        self.sock.sendall(frame)
        while True:
            resp = self._recv_json()
            if isinstance(resp, list) and len(resp) == 4 and resp[0] == 1 and resp[1] == mid:
                if resp[2] is not None:
                    raise RuntimeError(f"Marionette {name} error: {resp[2]}")
                return resp[3]

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass

def launch_browser(mode, profile_dir, port):
    write_base_user_js(profile_dir, port)
    env = os.environ.copy()
    env["MOZ_HEADLESS"] = "1"
    env.pop("LD_PRELOAD", None)
    if mode == "stock":
        cmd = [STOCK_BIN, "--no-remote", "--profile", profile_dir, "--headless", "--marionette"]
    elif mode == "fireblood":
        cmd = [
            FB_BIN, "launch",
            "--profile", profile_dir,
            "--no-import",
            "--",
            "--no-remote", "--headless", "--marionette",
        ]
    else:
        raise ValueError(mode)
    t0 = time.monotonic()
    proc = subprocess.Popen(
        cmd,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    deadline = t0 + 30.0
    client = None
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"{mode} exited prematurely with {proc.returncode}")
        try:
            client = MarionetteClient("127.0.0.1", port, timeout=30.0)
            break
        except (OSError, ConnectionError):
            time.sleep(0.015)
    if client is None:
        kill_tree(proc)
        raise TimeoutError(f"{mode} Marionette did not become ready within 30s")
    client.cmd("WebDriver:NewSession", {})
    marionette_ms = (time.monotonic() - t0) * 1000.0
    client.cmd("WebDriver:Navigate", {"url": "about:blank"})
    first_page_ms = (time.monotonic() - t0) * 1000.0
    return proc, client, marionette_ms, first_page_ms

def quit_browser(proc, client):
    try:
        client.cmd("Marionette:Quit", {"flags": ["eForceQuit"]})
    except Exception:
        pass
    client.close()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        kill_tree(proc)

def nav_timing(client):
    js = """
    const e = performance.getEntriesByType('navigation')[0];
    if (e) {
      return {
        ttfb: Math.max(0, e.responseStart - e.requestStart),
        dii: Math.max(0, e.domInteractive - e.startTime),
        dcl: Math.max(0, e.domContentLoadedEventEnd - e.startTime),
        load: Math.max(0, e.loadEventEnd - e.startTime),
        transfer: e.transferSize || 0,
        ready: document.readyState,
      };
    }
    const t = performance.timing;
    return {
      ttfb: Math.max(0, t.responseStart - t.requestStart),
      dii: Math.max(0, t.domInteractive - t.navigationStart),
      dcl: Math.max(0, t.domContentLoadedEventEnd - t.navigationStart),
      load: Math.max(0, t.loadEventEnd - t.navigationStart),
      transfer: -1,
      ready: document.readyState,
    };
    """
    return client.cmd("WebDriver:ExecuteScript", {"script": js, "args": []})["value"]

def navigate_timed(client, url):
    t0 = time.monotonic()
    client.cmd("WebDriver:Navigate", {"url": url})
    wall_ms = (time.monotonic() - t0) * 1000.0
    nt = nav_timing(client)
    nt["wall_ms"] = wall_ms
    return nt

# ---------- Local Multi-Asset Server ----------

def make_png(width, height, seed):
    def chunk(ctype, data):
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
    raw = bytearray()
    s = seed & 0xFFFFFFFF
    for y in range(height):
        raw.append(0)
        for x in range(width):
            s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
            r = (x * 255 // max(1, width - 1) + (s >> 24) % 17) & 0xFF
            g = (y * 255 // max(1, height - 1) + (s >> 16) % 17) & 0xFF
            b = ((x ^ y) + (s >> 8) % 31) & 0xFF
            raw.extend((r, g, b))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")

def build_local_assets():
    assets = {}
    css_parts = ["body{font-family:sans-serif;margin:0;padding:16px;background:#1a1a1a;color:#eee;}"]
    for i in range(2800):
        css_parts.append(f".c{i}{{padding:{i%12}px;margin:{i%8}px;color:#{(i*2654435761)&0xFFFFFF:06x};}}")
    css = "\n".join(css_parts).encode("utf-8")
    assets["/styles.css"] = ("text/css; charset=utf-8", css)

    js_parts = ["window.__fbItems = [];"]
    for i in range(2200):
        js_parts.append(f"window.__fbItems.push({i} * 3 + {(i*7)%19});")
    js_parts.append("window.__fbSum = window.__fbItems.reduce((a,b)=>a+b,0);")
    js = "\n".join(js_parts).encode("utf-8")
    assets["/app.js"] = ("application/javascript; charset=utf-8", js)

    for i in range(6):
        assets[f"/img{i}.png"] = ("image/png", make_png(320, 240, 100 + i * 37))

    for i in range(2):
        circles = "".join(
            f'<circle cx="{(j*29)%300+10}" cy="{(j*43)%220+10}" r="{8+j%20}" fill="#{(j*123457+i*999)&0xFFFFFF:06x}" opacity="0.6"/>'
            for j in range(120)
        )
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">{circles}</svg>'.encode("utf-8")
        assets[f"/vec{i}.svg"] = ("image/svg+xml", svg)

    imgs_html = "\n".join(
        [f'<img src="/img{i}.png" width="320" height="240" alt="img{i}">' for i in range(6)]
        + [f'<img src="/vec{i}.svg" width="320" height="240" alt="vec{i}">' for i in range(2)]
    )
    html = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Fireblood Bench</title>
<link rel="stylesheet" href="/styles.css">
</head><body>
<h1>Fireblood Local Multi-Asset Benchmark</h1>
<div id="grid">{imgs_html}</div>
<p id="out"></p>
<script src="/app.js"></script>
<script>document.getElementById('out').textContent = 'sum=' + window.__fbSum;</script>
</body></html>""".encode("utf-8")
    assets["/index.html"] = ("text/html; charset=utf-8", html)
    return assets

def start_local_server(assets):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            path = self.path.split("?", 1)[0]
            item = assets.get(path)
            if not item:
                self.send_response(404)
                self.end_headers()
                return
            ctype, data = item
            etag = f'"{zlib.crc32(data) & 0xFFFFFFFF:08x}"'
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304)
                self.send_header("ETag", etag)
                self.send_header("Cache-Control", "public, max-age=3600")
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "public, max-age=3600")
            self.end_headers()
            self.wfile.write(data)
        def log_message(self, fmt, *args):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, port

# ---------- Benchmark Suites ----------

def stats(vals):
    if not vals:
        return {"med": 0.0, "min": 0.0, "max": 0.0}
    return {
        "med": statistics.median(vals),
        "min": min(vals),
        "max": max(vals),
    }

def fmt_stat(st):
    return f'{st["med"]:.1f} ({st["min"]:.1f}–{st["max"]:.1f})'

def run_startup_suite(mode, tmp_root):
    cold_m, cold_p = [], []
    warm_m, warm_p = [], []
    for r in range(RUNS):
        prof = tempfile.mkdtemp(prefix=f"{mode}-start-{r}-", dir=tmp_root)
        try:
            port1 = free_port()
            proc, client, m1, p1 = launch_browser(mode, prof, port1)
            cold_m.append(m1)
            cold_p.append(p1)
            quit_browser(proc, client)

            port2 = free_port()
            proc2, client2, m2, p2 = launch_browser(mode, prof, port2)
            warm_m.append(m2)
            warm_p.append(p2)
            quit_browser(proc2, client2)
        finally:
            shutil.rmtree(prof, ignore_errors=True)
    return {
        "cold_marionette_ms": cold_m,
        "cold_first_page_ms": cold_p,
        "warm_marionette_ms": warm_m,
        "warm_first_page_ms": warm_p,
    }

def run_live_suite(mode, tmp_root):
    results = {}
    for label, url in LIVE_SITES:
        results[label] = {
            "cold": [], "warm": [], "back": [], "forward": [],
        }
    for r in range(RUNS):
        prof = tempfile.mkdtemp(prefix=f"{mode}-live-{r}-", dir=tmp_root)
        port = free_port()
        proc, client = None, None
        try:
            proc, client, _, _ = launch_browser(mode, prof, port)
            for label, url in LIVE_SITES:
                try:
                    cold = navigate_timed(client, url)
                    # Navigate away then revisit to measure warm cache load
                    client.cmd("WebDriver:Navigate", {"url": "about:blank"})
                    warm = navigate_timed(client, url)
                    # Back / Forward BFCache check
                    t0 = time.monotonic()
                    client.cmd("WebDriver:Back", {})
                    back_ms = (time.monotonic() - t0) * 1000.0
                    t1 = time.monotonic()
                    client.cmd("WebDriver:Forward", {})
                    fwd_ms = (time.monotonic() - t1) * 1000.0
                    results[label]["cold"].append(cold)
                    results[label]["warm"].append(warm)
                    results[label]["back"].append(back_ms)
                    results[label]["forward"].append(fwd_ms)
                except Exception as e:
                    print(f"[{mode} run {r} {label}] WARN: {e}", file=sys.stderr)
        finally:
            if proc is not None and client is not None:
                quit_browser(proc, client)
            elif proc is not None:
                kill_tree(proc)
            shutil.rmtree(prof, ignore_errors=True)
    return results

def run_local_suite(mode, tmp_root, local_url):
    cold_list, warm_list, tab8_list, mem_list = [], [], [], []
    for r in range(RUNS):
        prof = tempfile.mkdtemp(prefix=f"{mode}-local-{r}-", dir=tmp_root)
        port = free_port()
        proc, client = None, None
        try:
            proc, client, _, _ = launch_browser(mode, prof, port)
            cold = navigate_timed(client, local_url)
            client.cmd("WebDriver:Navigate", {"url": "about:blank"})
            warm = navigate_timed(client, local_url)

            # Open 7 more tabs (total 8 tabs) loading local_url
            t0 = time.monotonic()
            handles = []
            for i in range(7):
                nw = client.cmd("WebDriver:NewWindow", {"type": "tab"})
                h = nw["value"]["handle"] if "value" in nw else nw["handle"]
                handles.append(h)
                client.cmd("WebDriver:SwitchToWindow", {"handle": h})
                client.cmd("WebDriver:Navigate", {"url": local_url})
            tab8_ms = (time.monotonic() - t0) * 1000.0
            # Brief settle for renderer memory measurement
            time.sleep(0.5)
            mem = measure_tree_mem_mib(proc.pid)

            cold_list.append(cold)
            warm_list.append(warm)
            tab8_list.append(tab8_ms)
            mem_list.append(mem)
        finally:
            if proc is not None and client is not None:
                quit_browser(proc, client)
            elif proc is not None:
                kill_tree(proc)
            shutil.rmtree(prof, ignore_errors=True)
    return {
        "cold": cold_list,
        "warm": warm_list,
        "tabs8_ms": tab8_list,
        "mem": mem_list,
    }

def main():
    assets = build_local_assets()
    total_asset_kb = sum(len(d) for _, d in assets.values()) / 1024.0
    srv, srv_port = start_local_server(assets)
    local_url = f"http://127.0.0.1:{srv_port}/index.html"
    tmp_root = tempfile.mkdtemp(prefix="fb-real-bench-")
    try:
        data = {"meta": {
            "runs": RUNS,
            "stock_bin": STOCK_BIN,
            "fb_bin": FB_BIN,
            "local_total_kb": round(total_asset_kb, 1),
            "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "kernel": os.uname().release,
        }}
        for mode in ("stock", "fireblood"):
            print(f"=== Benchmarking {mode} (startup) ===", file=sys.stderr, flush=True)
            s = run_startup_suite(mode, tmp_root)
            print(f"=== Benchmarking {mode} (local multi-asset {total_asset_kb:.1f} KiB) ===", file=sys.stderr, flush=True)
            loc = run_local_suite(mode, tmp_root, local_url)
            print(f"=== Benchmarking {mode} (live websites) ===", file=sys.stderr, flush=True)
            live = run_live_suite(mode, tmp_root)
            data[mode] = {"startup": s, "local": loc, "live": live}

        # Render Markdown report
        lines = []
        lines.append("# Real Browser Startup & Page Load Benchmark")
        lines.append("")
        lines.append(f"- **Date (UTC):** {data['meta']['timestamp_utc']}")
        lines.append(f"- **Kernel:** `{data['meta']['kernel']}`")
        lines.append(f"- **Runs per metric:** {RUNS} (reported as `median (min–max)` ms)")
        lines.append(f"- **Stock baseline:** `{STOCK_BIN}` (`--no-remote --profile <tmp> --headless --marionette`, no `LD_PRELOAD`, no `fireblood-user.js`, no `fireblood-d`)")
        lines.append(f"- **Fireblood 0.1.9:** `{FB_BIN} launch --profile <tmp> --no-import -- --no-remote --headless --marionette` (full stack: `libbloodalloc.so` + `fireblood-user.js` + `fireblood-d`)")
        lines.append(f"- **Safety:** Isolated temp profiles only; `~/.fireblood/default` and live browser PIDs never touched.")
        lines.append("")

        lines.append("## A. Browser Startup Time (ms)")
        lines.append("")
        lines.append("| Metric | Stock Gecko (ms) | Fireblood 0.1.9 (ms) | Delta |")
        lines.append("| --- | ---: | ---: | ---: |")
        for key, label in [
            ("cold_marionette_ms", "Cold-profile -> Marionette ready"),
            ("cold_first_page_ms", "Cold-profile -> First `about:blank` ready"),
            ("warm_marionette_ms", "Warm-profile -> Marionette ready"),
            ("warm_first_page_ms", "Warm-profile -> First `about:blank` ready"),
        ]:
            s_st = stats(data["stock"]["startup"][key])
            f_st = stats(data["fireblood"]["startup"][key])
            pct = (f_st["med"] - s_st["med"]) / s_st["med"] * 100.0 if s_st["med"] else 0.0
            lines.append(f"| {label} | {fmt_stat(s_st)} | {fmt_stat(f_st)} | {pct:+.1f}% |")
        lines.append("")

        lines.append(f"## B. Local Multi-Asset Workload (Zero Network Jitter, {total_asset_kb:.1f} KiB total)")
        lines.append("")
        lines.append("| Metric | Stock Gecko | Fireblood 0.1.9 | Delta |")
        lines.append("| --- | ---: | ---: | ---: |")
        for phase, label in [("cold", "Cold load"), ("warm", "Warm reload")]:
            for field, flabel in [
                ("wall_ms", f"{label} wall (ms)"),
                ("ttfb", f"{label} TTFB (ms)"),
                ("dii", f"{label} domInteractive (ms)"),
                ("dcl", f"{label} DCL (ms)"),
                ("load", f"{label} loadEventEnd (ms)"),
            ]:
                s_st = stats([x[field] for x in data["stock"]["local"][phase]])
                f_st = stats([x[field] for x in data["fireblood"]["local"][phase]])
                pct = (f_st["med"] - s_st["med"]) / s_st["med"] * 100.0 if s_st["med"] else 0.0
                lines.append(f"| {flabel} | {fmt_stat(s_st)} | {fmt_stat(f_st)} | {pct:+.1f}% |")
        s_t8 = stats(data["stock"]["local"]["tabs8_ms"])
        f_t8 = stats(data["fireblood"]["local"]["tabs8_ms"])
        pct_t8 = (f_t8["med"] - s_t8["med"]) / s_t8["med"] * 100.0 if s_t8["med"] else 0.0
        lines.append(f"| 7 extra tabs open + load (total 8 tabs, ms) | {fmt_stat(s_t8)} | {fmt_stat(f_t8)} | {pct_t8:+.1f}% |")
        for mkey, mlabel in [("pss_mib", "8-tab tree PSS (MiB)"), ("rss_mib", "8-tab tree RSS (MiB)"), ("procs", "8-tab tree procs")]:
            s_m = stats([x[mkey] for x in data["stock"]["local"]["mem"]])
            f_m = stats([x[mkey] for x in data["fireblood"]["local"]["mem"]])
            pct_m = (f_m["med"] - s_m["med"]) / s_m["med"] * 100.0 if s_m["med"] else 0.0
            lines.append(f"| {mlabel} | {fmt_stat(s_m)} | {fmt_stat(f_m)} | {pct_m:+.1f}% |")
        lines.append("")

        lines.append("## C. Live Website Load Times (ms)")
        lines.append("")
        lines.append("| Site | Metric | Stock Gecko (ms) | Fireblood 0.1.9 (ms) | Delta |")
        lines.append("| --- | --- | ---: | ---: | ---: |")
        for label, _url in LIVE_SITES:
            for field, flabel in [
                ("cold_wall", "Cold wall"),
                ("cold_dcl", "Cold DCL"),
                ("cold_load", "Cold loadEventEnd"),
                ("warm_wall", "Warm revisit wall"),
                ("warm_load", "Warm loadEventEnd"),
                ("back", "Back (BFCache)"),
                ("forward", "Forward (BFCache)"),
            ]:
                if field == "cold_wall":
                    sv = [x["wall_ms"] for x in data["stock"]["live"][label]["cold"]]
                    fv = [x["wall_ms"] for x in data["fireblood"]["live"][label]["cold"]]
                elif field == "cold_dcl":
                    sv = [x["dcl"] for x in data["stock"]["live"][label]["cold"]]
                    fv = [x["dcl"] for x in data["fireblood"]["live"][label]["cold"]]
                elif field == "cold_load":
                    sv = [x["load"] for x in data["stock"]["live"][label]["cold"]]
                    fv = [x["load"] for x in data["fireblood"]["live"][label]["cold"]]
                elif field == "warm_wall":
                    sv = [x["wall_ms"] for x in data["stock"]["live"][label]["warm"]]
                    fv = [x["wall_ms"] for x in data["fireblood"]["live"][label]["warm"]]
                elif field == "warm_load":
                    sv = [x["load"] for x in data["stock"]["live"][label]["warm"]]
                    fv = [x["load"] for x in data["fireblood"]["live"][label]["warm"]]
                else:
                    sv = data["stock"]["live"][label][field]
                    fv = data["fireblood"]["live"][label][field]
                if not sv or not fv:
                    lines.append(f"| `{label}` | {flabel} | n/a | n/a | n/a |")
                    continue
                s_st = stats(sv)
                f_st = stats(fv)
                pct = (f_st["med"] - s_st["med"]) / s_st["med"] * 100.0 if s_st["med"] else 0.0
                lines.append(f"| `{label}` | {flabel} | {fmt_stat(s_st)} | {fmt_stat(f_st)} | {pct:+.1f}% |")
        lines.append("")

        lines.append("## Raw JSON")
        lines.append("")
        lines.append("```json")
        lines.append(json.dumps(data, indent=2))
        lines.append("```")
        lines.append("")

        os.makedirs(os.path.dirname(OUT_MD), exist_ok=True)
        with open(OUT_MD, "w", encoding="utf-8") as f:
            f.write("\n".join(lines))
        print(f"Wrote report to {OUT_MD}", file=sys.stderr)
    finally:
        srv.shutdown()
        shutil.rmtree(tmp_root, ignore_errors=True)

if __name__ == "__main__":
    main()
PYEOF
