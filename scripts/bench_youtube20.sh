#!/usr/bin/env bash
set -euo pipefail

# Fireblood Ultimate Benchmark: 20 muted real YouTube tabs in an isolated
# unmodified Waterfox GUI window targeting < 1024 MiB total PSS.
#
# Safety guarantees:
# - Always creates a fresh mktemp profile per config (--no-remote --profile).
# - NEVER touches ~/.waterfox or any pre-existing Waterfox process.
# - Kills only the descendant tree rooted at its own launched $WF_PID.

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"

WATERFOX_BIN="${WATERFOX_BIN:-$(command -v waterfox || echo /run/current-system/sw/bin/waterfox)}"
ALLOC_SO="${ALLOC_SO:-$REPO_ROOT/target/libbloodalloc.so}"
DAEMON_BIN="${DAEMON_BIN:-$REPO_ROOT/target/fireblood-d}"
PROFILE_USER_JS="${PROFILE_USER_JS:-$REPO_ROOT/profiles/fireblood-user.js}"
CHROME_DIR="${CHROME_DIR:-$REPO_ROOT/profiles/chrome}"

CONFIGS="stock,preload,fireblood"
SAMPLE_TIMES="20,45,75"
TARGET_MB=500
GRACE_SECS=15
BUSY_TICKS=0
COOLDOWN_SECS=6
ARM_WAIT_SECS=2
MOZ_DIRTY_MODIFIER="${FIREBLOOD_MOZ_DIRTY_MODIFIER:--6}"
PRELOAD_MOZ_DIRTY_MODIFIER="${PRELOAD_MOZ_DIRTY_MODIFIER:-$MOZ_DIRTY_MODIFIER}"
SIGUSR2_ADVISE="${FIREBLOOD_SIGUSR2_ADVISE:-smart-pageout}"
HEADLESS=0
WATCH_MODE=0
ONE_TAB=0
TAB_COUNT=20
NO_THEME=0
CHECK_URLS=0
DRY_RUN=0
OUT_DIR=""

