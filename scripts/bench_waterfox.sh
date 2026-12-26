#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIB="${LIB:-$ROOT/target/libbloodalloc.so}"
DAEMON="${DAEMON:-$ROOT/target/fireblood-d}"
WATERFOX="${WATERFOX:-/run/current-system/sw/bin/waterfox}"
HEADLESS="${HEADLESS:-1}"
RESULTS_DIR="$ROOT/results"
SKIP_WATERFOX=0
WATERFOX_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --skip-waterfox) SKIP_WATERFOX=1 ;;
    --waterfox-only) WATERFOX_ONLY=1 ;;
    *)
      echo "usage: $0 [--skip-waterfox|--waterfox-only]" >&2
      exit 2
      ;;
  esac
done

mkdir -p "$RESULTS_DIR"

# Record pre-existing Waterfox PIDs so we never touch them.
LIVE_WF_PIDS="$(pgrep -x waterfox 2>/dev/null || true)"
if [[ -n "$LIVE_WF_PIDS" ]]; then
  echo "Note: live Waterfox PID(s) detected and strictly untouched: $(echo "$LIVE_WF_PIDS" | tr '\n' ' ')"
fi

read_tree_json() {
  local root_pid="$1"
  python3 - "$root_pid" <<'PY'
import json, os, sys

root = int(sys.argv[1])
children = {}
comms = {}

for entry in os.listdir("/proc"):
    if not entry.isdigit():
        continue
    pid = int(entry)
    try:
        with open(f"/proc/{pid}/stat", "r") as f:
            raw = f.read()
        l = raw.find("(")
        r = raw.rfind(")")
        if l < 0 or r < 0:
            continue
        comm = raw[l+1:r]
        rest = raw[r+2:].split()
        ppid = int(rest[1])
        comms[pid] = comm
        children.setdefault(ppid, []).append(pid)
    except OSError:
        continue

tree = []
stack = [root]
seen = set()
while stack:
    p = stack.pop()
    if p in seen:
        continue
    seen.add(p)
    if p in comms:
        tree.append(p)
    for c in children.get(p, []):
        stack.append(c)

tot = {"pss_kib": 0, "rss_kib": 0, "anon_kib": 0, "swappss_kib": 0}
procs = []
for p in sorted(tree):
    vals = {"Pss": 0, "Rss": 0, "Anonymous": 0, "SwapPss": 0}
    try:
        with open(f"/proc/{p}/smaps_rollup", "r") as f:
            for line in f:
                for k in vals:
                    if line.startswith(k + ":"):
                        vals[k] = int(line.split()[1])
    except OSError:
        continue
    tot["pss_kib"] += vals["Pss"]
    tot["rss_kib"] += vals["Rss"]
    tot["anon_kib"] += vals["Anonymous"]
    tot["swappss_kib"] += vals["SwapPss"]
    procs.append({"pid": p, "comm": comms.get(p, "?"), **vals})

print(json.dumps({
    "root_pid": root,
    "proc_count": len(procs),
    "pss_mib": round(tot["pss_kib"] / 1024.0, 2),
    "rss_mib": round(tot["rss_kib"] / 1024.0, 2),
    "anon_mib": round(tot["anon_kib"] / 1024.0, 2),
    "swappss_mib": round(tot["swappss_kib"] / 1024.0, 2),
    "procs": procs,
}))
PY
}

kill_tree() {
  local root_pid="$1"
  [[ -z "$root_pid" ]] && return 0
  python3 - "$root_pid" <<'PY'
import os, signal, sys

root = int(sys.argv[1])
children = {}
for entry in os.listdir("/proc"):
    if not entry.isdigit():
        continue
    pid = int(entry)
    try:
        with open(f"/proc/{pid}/stat", "r") as f:
            raw = f.read()
        r = raw.rfind(")")
        if r < 0:
            continue
        ppid = int(raw[r+2:].split()[1])
        children.setdefault(ppid, []).append(pid)
    except OSError:
        continue

order = []
stack = [root]
seen = set()
while stack:
    p = stack.pop()
    if p in seen:
        continue
    seen.add(p)
    order.append(p)
    for c in children.get(p, []):
        stack.append(c)

for sig in (signal.SIGTERM, signal.SIGKILL):
    for p in reversed(order):
        try:
            os.kill(p, sig)
        except OSError:
            pass
    if sig == signal.SIGTERM:
        import time
        time.sleep(0.8)
PY
}