usage() {
    cat <<'EOF'
Usage: scripts/bench_youtube20.sh [options]

Options:
  --configs LIST        Comma-separated subset of: stock,preload,fireblood (default: all three)
  --sample-times LIST   Comma-separated seconds after launch (default: 20,45,75)
  --target-mb N         fireblood-d closed-loop PSS target in MiB (default: 500)
  --grace-secs N        fireblood-d boot grace period in seconds (default: 15)
  --busy-ticks N        fireblood-d optional busy-tick cap (default: 0 = disabled)
  --cooldown-secs N     fireblood-d per-PID cooldown in seconds (default: 6)
  --arm-wait-secs N     fireblood-d soft-dirty arm->reap wait in seconds (default: 2)
  --tabs N              Number of YouTube tabs to open (1..20, default: 20)
  --watch               Use youtube.com/watch?v= URLs instead of local YT.Player host
  --one-tab             Launch only the first video (alias for --tabs 1)
  --no-theme            Skip copying profiles/chrome/* into fireblood profile
  --headless            Pass --headless to Waterfox (default: real GUI window)
  --check-urls          Verify all selected YouTube URLs return HTTP 200 and allow embedding
  --out DIR             Output directory for logs and summary JSON
  --dry-run             Print plan and resolved paths without launching Waterfox
  -h, --help            Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --configs) CONFIGS="$2"; shift 2 ;;
        --sample-times) SAMPLE_TIMES="$2"; shift 2 ;;
        --target-mb) TARGET_MB="$2"; shift 2 ;;
        --grace-secs) GRACE_SECS="$2"; shift 2 ;;
        --busy-ticks) BUSY_TICKS="$2"; shift 2 ;;
        --cooldown-secs) COOLDOWN_SECS="$2"; shift 2 ;;
        --arm-wait-secs) ARM_WAIT_SECS="$2"; shift 2 ;;
        --tabs) TAB_COUNT="$2"; shift 2 ;;
        --watch) WATCH_MODE=1; shift ;;
        --one-tab) ONE_TAB=1; TAB_COUNT=1; shift ;;
        --no-theme) NO_THEME=1; shift ;;
        --headless) HEADLESS=1; shift ;;
        --check-urls) CHECK_URLS=1; shift ;;
        --out) OUT_DIR="$2"; shift 2 ;;
        --dry-run) DRY_RUN=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "error: unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
done

if [[ ! "$TAB_COUNT" =~ ^[0-9]+$ ]] || (( TAB_COUNT < 1 || TAB_COUNT > 20 )); then
    echo "error: --tabs must be an integer in 1..20 (got '$TAB_COUNT')" >&2
    exit 2
fi

# 20 distinct real public YouTube video IDs (verified HTTP 200 + embeddable).
YOUTUBE_IDS=(
    "aqz-KE-bpKQ"  # Big Buck Bunny 60fps 4K (Blender)
    "eRsGyueVLvQ"  # Sintel (Blender)
    "R6MlUcmOul8"  # Tears of Steel (Blender)
    "Y-rmzh0PI3c"  # Cosmos Laundromat (Blender)
    "WhWc3b3KhnY"  # Spring (Blender)
    "UXqq0ZvbOnk"  # CHARGE (Blender)
    "YE7VzlLtp-4"  # Big Buck Bunny Original (Blender)
    "TLkA0RELQ1g"  # Elephants Dream (Blender)
    "_cMxraX_5RE"  # Sprite Fright (Blender)
    "SkVqJ1SGeL0"  # Caminandes 3: Llamigos (Blender)
    "mN0zPOpADL4"  # Agent 327 (Blender)
    "LXb3EKWsInQ"  # Costa Rica in 4K 60fps HDR
    "aircAruvnKk"  # 3Blue1Brown: Neural Networks
    "spUNpyF58BY"  # 3Blue1Brown: Fourier Transform
    "HEfHFsfGXjs"  # 3Blue1Brown: Colliding Blocks
    "fNk_zzaMoSs"  # 3Blue1Brown: Vectors
    "WUvTyaaNkzM"  # 3Blue1Brown: Essence of Calculus
    "PFDu9oVAE-g"  # 3Blue1Brown: Eigenvectors
    "M7lc1UVf-VE"  # YouTube Developers Live
    "jNQXAC9IVRw"  # Me at the zoo
)

YOUTUBE_URLS=()
for vid in "${YOUTUBE_IDS[@]}"; do
    if (( ${#YOUTUBE_URLS[@]} >= TAB_COUNT )); then
        break
    fi
    if [[ "$WATCH_MODE" -eq 1 ]]; then
        YOUTUBE_URLS+=("https://www.youtube.com/watch?v=${vid}")
    else
        YOUTUBE_URLS+=("https://www.youtube.com/embed/${vid}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${vid}&rel=0")
    fi
done

if [[ -z "$OUT_DIR" ]]; then
    OUT_DIR="$REPO_ROOT/results/youtube20-$(date +%Y%m%d-%H%M%S)"
fi

IFS=',' read -r -a CFG_LIST <<< "$CONFIGS"
IFS=',' read -r -a SAMPLE_LIST <<< "$SAMPLE_TIMES"
LAST_SAMPLE_S="${SAMPLE_LIST[$(( ${#SAMPLE_LIST[@]} - 1 ))]}"

# Validate config names and monotonic positive sample times.
for cfg in "${CFG_LIST[@]}"; do
    case "$cfg" in
        stock|preload|fireblood) ;;
        *) echo "error: invalid config '$cfg' (expected stock, preload, or fireblood)" >&2; exit 2 ;;
    esac
done

prev_t=0
for t in "${SAMPLE_LIST[@]}"; do
    if [[ ! "$t" =~ ^[0-9]+$ ]] || (( t <= prev_t )); then
        echo "error: --sample-times must be strictly increasing positive integers (got '$SAMPLE_TIMES')" >&2
        exit 2
    fi
    prev_t="$t"
done

check_urls() {
    python3 - "$WATCH_MODE" "$ONE_TAB" "${YOUTUBE_IDS[@]}" <<'PY'
import json, sys, urllib.request
watch_mode = sys.argv[1] == "1"
one_tab = sys.argv[2] == "1"
ids = sys.argv[3:4] if one_tab else sys.argv[3:]
bad = 0
for vid in ids:
    watch_url = f"https://www.youtube.com/watch?v={vid}"
    oembed = f"https://www.youtube.com/oembed?url={watch_url}&format=json"
    try:
        req = urllib.request.Request(oembed, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            if resp.status != 200:
                print(f"FAIL {resp.status} {vid}", file=sys.stderr)
                bad += 1
                continue
            data = json.loads(resp.read().decode())
        if not watch_mode:
            e_url = f"https://www.youtube.com/embed/{vid}?autoplay=1&mute=1&playsinline=1&loop=1&playlist={vid}&rel=0"
            ereq = urllib.request.Request(e_url, headers={
                "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
                "Referer": "https://example.com/",
            })
            with urllib.request.urlopen(ereq, timeout=10) as eresp:
                html = eresp.read().decode("utf-8", "replace")
                if eresp.status != 200 or "UNPLAYABLE" in html or "EMBED_NOT_ALLOWED" in html or "Video unavailable" in html:
                    print(f"FAIL embed blocked {vid}", file=sys.stderr)
                    bad += 1
                    continue
        print(f"OK   {vid} | {data.get('title', '')[:56]}")
    except Exception as exc:
        print(f"FAIL {vid} | {exc}", file=sys.stderr)
        bad += 1
sys.exit(1 if bad else 0)
PY
}

if [[ "$CHECK_URLS" -eq 1 ]]; then
    check_urls
fi

theme_present="no"
if [[ -f "$CHROME_DIR/userChrome.css" && -f "$CHROME_DIR/userContent.css" && -f "$CHROME_DIR/fireblood-logo.svg" ]]; then
    theme_present="yes"
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "DRY RUN: bench_youtube20.sh"
    echo "  waterfox:       $WATERFOX_BIN"
    echo "  alloc_so:       $ALLOC_SO (exists=$([[ -f "$ALLOC_SO" ]] && echo yes || echo no))"
    echo "  daemon:         $DAEMON_BIN (exists=$([[ -x "$DAEMON_BIN" ]] && echo yes || echo no))"
    echo "  user.js:        $PROFILE_USER_JS (exists=$([[ -f "$PROFILE_USER_JS" ]] && echo yes || echo no))"
    echo "  chrome_dir:     $CHROME_DIR (complete=$theme_present, no_theme=$NO_THEME)"
    echo "  configs:        ${CFG_LIST[*]}"
    echo "  samples_s:      ${SAMPLE_LIST[*]}"
    echo "  target_mb:      $TARGET_MB"
    echo "  grace_secs:     $GRACE_SECS"
    echo "  busy_ticks:     $BUSY_TICKS"
    echo "  cooldown_secs:  $COOLDOWN_SECS"
    echo "  arm_wait_secs:  $ARM_WAIT_SECS"
    echo "  preload_mod:    $PRELOAD_MOZ_DIRTY_MODIFIER"
    echo "  fireblood_mod:  $MOZ_DIRTY_MODIFIER"
    echo "  sigusr2_advise: $SIGUSR2_ADVISE"
    echo "  mode:           $([[ "$WATCH_MODE" -eq 1 ]] && echo watch || echo iframe)"
    echo "  headless:       $HEADLESS"
    echo "  urls:           ${#YOUTUBE_URLS[@]}"
    echo "  out_dir:        $OUT_DIR"
    exit 0
fi

if [[ ! -x "$WATERFOX_BIN" ]]; then
    echo "error: waterfox binary not executable: $WATERFOX_BIN" >&2
    exit 1
fi

for cfg in "${CFG_LIST[@]}"; do
    if [[ "$cfg" == "preload" || "$cfg" == "fireblood" ]] && [[ ! -f "$ALLOC_SO" ]]; then
        echo "error: missing libbloodalloc.so at $ALLOC_SO (run scripts/build.sh first)" >&2
        exit 1
    fi
    if [[ "$cfg" == "fireblood" ]] && [[ ! -x "$DAEMON_BIN" ]]; then
        echo "error: missing fireblood-d at $DAEMON_BIN (run scripts/build.sh first)" >&2
        exit 1
    fi
    if [[ "$cfg" == "fireblood" ]] && [[ ! -f "$PROFILE_USER_JS" ]]; then
        echo "error: missing Fireblood profile prefs at $PROFILE_USER_JS" >&2
        exit 1
    fi
done

if [[ "$HEADLESS" -eq 0 && -z "${WAYLAND_DISPLAY:-}" && -z "${DISPLAY:-}" ]]; then
    echo "error: neither WAYLAND_DISPLAY nor DISPLAY is set (pass --headless for non-GUI runs)" >&2
    exit 1
fi

mkdir -p "$OUT_DIR"
SUMMARY_TSV="$OUT_DIR/summary.tsv"
printf "config\tsample_s\tprocs\tpss_mib\trss_mib\tanon_mib\tswap_pss_mib\ttotal_mib\tready_tabs\tplaying_tabs\terror_tabs\tmoz_dirty_modifier\tsigusr2_advise\ttarget_mb\n" > "$SUMMARY_TSV"
REQUEST_LOG="$OUT_DIR/iframe-requests.tsv"
BEACON_LOG="$OUT_DIR/yt-beacons.tsv"
ACTIVE_CFG_FILE="$OUT_DIR/.active-config"
printf "config\ttab\tvid\tepoch_ms\tserve_ms\n" > "$REQUEST_LOG"
printf "config\ttab\tvid\tev\ts\tepoch_ms\n" > "$BEACON_LOG"

python3 - "$OUT_DIR/run-meta.json" \
    "$WATERFOX_BIN" "$ALLOC_SO" "$DAEMON_BIN" "$PROFILE_USER_JS" "$CHROME_DIR" \
    "$CONFIGS" "$SAMPLE_TIMES" "$TARGET_MB" "$GRACE_SECS" "$BUSY_TICKS" "$COOLDOWN_SECS" "$ARM_WAIT_SECS" \
    "$PRELOAD_MOZ_DIRTY_MODIFIER" "$MOZ_DIRTY_MODIFIER" "$SIGUSR2_ADVISE" \
    "$WATCH_MODE" "$ONE_TAB" "$NO_THEME" "$HEADLESS" "${#YOUTUBE_URLS[@]}" <<'PY'
import json, sys, time
(
    out_path, waterfox_bin, alloc_so, daemon_bin, profile_user_js, chrome_dir,
    configs, sample_times, target_mb, grace_secs, busy_ticks, cooldown_secs, arm_wait_secs,
    preload_mod, fireblood_mod, sigusr2_advise,
    watch_mode, one_tab, no_theme, headless, url_count,
) = sys.argv[1:]
meta = {
    "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "waterfox_bin": waterfox_bin,
    "alloc_so": alloc_so,
    "daemon_bin": daemon_bin,
    "profile_user_js": profile_user_js,
    "chrome_dir": chrome_dir,
    "configs": configs.split(","),
    "sample_times_s": [int(x) for x in sample_times.split(",")],
    "target_mb": int(target_mb),
    "grace_secs": int(grace_secs),
    "busy_ticks": int(busy_ticks),
    "cooldown_secs": int(cooldown_secs),
    "arm_wait_secs": int(arm_wait_secs),
    "preload_env": {
        "FIREBLOOD_MOZ_DIRTY_MODIFIER": preload_mod,
    },
    "fireblood_env": {
        "FIREBLOOD_MOZ_DIRTY_MODIFIER": fireblood_mod,
        "FIREBLOOD_SIGUSR2_ADVISE": sigusr2_advise,
    },
    "mode": "watch" if watch_mode == "1" else "iframe",
    "one_tab": one_tab == "1",
    "no_theme": no_theme == "1",
    "headless": headless == "1",
    "tab_count": int(url_count),
}
with open(out_path, "w") as f:
    json.dump(meta, f, indent=2)
PY

echo "Effective env: preload(MOD=$PRELOAD_MOZ_DIRTY_MODIFIER) fireblood(MOD=$MOZ_DIRTY_MODIFIER, ADVISE=$SIGUSR2_ADVISE, target=${TARGET_MB}MiB, grace=${GRACE_SECS}s, busy_ticks=${BUSY_TICKS}, cooldown=${COOLDOWN_SECS}s, arm_wait=${ARM_WAIT_SECS}s)"

ACTIVE_WF_PID=""
ACTIVE_DAEMON_PID=""
ACTIVE_PROFILE=""
ACTIVE_SERVER_PID=""
SERVER_PORT_FILE=""
LOCAL_SERVER_PORT=""

collect_tree_pids() {
    python3 - "$1" <<'PY'
import os, sys
root = int(sys.argv[1])
children = {}
for name in os.listdir("/proc"):
    if not name.isdigit():
        continue
    pid = int(name)
    try:
        with open(f"/proc/{pid}/stat", "r") as f:
            s = f.read()
        rp = s.rfind(")")
        if rp < 0:
            continue
        fields = s[rp + 2:].split()
        ppid = int(fields[1])
        children.setdefault(ppid, []).append(pid)
    except OSError:
        continue
seen = []
stack = [root]
visited = set()
while stack:
    p = stack.pop()
    if p in visited:
        continue
    visited.add(p)
    if os.path.exists(f"/proc/{p}"):
        seen.append(p)
        stack.extend(children.get(p, []))
# Print deepest descendants first so children exit before root.
for p in reversed(seen):
    print(p)
PY
}

cleanup_active() {
    if [[ -n "$ACTIVE_DAEMON_PID" ]] && kill -0 "$ACTIVE_DAEMON_PID" 2>/dev/null; then
        kill -TERM "$ACTIVE_DAEMON_PID" 2>/dev/null || true
        wait "$ACTIVE_DAEMON_PID" 2>/dev/null || true
    fi
    ACTIVE_DAEMON_PID=""

    if [[ -n "$ACTIVE_WF_PID" ]]; then
        local pids=()
        if kill -0 "$ACTIVE_WF_PID" 2>/dev/null; then
            mapfile -t pids < <(collect_tree_pids "$ACTIVE_WF_PID" || true)
            for p in "${pids[@]}"; do
                kill -TERM "$p" 2>/dev/null || true
            done
            for _ in 1 2 3 4 5 6 7 8 9 10; do
                if ! kill -0 "$ACTIVE_WF_PID" 2>/dev/null; then
                    break
                fi
                sleep 0.3
            done
            for p in "${pids[@]}"; do
                if kill -0 "$p" 2>/dev/null; then
                    kill -KILL "$p" 2>/dev/null || true
                fi
            done
            wait "$ACTIVE_WF_PID" 2>/dev/null || true
        fi
    fi
    ACTIVE_WF_PID=""

    if [[ -n "$ACTIVE_PROFILE" && -d "$ACTIVE_PROFILE" ]]; then
        case "$ACTIVE_PROFILE" in
            "$HOME/.waterfox"*) echo "refusing to delete ~/.waterfox path: $ACTIVE_PROFILE" >&2 ;;
            */fireblood-yt20.*) rm -rf "$ACTIVE_PROFILE" ;;
        esac
    fi
    ACTIVE_PROFILE=""
}

cleanup_all() {
    cleanup_active
    if [[ -n "$ACTIVE_SERVER_PID" ]] && kill -0 "$ACTIVE_SERVER_PID" 2>/dev/null; then
        kill -TERM "$ACTIVE_SERVER_PID" 2>/dev/null || true
        wait "$ACTIVE_SERVER_PID" 2>/dev/null || true
    fi
    ACTIVE_SERVER_PID=""
    if [[ -n "$SERVER_PORT_FILE" && -f "$SERVER_PORT_FILE" ]]; then
        rm -f "$SERVER_PORT_FILE"
    fi
    SERVER_PORT_FILE=""
    rm -f "$ACTIVE_CFG_FILE"
}

trap cleanup_all EXIT INT TERM

start_iframe_server() {
    SERVER_PORT_FILE="$(mktemp "${TMPDIR:-/tmp}/fireblood-yt20-port.XXXXXX")"
    python3 - "$SERVER_PORT_FILE" "$REQUEST_LOG" "$BEACON_LOG" "$ACTIVE_CFG_FILE" "${YOUTUBE_IDS[@]}" <<'PY' >/dev/null 2>&1 &
import html, http.server, re, sys, threading, time, urllib.parse

port_file = sys.argv[1]
req_log = sys.argv[2]
beacon_log = sys.argv[3]
active_cfg_file = sys.argv[4]
allowed_ids = set(sys.argv[5:])
valid_id = re.compile(r"^[A-Za-z0-9_-]{6,20}$")
log_lock = threading.Lock()

def current_cfg():
    try:
        with open(active_cfg_file, "r") as f:
            return f.read().strip() or "unknown"
    except OSError:
        return "unknown"

class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        t0 = time.monotonic()
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        if parsed.path == "/beacon":
            tab = re.sub(r"[^0-9]", "", (qs.get("tab") or ["0"])[0]) or "0"
            vid = (qs.get("v") or [""])[0]
            if not valid_id.match(vid):
                vid = "unknown"
            ev = re.sub(r"[^a-z]", "", (qs.get("ev") or [""])[0])[:16] or "unknown"
            state = re.sub(r"[^0-9-]", "", (qs.get("s") or [""])[0])[:8]
            epoch_ms = int(time.time() * 1000)
            cfg = current_cfg()
            with log_lock:
                with open(beacon_log, "a") as f:
                    f.write(f"{cfg}\t{tab}\t{vid}\t{ev}\t{state}\t{epoch_ms}\n")
            self.send_response(204)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        if not parsed.path.startswith("/tab/"):
            self.send_response(404)
            self.end_headers()
            return
        vid = (qs.get("v") or [""])[0]
        if not valid_id.match(vid) or vid not in allowed_ids:
            self.send_response(400)
            self.end_headers()
            return
        idx = html.escape(parsed.path[5:] or "1", quote=True)
        body = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>Fireblood Tab {idx} ({vid})</title>
<style>html,body,#p{{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}}</style>
</head>
<body>
<div id="p"></div>
<script>
const TAB = "{idx}";
const VID = "{vid}";
function beacon(ev, s) {{
  const q = "/beacon?tab=" + encodeURIComponent(TAB)
    + "&v=" + encodeURIComponent(VID)
    + "&ev=" + encodeURIComponent(ev)
    + "&s=" + encodeURIComponent(s || "");
  fetch(q, {{ keepalive: true, cache: "no-store" }}).catch(() => {{}});
}}
beacon("page", "");
window.onYouTubeIframeAPIReady = function() {{
  new YT.Player("p", {{
    videoId: VID,
    host: "https://www.youtube.com",
    width: "100%",
    height: "100%",
    playerVars: {{
      autoplay: 1,
      mute: 1,
      playsinline: 1,
      loop: 1,
      playlist: VID,
      rel: 0,
      origin: location.origin,
    }},
    events: {{
      onReady: function(e) {{
        beacon("ready", "");
        try {{ e.target.mute(); e.target.playVideo(); }} catch (_) {{}}
      }},
      onStateChange: function(e) {{
        beacon("state", String(e.data));
      }},
      onError: function(e) {{
        beacon("error", String(e.data));
      }},
    }},
  }});
}};
</script>
<script src="https://www.youtube.com/iframe_api" referrerpolicy="strict-origin-when-cross-origin"></script>
</body>
</html>
""".encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        serve_ms = (time.monotonic() - t0) * 1000.0
        epoch_ms = int(time.time() * 1000)
        cfg = current_cfg()
        with log_lock:
            with open(req_log, "a") as f:
                f.write(f"{cfg}\t{idx}\t{vid}\t{epoch_ms}\t{serve_ms:.2f}\n")

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
with open(port_file, "w") as f:
    f.write(str(srv.server_address[1]))
srv.serve_forever()
PY
    ACTIVE_SERVER_PID=$!
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
        if [[ -s "$SERVER_PORT_FILE" ]]; then
            LOCAL_SERVER_PORT="$(cat "$SERVER_PORT_FILE")"
            break
        fi
        sleep 0.1
    done
    if [[ -z "$LOCAL_SERVER_PORT" ]]; then
        echo "error: local iframe HTTP server failed to start" >&2
        exit 1
    fi
    YOUTUBE_URLS=()
    local idx=1
    for vid in "${YOUTUBE_IDS[@]}"; do
        if (( idx > TAB_COUNT )); then
            break
        fi
        YOUTUBE_URLS+=("http://127.0.0.1:${LOCAL_SERVER_PORT}/tab/${idx}?v=${vid}")
        idx=$((idx + 1))
    done
}

write_neutral_prefs() {
    local dst="$1"
    cat > "$dst" <<'EOF'
// Fireblood benchmark neutral prefs: silent background autoplay, no first-run/cookie popups, unmodified UI.
user_pref("browser.link.open_newwindow.override.external", 3);
user_pref("browser.tabs.loadInBackground", true);
user_pref("media.volume_scale", "0.0");
user_pref("media.autoplay.default", 0);
user_pref("media.autoplay.blocking_policy", 0);
user_pref("media.block-autoplay-until-in-foreground", false);
user_pref("network.http.sendRefererHeader", 2);
user_pref("network.http.referer.XOriginPolicy", 0);
user_pref("network.http.referer.defaultPolicy", 2);
user_pref("cookiebanners.service.mode", 1);
user_pref("cookiebanners.service.mode.privateBrowsing", 1);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.tabs.warnOnCloseOtherTabs", false);
user_pref("browser.warnOnQuit", false);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.aboutwelcome.enabled", false);
user_pref("trailhead.firstrun.didSeeAboutWelcome", true);
user_pref("browser.startup.firstrunSkipsHomepage", true);
user_pref("browser.messaging-system.whatsNewPanel.enabled", false);
user_pref("toolkit.startup.max_resumed_crashes", -1);
user_pref("datareporting.policy.firstRunURL", "");
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("toolkit.telemetry.enabled", false);
EOF
}

copy_fireblood_theme() {
    local profile_dir="$1"
    if [[ "$NO_THEME" -eq 1 ]]; then
        return 0
    fi
    if [[ -d "$CHROME_DIR" ]]; then
        mkdir -p "$profile_dir/chrome"
        local copied=0
        for f in userChrome.css userContent.css fireblood-logo.svg; do
            if [[ -f "$CHROME_DIR/$f" ]]; then
                cp "$CHROME_DIR/$f" "$profile_dir/chrome/$f"
                copied=$((copied + 1))
            fi
        done
        if (( copied > 0 )); then
            echo "  applied Fireblood theme ($copied files from $CHROME_DIR)"
        else
            echo "  warning: no theme files found in $CHROME_DIR" >&2
        fi
    fi
}

sample_tree_json() {
    local root_pid="$1"
    if [[ -x "$DAEMON_BIN" ]]; then
        if "$DAEMON_BIN" status --root-pid "$root_pid" --json 2>/dev/null; then
            return 0
        fi
    fi
    # Fallback: direct /proc/<pid>/smaps_rollup walk rooted strictly at $root_pid.
    python3 - "$root_pid" <<'PY'
import json, os, sys
root = int(sys.argv[1])
children = {}
for name in os.listdir("/proc"):
    if not name.isdigit():
        continue
    pid = int(name)
    try:
        with open(f"/proc/{pid}/stat", "r") as f:
            s = f.read()
        rp = s.rfind(")")
        if rp < 0:
            continue
        ppid = int(s[rp + 2:].split()[1])
        children.setdefault(ppid, []).append(pid)
    except OSError:
        continue
stack = [root]
visited = set()
procs = []
tot_pss = tot_rss = tot_anon = tot_swap = 0
while stack:
    pid = stack.pop()
    if pid in visited:
        continue
    visited.add(pid)
    if not os.path.exists(f"/proc/{pid}"):
        continue
    comm = ""
    try:
        with open(f"/proc/{pid}/comm", "r") as f:
            comm = f.read().strip()
    except OSError:
        pass
    pss = rss = anon = swap = 0
    try:
        with open(f"/proc/{pid}/smaps_rollup", "r") as f:
            for line in f:
                parts = line.split()
                if len(parts) < 2:
                    continue
                if parts[0] == "Pss:":
                    pss = int(parts[1])
                elif parts[0] == "Rss:":
                    rss = int(parts[1])
                elif parts[0] == "Anonymous:":
                    anon = int(parts[1])
                elif parts[0] == "SwapPss:":
                    swap = int(parts[1])
    except OSError:
        continue
    procs.append({
        "pid": pid,
        "role": "root" if pid == root else "child",
        "comm": comm,
        "pss_kb": pss,
        "rss_kb": rss,
        "anon_kb": anon,
        "swap_pss_kb": swap,
    })
    tot_pss += pss
    tot_rss += rss
    tot_anon += anon
    tot_swap += swap
    stack.extend(children.get(pid, []))
print(json.dumps({
    "processes": procs,
    "total_pss_kb": tot_pss,
    "total_rss_kb": tot_rss,
    "total_anon_kb": tot_anon,
    "total_swap_pss_kb": tot_swap,
    "total_pss_plus_swap_kb": tot_pss + tot_swap,
    "reclaimed_kb": 0,
}))
PY
}

print_process_breakdown() {
    local cfg="$1"
    local sample_s="$2"
    local json_path="$3"
    local out_tsv="$OUT_DIR/${cfg}-breakdown-t${sample_s}.tsv"
    python3 - "$cfg" "$sample_s" "$json_path" "$out_tsv" <<'PY'
import json, sys
cfg, sample_s, json_path, out_tsv = sys.argv[1:]
d = json.load(open(json_path))
procs = sorted(
    d.get("processes", []),
    key=lambda p: p.get("pss_kb", 0) + p.get("swap_pss_kb", 0),
    reverse=True,
)
tot_all = sum(p.get("pss_kb", 0) + p.get("swap_pss_kb", 0) for p in procs) or 1
print(f"  --- Per-process breakdown ({cfg} @ T+{sample_s}s, {len(procs)} procs) ---")
print(f"  {'PID':>8s}  {'ROLE':<16s}  {'COMM':<16s}  {'PSS':>8s}  {'SwapPss':>8s}  {'Total':>8s}  {'RSS':>8s}  {'Anon':>8s}  {'Share':>6s}")
with open(out_tsv, "w") as f:
    f.write("pid\trole\tcomm\tpss_mib\tswap_pss_mib\ttotal_mib\trss_mib\tanon_mib\tshare_pct\n")
    for p in procs:
        pss = p.get("pss_kb", 0) / 1024.0
        swp = p.get("swap_pss_kb", 0) / 1024.0
        tot = pss + swp
        rss = p.get("rss_kb", 0) / 1024.0
        anon = p.get("anon_kb", 0) / 1024.0
        share = (p.get("pss_kb", 0) + p.get("swap_pss_kb", 0)) * 100.0 / tot_all
        role = (p.get("role") or "-")[:16]
        comm = (p.get("comm") or "-")[:16]
        print(f"  {p['pid']:>8d}  {role:<16s}  {comm:<16s}  {pss:8.2f}  {swp:8.2f}  {tot:8.2f}  {rss:8.2f}  {anon:8.2f}  {share:5.1f}%")
        f.write(f"{p['pid']}\t{role}\t{comm}\t{pss:.2f}\t{swp:.2f}\t{tot:.2f}\t{rss:.2f}\t{anon:.2f}\t{share:.1f}\n")
PY
}

print_load_timing() {
    local cfg="$1"
    local launch_ms="$2"
    local expected_tabs="$3"
    if [[ "$WATCH_MODE" -eq 1 || ! -f "$REQUEST_LOG" ]]; then
        return 0
    fi
    python3 - "$cfg" "$launch_ms" "$expected_tabs" "$REQUEST_LOG" "$BEACON_LOG" "$OUT_DIR/${cfg}-load.json" <<'PY'
import csv, json, statistics, sys
cfg, launch_ms, expected_tabs, req_log, beacon_log, out_json = (
    sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5], sys.argv[6]
)
rows = []
with open(req_log, "r") as f:
    for r in csv.DictReader(f, delimiter="\t"):
        if r["config"] == cfg:
            rows.append((r["tab"], r["vid"], int(r["epoch_ms"]), float(r["serve_ms"])))
seen_tabs = {r[0] for r in rows}

ready_first = {}
playing_first = {}
error_codes = {}
with open(beacon_log, "r") as f:
    for r in csv.DictReader(f, delimiter="\t"):
        if r["config"] != cfg:
            continue
        tab = r["tab"]
        ev = r["ev"]
        st = r["s"]
        ts = int(r["epoch_ms"]) - launch_ms
        if ev == "ready" and tab not in ready_first:
            ready_first[tab] = ts
        elif ev == "state" and st == "1" and tab not in playing_first:
            playing_first[tab] = ts
        elif ev == "error":
            error_codes[tab] = st

def pct95(vals):
    if not vals:
        return None
    s = sorted(vals)
    return s[min(len(s) - 1, int(0.95 * len(s)))]

def med(vals):
    return round(float(statistics.median(vals)), 1) if vals else None

ready_vals = list(ready_first.values())
play_vals = list(playing_first.values())
data = {
    "config": cfg,
    "expected_tabs": expected_tabs,
    "served_tabs": len(seen_tabs),
    "ready_tabs": len(ready_first),
    "playing_tabs": len(playing_first),
    "error_tabs": len(error_codes),
    "error_codes": error_codes,
    "median_ready_ms": med(ready_vals),
    "p95_ready_ms": pct95(ready_vals),
    "median_playing_ms": med(play_vals),
    "p95_playing_ms": pct95(play_vals),
}
if rows:
    first_ms = min(r[2] for r in rows) - launch_ms
    last_ms = max(r[2] for r in rows) - launch_ms
    serves = sorted(r[3] for r in rows)
    data.update({
        "first_tab_ms": first_ms,
        "all_tabs_ms": last_ms,
        "span_ms": last_ms - first_ms,
        "p95_serve_ms": round(serves[min(len(serves) - 1, int(0.95 * len(serves)))], 2),
    })
print(
    f"  yt_status ({cfg}): served={len(seen_tabs)}/{expected_tabs}  "
    f"ready={len(ready_first)}/{expected_tabs} (med={data['median_ready_ms']}ms p95={data['p95_ready_ms']}ms)  "
    f"playing={len(playing_first)}/{expected_tabs} (med={data['median_playing_ms']}ms p95={data['p95_playing_ms']}ms)  "
    f"errors={len(error_codes)}"
)
with open(out_json, "w") as f:
    json.dump(data, f, indent=2)
PY
}

record_sample() {
    local cfg="$1"
    local sample_s="$2"
    local root_pid="$3"
    local launch_ms="$4"
    local raw_json
    raw_json="$(sample_tree_json "$root_pid")"
    local json_path="$OUT_DIR/${cfg}-t${sample_s}.json"
    printf "%s\n" "$raw_json" > "$json_path"

    local eff_mod="none"
    local eff_advise="none"
    local eff_target=0
    if [[ "$cfg" == "preload" ]]; then
        eff_mod="$PRELOAD_MOZ_DIRTY_MODIFIER"
    elif [[ "$cfg" == "fireblood" ]]; then
        eff_mod="$MOZ_DIRTY_MODIFIER"
        eff_advise="$SIGUSR2_ADVISE"
        eff_target="$TARGET_MB"
    fi

    python3 - "$cfg" "$sample_s" "$raw_json" "$SUMMARY_TSV" "$BEACON_LOG" "$eff_mod" "$eff_advise" "$eff_target" <<'PY'
import csv, json, os, sys
cfg, sample_s, raw, tsv_path, beacon_log, eff_mod, eff_advise, eff_target = sys.argv[1:]
d = json.loads(raw)
procs = len(d.get("processes", []))
pss_mib = d.get("total_pss_kb", 0) / 1024.0
rss_mib = d.get("total_rss_kb", 0) / 1024.0
anon_mib = d.get("total_anon_kb", 0) / 1024.0
swap_mib = d.get("total_swap_pss_kb", 0) / 1024.0
tot_mib = d.get("total_pss_plus_swap_kb", d.get("total_pss_kb", 0) + d.get("total_swap_pss_kb", 0)) / 1024.0
ready_set, playing_set, err_set = set(), set(), set()
if os.path.exists(beacon_log):
    with open(beacon_log, "r") as bf:
        for r in csv.DictReader(bf, delimiter="\t"):
            if r["config"] != cfg:
                continue
            if r["ev"] == "ready":
                ready_set.add(r["tab"])
            elif r["ev"] == "state" and r["s"] == "1":
                playing_set.add(r["tab"])
            elif r["ev"] == "error":
                err_set.add(r["tab"])
line = (
    f"{cfg}\t{sample_s}\t{procs}\t{pss_mib:.2f}\t{rss_mib:.2f}\t{anon_mib:.2f}\t"
    f"{swap_mib:.2f}\t{tot_mib:.2f}\t{len(ready_set)}\t{len(playing_set)}\t{len(err_set)}\t"
    f"{eff_mod}\t{eff_advise}\t{eff_target}\n"
)
with open(tsv_path, "a") as f:
    f.write(line)
print(
    f"[{cfg:9s} T+{sample_s:>2s}s] procs={procs:2d}  PSS={pss_mib:7.2f} MiB  RSS={rss_mib:7.2f} MiB  "
    f"Anon={anon_mib:7.2f} MiB  SwapPss={swap_mib:6.2f} MiB  Total={tot_mib:7.2f} MiB  "
    f"ready={len(ready_set)} play={len(playing_set)} err={len(err_set)}"
)
PY

    print_load_timing "$cfg" "$launch_ms" "${#YOUTUBE_URLS[@]}"
    if [[ "$sample_s" == "$LAST_SAMPLE_S" ]]; then
        print_process_breakdown "$cfg" "$sample_s" "$json_path"
    fi
}

run_config() {
    local cfg="$1"
    echo ""
    echo "=== Running config: $cfg (${#YOUTUBE_URLS[@]} muted YouTube tabs) ==="
    printf "%s\n" "$cfg" > "$ACTIVE_CFG_FILE"

    ACTIVE_PROFILE="$(mktemp -d "${TMPDIR:-/tmp}/fireblood-yt20.XXXXXX")"
    case "$ACTIVE_PROFILE" in
        "$HOME/.waterfox"*) echo "error: temp profile unexpectedly inside ~/.waterfox" >&2; exit 1 ;;
    esac

    write_neutral_prefs "$ACTIVE_PROFILE/prefs.js"
    if [[ "$cfg" == "fireblood" ]]; then
        cat "$PROFILE_USER_JS" > "$ACTIVE_PROFILE/user.js"
        printf "\n" >> "$ACTIVE_PROFILE/user.js"
        write_neutral_prefs "$ACTIVE_PROFILE/user.js.neutral"
        cat "$ACTIVE_PROFILE/user.js.neutral" >> "$ACTIVE_PROFILE/user.js"
        rm -f "$ACTIVE_PROFILE/user.js.neutral"
        if [[ "$NO_THEME" -eq 0 ]]; then
            printf 'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);\n' >> "$ACTIVE_PROFILE/user.js"
            copy_fireblood_theme "$ACTIVE_PROFILE"
        fi
    else
        write_neutral_prefs "$ACTIVE_PROFILE/user.js"
    fi

    # On a fresh --no-remote --profile, passing URLs positionally opens all 20 as tabs in one window.
    local wf_args=("--no-remote" "--profile" "$ACTIVE_PROFILE")
    if [[ "$HEADLESS" -eq 1 ]]; then
        wf_args=("--headless" "${wf_args[@]}")
    fi
    wf_args+=("${YOUTUBE_URLS[@]}")

    local wf_log="$OUT_DIR/${cfg}-waterfox.log"
    local launch_ts
    launch_ts="$(date +%s)"
    local launch_ms
    launch_ms="$(python3 -c 'import time; print(int(time.time() * 1000))')"

    case "$cfg" in
        stock)
            "$WATERFOX_BIN" "${wf_args[@]}" >"$wf_log" 2>&1 &
            ACTIVE_WF_PID=$!
            ;;
        preload)
            LD_PRELOAD="$ALLOC_SO" \
            FIREBLOOD_MOZ_DIRTY_MODIFIER="$PRELOAD_MOZ_DIRTY_MODIFIER" \
                "$WATERFOX_BIN" "${wf_args[@]}" >"$wf_log" 2>&1 &
            ACTIVE_WF_PID=$!
            echo "  env: FIREBLOOD_MOZ_DIRTY_MODIFIER=$PRELOAD_MOZ_DIRTY_MODIFIER"
            ;;
        fireblood)
            LD_PRELOAD="$ALLOC_SO" \
            FIREBLOOD_MOZ_DIRTY_MODIFIER="$MOZ_DIRTY_MODIFIER" \
            FIREBLOOD_SIGUSR2_ADVISE="$SIGUSR2_ADVISE" \
                "$WATERFOX_BIN" "${wf_args[@]}" >"$wf_log" 2>&1 &
            ACTIVE_WF_PID=$!
            echo "  env: FIREBLOOD_MOZ_DIRTY_MODIFIER=$MOZ_DIRTY_MODIFIER FIREBLOOD_SIGUSR2_ADVISE=$SIGUSR2_ADVISE"
            # Wait briefly for Waterfox main process to register its mapping before starting daemon.
            sleep 2
            "$DAEMON_BIN" run \
                --root-pid "$ACTIVE_WF_PID" \
                --target-mb "$TARGET_MB" \
                --grace-secs "$GRACE_SECS" \
                --busy-ticks "$BUSY_TICKS" \
                --cooldown-secs "$COOLDOWN_SECS" \
                --arm-wait-secs "$ARM_WAIT_SECS" \
                --purge-arenas \
                --reap-parent \
                --madvise-cold \
                --interval 2 \
                >"$OUT_DIR/${cfg}-daemon.log" 2>&1 &
            ACTIVE_DAEMON_PID=$!
            ;;
    esac

    echo "  launched WF_PID=$ACTIVE_WF_PID profile=$ACTIVE_PROFILE"
    [[ -n "$ACTIVE_DAEMON_PID" ]] && echo "  launched DAEMON_PID=$ACTIVE_DAEMON_PID (target=${TARGET_MB}MiB, grace=${GRACE_SECS}s, busy_ticks=${BUSY_TICKS}, cooldown=${COOLDOWN_SECS}s, arm_wait=${ARM_WAIT_SECS}s)"

    for target_s in "${SAMPLE_LIST[@]}"; do
        while true; do
            local now_ts
            now_ts="$(date +%s)"
            local elapsed=$(( now_ts - launch_ts ))
            if (( elapsed >= target_s )); then
                break
            fi
            if ! kill -0 "$ACTIVE_WF_PID" 2>/dev/null; then
                echo "error: waterfox PID $ACTIVE_WF_PID exited early before T+${target_s}s (see $wf_log)" >&2
                cleanup_active
                return 1
            fi
            sleep 1
        done
        if ! kill -0 "$ACTIVE_WF_PID" 2>/dev/null; then
            echo "error: waterfox PID $ACTIVE_WF_PID exited before sample T+${target_s}s (see $wf_log)" >&2
            cleanup_active
            return 1
        fi
        record_sample "$cfg" "$target_s" "$ACTIVE_WF_PID" "$launch_ms"
    done

    cleanup_active
    sleep 2
}

if [[ "$WATCH_MODE" -eq 0 ]]; then
    start_iframe_server
    echo "Started local iframe server on http://127.0.0.1:${LOCAL_SERVER_PORT}/ (${#YOUTUBE_URLS[@]} tabs)"
fi

for cfg in "${CFG_LIST[@]}"; do
    run_config "$cfg"
done

echo ""
echo "=== Summary ($SUMMARY_TSV) ==="
column -t -s $'\t' "$SUMMARY_TSV" 2>/dev/null || cat "$SUMMARY_TSV"

python3 - "$SUMMARY_TSV" "$OUT_DIR" "$OUT_DIR/summary.json" <<'PY'
import csv, json, os, sys
tsv_path, out_dir, out_json = sys.argv[1:]
rows = []
with open(tsv_path, "r") as f:
    for r in csv.DictReader(f, delimiter="\t"):
        rows.append({
            "config": r["config"],
            "sample_s": int(r["sample_s"]),
            "procs": int(r["procs"]),
            "pss_mib": float(r["pss_mib"]),
            "rss_mib": float(r["rss_mib"]),
            "anon_mib": float(r["anon_mib"]),
            "swap_pss_mib": float(r["swap_pss_mib"]),
            "total_mib": float(r["total_mib"]),
            "ready_tabs": int(r["ready_tabs"]),
            "playing_tabs": int(r["playing_tabs"]),
            "error_tabs": int(r["error_tabs"]),
            "moz_dirty_modifier": r["moz_dirty_modifier"],
            "sigusr2_advise": r["sigusr2_advise"],
            "target_mb": int(r["target_mb"]),
        })
meta_path = os.path.join(out_dir, "run-meta.json")
meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
load_timings = {}
for name in os.listdir(out_dir):
    if name.endswith("-load.json"):
        cfg = name[:-10]
        load_timings[cfg] = json.load(open(os.path.join(out_dir, name)))
daemon_trough = None
daemon_log = os.path.join(out_dir, "fireblood-daemon.log")
if os.path.exists(daemon_log):
    import re
    pat = re.compile(
        r"^\s*TOTAL\s+(\d+)\s+procs\s+-\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)"
    )
    ticks = []
    with open(daemon_log, "r") as f:
        for line in f:
            m = pat.match(line)
            if m:
                ticks.append({
                    "tick": len(ticks) + 1,
                    "procs": int(m.group(1)),
                    "pss_mib": float(m.group(2)),
                    "rss_mib": float(m.group(3)),
                    "anon_mib": float(m.group(4)),
                    "swap_pss_mib": float(m.group(5)),
                    "total_mib": float(m.group(6)),
                })
    if ticks:
        peak = max(ticks, key=lambda t: t["pss_mib"])
        post_peak = [t for t in ticks if t["tick"] > peak["tick"]]
        trough = min(post_peak, key=lambda t: t["pss_mib"]) if post_peak else min(ticks, key=lambda t: t["pss_mib"])
        daemon_trough = {
            "ticks": len(ticks),
            "peak": peak,
            "trough_post_peak": trough,
            "raw_min_pss_mib": min(t["pss_mib"] for t in ticks),
        }
        print(
            f"Daemon trough (post-peak, tick {trough['tick']}/{len(ticks)}): "
            f"PSS={trough['pss_mib']:.1f} MiB  RSS={trough['rss_mib']:.1f} MiB  "
            f"Anon={trough['anon_mib']:.1f} MiB  SwapPss={trough['swap_pss_mib']:.1f} MiB  "
            f"Total={trough['total_mib']:.1f} MiB (peak={peak['pss_mib']:.1f} MiB @ tick {peak['tick']})"
        )
with open(out_json, "w") as f:
    json.dump({
        "meta": meta,
        "moz_dirty_modifier": meta.get("fireblood_env", {}).get("FIREBLOOD_MOZ_DIRTY_MODIFIER"),
        "sigusr2_advise": meta.get("fireblood_env", {}).get("FIREBLOOD_SIGUSR2_ADVISE"),
        "target_mb": meta.get("target_mb"),
        "load_timings": load_timings,
        "daemon_trough": daemon_trough,
        "results": rows,
    }, f, indent=2)
PY

echo "Saved logs and summary JSON to: $OUT_DIR"