start_server() {
  local port_file="$1"
  python3 - "$port_file" <<'PY' &
import http.server, socketserver, sys

port_file = sys.argv[1]

def make_page(idx):
    # Tabs 5..9 release allocations and close at T+50s for deterministic settle comparison.
    close_js = ""
    if idx >= 5:
        close_js = """
setTimeout(() => {
  window.__chunks = null;
  const host = document.getElementById('dom');
  if (host) host.innerHTML = '';
  const c = document.getElementById('cv');
  if (c) { c.width = 1; c.height = 1; }
  try { window.close(); } catch (e) {}
  document.body.innerText = 'closed-' + """ + str(idx) + """;
}, 50000);
"""
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Fireblood Tab {idx}</title></head>
<body>
<h1>Tab {idx}</h1>
<canvas id="cv" width="512" height="512"></canvas>
<div id="dom"></div>
<script>
window.__chunks = [];
for (let i = 0; i < 16; i++) {{
  const buf = new Uint8Array(1024 * 1024);
  for (let off = 0; off < buf.length; off += 4096) {{
    buf[off] = (i + off + {idx}) & 0xFF;
  }}
  window.__chunks.push(buf);
}}
const host = document.getElementById('dom');
const frag = document.createDocumentFragment();
for (let i = 0; i < 1500; i++) {{
  const d = document.createElement('div');
  d.textContent = 'tab-{idx}-node-' + i + '-' + ('x'.repeat(24));
  frag.appendChild(d);
}}
host.appendChild(frag);
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
for (let y = 0; y < 512; y += 8) {{
  ctx.fillStyle = `rgb(${{(y + {idx} * 23) % 255}}, ${{(y * 2) % 255}}, 120)`;
  ctx.fillRect(0, y, 512, 8);
}}
{close_js}
</script>
</body></html>
""".encode("utf-8")

PAGES = {f"/tab/{i}.html": make_page(i) for i in range(10)}

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = PAGES.get(self.path)
        if body is None:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, fmt, *args):
        return

with socketserver.TCPServer(("127.0.0.1", 0), Handler) as srv:
    port = srv.server_address[1]
    with open(port_file, "w") as f:
        f.write(str(port))
    srv.serve_forever()
PY
  SERVER_PID=$!
}

run_waterfox_case() {
  local name="$1"
  local use_preload="$2"
  local use_daemon="$3"
  local port="$4"

  local tmp_profile
  tmp_profile="$(mktemp -d -t fireblood-wf-${name}-XXXXXX)"
  cat > "$tmp_profile/user.js" <<'EOF'
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("browser.sessionstore.enabled", false);
user_pref("dom.allow_scripts_to_close_windows", true);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("toolkit.telemetry.enabled", false);
user_pref("app.update.enabled", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
user_pref("browser.tabs.unloadOnLowMemory", false);
user_pref("fission.autostart", true);
EOF

  local urls=()
  for i in $(seq 0 9); do
    urls+=("http://127.0.0.1:${port}/tab/${i}.html")
  done

  local wf_args=("--no-remote" "--profile" "$tmp_profile")
  if [[ "$HEADLESS" == "1" ]]; then
    wf_args+=("--headless")
  fi
  wf_args+=("${urls[@]}")

  echo "==> Waterfox run [$name] (preload=$use_preload daemon=$use_daemon headless=$HEADLESS)"
  local wf_pid=""
  local daemon_pid=""
  cleanup_case() {
    if [[ -n "$daemon_pid" ]]; then
      kill "$daemon_pid" 2>/dev/null || true
      wait "$daemon_pid" 2>/dev/null || true
    fi
    if [[ -n "$wf_pid" ]]; then
      kill_tree "$wf_pid"
      wait "$wf_pid" 2>/dev/null || true
    fi
    rm -rf "$tmp_profile"
  }
  trap cleanup_case RETURN

  if [[ "$use_preload" == "1" ]]; then
    LD_PRELOAD="$LIB" FIREBLOOD_DIRTY_BUDGET_KB=256 "$WATERFOX" "${wf_args[@]}" >"$RESULTS_DIR/wf_${name}.log" 2>&1 &
  else
    "$WATERFOX" "${wf_args[@]}" >"$RESULTS_DIR/wf_${name}.log" 2>&1 &
  fi
  wf_pid=$!

  if [[ "$use_daemon" == "1" && -x "$DAEMON" ]]; then
    sleep 3
    "$DAEMON" run --root-pid "$wf_pid" --interval 2 --idle-secs 8 --purge-arenas --madvise-cold >"$RESULTS_DIR/wf_${name}_daemon.log" 2>&1 &
    daemon_pid=$!
  fi

  sleep 15
  local s15
  s15="$(read_tree_json "$wf_pid")"
  echo "  T+15s: $(echo "$s15" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(f"procs={d[\"proc_count\"]} PSS={d[\"pss_mib\"]}MiB RSS={d[\"rss_mib\"]}MiB Anon={d[\"anon_mib\"]}MiB Swap={d[\"swappss_mib\"]}MiB")')"

  sleep 30
  local s45
  s45="$(read_tree_json "$wf_pid")"
  echo "  T+45s: $(echo "$s45" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(f"procs={d[\"proc_count\"]} PSS={d[\"pss_mib\"]}MiB RSS={d[\"rss_mib\"]}MiB Anon={d[\"anon_mib\"]}MiB Swap={d[\"swappss_mib\"]}MiB")')"

  sleep 20
  local s65
  s65="$(read_tree_json "$wf_pid")"
  echo "  T+65s: $(echo "$s65" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(f"procs={d[\"proc_count\"]} PSS={d[\"pss_mib\"]}MiB RSS={d[\"rss_mib\"]}MiB Anon={d[\"anon_mib\"]}MiB Swap={d[\"swappss_mib\"]}MiB")')"

  python3 - "$name" "$s15" "$s45" "$s65" >"$RESULTS_DIR/wf_${name}.json" <<'PY'
import json, sys
print(json.dumps({
    "mode": sys.argv[1],
    "t15": json.loads(sys.argv[2]),
    "t45": json.loads(sys.argv[3]),
    "t65": json.loads(sys.argv[4]),
}, indent=2))
PY
  cleanup_case
  trap - RETURN
}

run_python_multiproc_bench() {
  echo "==> Multi-process Python workload comparison (4 workers x 64 MiB)"
  python3 - "$LIB" "$DAEMON" "$RESULTS_DIR/python_bench.json" <<'PY'
import json, os, signal, subprocess, sys, tempfile, time

lib_path, daemon_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]

worker_code = r"""
import gc, os, signal, sys, time
flag = sys.argv[1]
# 32 MiB bytearrays + ~32 MiB small dict/list objects to hit both small and large paths.
big = [bytearray(1024 * 1024) for _ in range(32)]
for i, b in enumerate(big):
    b[0] = i & 0xFF
    b[4096] = 1
small = [bytearray(1024) for _ in range(16384)]
for i, s in enumerate(small):
    s[0] = i & 0xFF
open(flag, "w").write("loaded\n")
time.sleep(2.0)
# Release half + all small churn to create arena fragmentation.
del small
del big[16:]
gc.collect()
open(flag, "w").write("freed\n")
time.sleep(3.5)
"""

def sample_tree(root_pid):
    children = {}
    for e in os.listdir("/proc"):
        if not e.isdigit():
            continue
        p = int(e)
        try:
            raw = open(f"/proc/{p}/stat").read()
            r = raw.rfind(")")
            ppid = int(raw[r+2:].split()[1])
            children.setdefault(ppid, []).append(p)
        except OSError:
            continue
    seen, stack = set(), [root_pid]
    while stack:
        x = stack.pop()
        if x in seen:
            continue
        seen.add(x)
        stack.extend(children.get(x, []))
    tot = {"Pss": 0, "Rss": 0, "Anonymous": 0, "SwapPss": 0}
    for p in seen:
        try:
            for line in open(f"/proc/{p}/smaps_rollup"):
                for k in tot:
                    if line.startswith(k + ":"):
                        tot[k] += int(line.split()[1])
        except OSError:
            continue
    return {k.lower() + "_mib": round(v / 1024.0, 2) for k, v in tot.items()}

def run_mode(name, preload, run_daemon):
    with tempfile.TemporaryDirectory(prefix=f"fb-py-{name}-") as td:
        flags = [os.path.join(td, f"w{i}.flag") for i in range(4)]
        env = os.environ.copy()
        if preload:
            env["LD_PRELOAD"] = lib_path
            env["FIREBLOOD_DIRTY_BUDGET_KB"] = "256"
        else:
            env.pop("LD_PRELOAD", None)
        procs = [subprocess.Popen([sys.executable, "-c", worker_code, f], env=env) for f in flags]
        try:
            # Wait until all 4 report loaded
            for _ in range(100):
                if all(os.path.exists(f) and open(f).read().strip() == "loaded" for f in flags):
                    break
                time.sleep(0.05)
            time.sleep(0.2)
            loaded = {"pss_mib": 0, "rss_mib": 0, "anonymous_mib": 0, "swappss_mib": 0}
            for p in procs:
                s = sample_tree(p.pid)
                for k in loaded:
                    loaded[k] = round(loaded[k] + s[k], 2)
            for _ in range(120):
                if all(os.path.exists(f) and open(f).read().strip() == "freed" for f in flags):
                    break
                time.sleep(0.05)
            time.sleep(0.2)
            if run_daemon and os.path.exists(daemon_path):
                for p in procs:
                    subprocess.run(
                        [daemon_path, "--once", "--root-pid", str(p.pid), "--match", "python", "--purge-arenas", "--madvise-cold"],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False
                    )
                time.sleep(0.3)
            after = {"pss_mib": 0, "rss_mib": 0, "anonymous_mib": 0, "swappss_mib": 0}
            for p in procs:
                s = sample_tree(p.pid)
                for k in after:
                    after[k] = round(after[k] + s[k], 2)
            return {"mode": name, "loaded": loaded, "after_free": after}
        finally:
            for p in procs:
                p.terminate()
            for p in procs:
                try:
                    p.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    p.kill()

modes = [("stock_glibc", False, False)]
if os.path.exists(lib_path):
    modes.append(("libbloodalloc", True, False))
    if os.path.exists(daemon_path):
        modes.append(("libbloodalloc_daemon", True, True))

results = [run_mode(n, pl, dm) for n, pl, dm in modes]
with open(out_path, "w") as f:
    json.dump(results, f, indent=2)
for r in results:
    print(f"  {r['mode']:22s} loaded PSS={r['loaded']['pss_mib']:6.2f} MiB RSS={r['loaded']['rss_mib']:6.2f} MiB | after PSS={r['after_free']['pss_mib']:6.2f} MiB RSS={r['after_free']['rss_mib']:6.2f} MiB")
PY
}

if [[ "$WATERFOX_ONLY" != "1" ]]; then
  run_python_multiproc_bench
fi

if [[ "$SKIP_WATERFOX" != "1" ]]; then
  if [[ ! -x "$WATERFOX" ]]; then
    echo "error: Waterfox not found at $WATERFOX" >&2
    exit 1
  fi
  PORT_FILE="$(mktemp -t fireblood-port-XXXXXX)"
  SERVER_PID=""
  trap 'if [[ -n "$SERVER_PID" ]]; then kill "$SERVER_PID" 2>/dev/null || true; wait "$SERVER_PID" 2>/dev/null || true; fi; rm -f "$PORT_FILE"' EXIT
  start_server "$PORT_FILE"
  for _ in $(seq 1 50); do
    if [[ -s "$PORT_FILE" ]]; then break; fi
    sleep 0.1
  done
  PORT="$(cat "$PORT_FILE")"
  if [[ -z "$PORT" ]]; then
    echo "error: failed to start local benchmark HTTP server" >&2
    exit 1
  fi
  echo "Local deterministic 10-tab server listening on http://127.0.0.1:$PORT"

  run_waterfox_case "stock" 0 0 "$PORT"
  if [[ -f "$LIB" ]]; then
    run_waterfox_case "preload" 1 0 "$PORT"
    if [[ -x "$DAEMON" ]]; then
      run_waterfox_case "preload_daemon" 1 1 "$PORT"
    fi
  fi

  kill "$SERVER_PID" 2>/dev/null || true
  wait "$SERVER_PID" 2>/dev/null || true
  trap - EXIT
  rm -f "$PORT_FILE"
fi

# Emit consolidated summary Markdown + JSON
python3 - "$RESULTS_DIR" <<'PY'
import json, os, sys
res_dir = sys.argv[1]
lines = ["# Fireblood Benchmark Summary", ""]
py_path = os.path.join(res_dir, "python_bench.json")
if os.path.exists(py_path):
    lines.append("## Multi-Process Python (4 workers x 32 MiB large + 16 MiB small)")
    lines.append("")
    lines.append("| Mode | Loaded PSS (MiB) | Loaded RSS (MiB) | After-Free PSS (MiB) | After-Free RSS (MiB) |")
    lines.append("| --- | ---: | ---: | ---: | ---: |")
    for r in json.load(open(py_path)):
        lines.append(f"| {r['mode']} | {r['loaded']['pss_mib']:.2f} | {r['loaded']['rss_mib']:.2f} | {r['after_free']['pss_mib']:.2f} | {r['after_free']['rss_mib']:.2f} |")
    lines.append("")

wf_files = [f for f in ("wf_stock.json", "wf_preload.json", "wf_preload_daemon.json") if os.path.exists(os.path.join(res_dir, f))]
if wf_files:
    lines.append("## Isolated Waterfox (10 deterministic tabs; tabs 5..9 close at T+50s)")
    lines.append("")
    lines.append("| Mode | T+15s PSS/RSS (MiB) | T+45s PSS/RSS (MiB) | T+65s PSS/RSS (MiB) | T+65s Procs |")
    lines.append("| --- | ---: | ---: | ---: | ---: |")
    for wf in wf_files:
        d = json.load(open(os.path.join(res_dir, wf)))
        lines.append(
            f"| {d['mode']} | {d['t15']['pss_mib']:.2f} / {d['t15']['rss_mib']:.2f} "
            f"| {d['t45']['pss_mib']:.2f} / {d['t45']['rss_mib']:.2f} "
            f"| {d['t65']['pss_mib']:.2f} / {d['t65']['rss_mib']:.2f} "
            f"| {d['t65']['proc_count']} |"
        )
    lines.append("")

out = "\n".join(lines)
open(os.path.join(res_dir, "bench_summary.md"), "w").write(out)
print(out)
PY
