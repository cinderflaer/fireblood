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

CONFIGS="stock,preload,fireblood"
SAMPLE_TIMES="20,45,75"
TARGET_MB=950
MOZ_DIRTY_MODIFIER="${FIREBLOOD_MOZ_DIRTY_MODIFIER:--6}"
SIGUSR2_ADVISE="${FIREBLOOD_SIGUSR2_ADVISE:-pageout}"
HEADLESS=0
WATCH_MODE=0
ONE_TAB=0
CHECK_URLS=0
DRY_RUN=0
OUT_DIR=""

usage() {
    cat <<'EOF'
Usage: scripts/bench_youtube20.sh [options]

Options:
  --configs LIST        Comma-separated subset of: stock,preload,fireblood (default: all three)
  --sample-times LIST   Comma-separated seconds after launch (default: 20,45,75)
  --target-mb N         fireblood-d closed-loop PSS target in MiB (default: 950)
  --watch               Use youtube.com/watch?v= URLs instead of youtube-nocookie.com/embed/
  --one-tab             Launch only the first video (quick sanity check)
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
        --watch) WATCH_MODE=1; shift ;;
        --one-tab) ONE_TAB=1; shift ;;
        --headless) HEADLESS=1; shift ;;
        --check-urls) CHECK_URLS=1; shift ;;
        --out) OUT_DIR="$2"; shift 2 ;;
        --dry-run) DRY_RUN=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "error: unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
done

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
    if [[ "$WATCH_MODE" -eq 1 ]]; then
        YOUTUBE_URLS+=("https://www.youtube.com/watch?v=${vid}")
    else
        YOUTUBE_URLS+=("https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${vid}")
    fi
    if [[ "$ONE_TAB" -eq 1 ]]; then
        break
    fi
done

if [[ -z "$OUT_DIR" ]]; then
    OUT_DIR="$REPO_ROOT/results/youtube20-$(date +%Y%m%d-%H%M%S)"
fi

IFS=',' read -r -a CFG_LIST <<< "$CONFIGS"
IFS=',' read -r -a SAMPLE_LIST <<< "$SAMPLE_TIMES"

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
            e_url = f"https://www.youtube-nocookie.com/embed/{vid}?autoplay=1&mute=1&playsinline=1&loop=1&playlist={vid}"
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

if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "DRY RUN: bench_youtube20.sh"
    echo "  waterfox:   $WATERFOX_BIN"
    echo "  alloc_so:   $ALLOC_SO (exists=$([[ -f "$ALLOC_SO" ]] && echo yes || echo no))"
    echo "  daemon:     $DAEMON_BIN (exists=$([[ -x "$DAEMON_BIN" ]] && echo yes || echo no))"
    echo "  user.js:    $PROFILE_USER_JS (exists=$([[ -f "$PROFILE_USER_JS" ]] && echo yes || echo no))"
    echo "  configs:    ${CFG_LIST[*]}"
    echo "  samples_s:  ${SAMPLE_LIST[*]}"
    echo "  target_mb:  $TARGET_MB"
    echo "  mode:       $([[ "$WATCH_MODE" -eq 1 ]] && echo watch || echo embed)"
    echo "  headless:   $HEADLESS"
    echo "  urls:       ${#YOUTUBE_URLS[@]}"
    echo "  out_dir:    $OUT_DIR"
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
printf "config\tsample_s\tprocs\tpss_mib\trss_mib\tanon_mib\tswap_pss_mib\ttotal_mib\n" > "$SUMMARY_TSV"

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
}

trap cleanup_all EXIT INT TERM

start_iframe_server() {
    SERVER_PORT_FILE="$(mktemp "${TMPDIR:-/tmp}/fireblood-yt20-port.XXXXXX")"
    python3 - "$SERVER_PORT_FILE" "${YOUTUBE_IDS[@]}" <<'PY' >/dev/null 2>&1 &
import html, http.server, re, sys, urllib.parse

port_file = sys.argv[1]
allowed_ids = set(sys.argv[2:])
valid_id = re.compile(r"^[A-Za-z0-9_-]{6,20}$")

class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith("/tab/"):
            self.send_response(404)
            self.end_headers()
            return
        qs = urllib.parse.parse_qs(parsed.query)
        vid = (qs.get("v") or [""])[0]
        if not valid_id.match(vid) or vid not in allowed_ids:
            self.send_response(400)
            self.end_headers()
            return
        idx = html.escape(parsed.path[5:] or "1", quote=True)
        embed = (
            f"https://www.youtube.com/embed/{vid}"
            f"?autoplay=1&mute=1&playsinline=1&loop=1&playlist={vid}&rel=0"
        )
        body = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>Fireblood Tab {idx} ({vid})</title>
<style>html,body{{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}}</style>
</head>
<body>
<iframe
  src="{html.escape(embed, quote=True)}"
  title="YouTube video player"
  referrerpolicy="strict-origin-when-cross-origin"
  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
  allowfullscreen
  style="position:fixed;inset:0;width:100%;height:100%;border:0">
</iframe>
</body>
</html>
""".encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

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
        YOUTUBE_URLS+=("http://127.0.0.1:${LOCAL_SERVER_PORT}/tab/${idx}?v=${vid}")
        if [[ "$ONE_TAB" -eq 1 ]]; then
            break
        fi
        idx=$((idx + 1))
    done
}

write_neutral_prefs() {
    local dst="$1"
    cat > "$dst" <<'EOF'
// Fireblood benchmark neutral prefs: silent background autoplay, no first-run/cookie popups, unmodified UI.
user_pref("browser.link.open_newwindow.override.external", 3);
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
    procs.append({"pid": pid, "pss_kb": pss, "rss_kb": rss, "anon_kb": anon, "swap_pss_kb": swap})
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
    "reclaimed_kb": 0,
}))
PY
}

record_sample() {
    local cfg="$1"
    local sample_s="$2"
    local root_pid="$3"
    local raw_json
    raw_json="$(sample_tree_json "$root_pid")"
    printf "%s\n" "$raw_json" > "$OUT_DIR/${cfg}-t${sample_s}.json"

    python3 - "$cfg" "$sample_s" "$raw_json" "$SUMMARY_TSV" <<'PY'
import json, sys
cfg, sample_s, raw, tsv_path = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
d = json.loads(raw)
procs = len(d.get("processes", []))
pss_mib = d.get("total_pss_kb", 0) / 1024.0
rss_mib = d.get("total_rss_kb", 0) / 1024.0
anon_mib = d.get("total_anon_kb", 0) / 1024.0
swap_mib = d.get("total_swap_pss_kb", 0) / 1024.0
tot_mib = pss_mib + swap_mib
line = f"{cfg}\t{sample_s}\t{procs}\t{pss_mib:.2f}\t{rss_mib:.2f}\t{anon_mib:.2f}\t{swap_mib:.2f}\t{tot_mib:.2f}\n"
with open(tsv_path, "a") as f:
    f.write(line)
print(f"[{cfg:9s} T+{sample_s:>2s}s] procs={procs:2d}  PSS={pss_mib:7.2f} MiB  RSS={rss_mib:7.2f} MiB  Anon={anon_mib:7.2f} MiB  SwapPss={swap_mib:6.2f} MiB  Total={tot_mib:7.2f} MiB")
PY
}

run_config() {
    local cfg="$1"
    echo ""
    echo "=== Running config: $cfg (20 muted YouTube tabs) ==="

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

    case "$cfg" in
        stock)
            "$WATERFOX_BIN" "${wf_args[@]}" >"$wf_log" 2>&1 &
            ACTIVE_WF_PID=$!
            ;;
        preload)
            LD_PRELOAD="$ALLOC_SO" \
                "$WATERFOX_BIN" "${wf_args[@]}" >"$wf_log" 2>&1 &
            ACTIVE_WF_PID=$!
            ;;
        fireblood)
            LD_PRELOAD="$ALLOC_SO" \
            FIREBLOOD_MOZ_DIRTY_MODIFIER="$MOZ_DIRTY_MODIFIER" \
            FIREBLOOD_SIGUSR2_ADVISE="$SIGUSR2_ADVISE" \
                "$WATERFOX_BIN" "${wf_args[@]}" >"$wf_log" 2>&1 &
            ACTIVE_WF_PID=$!
            # Wait briefly for Waterfox main process to register its mapping before starting daemon.
            sleep 2
            "$DAEMON_BIN" run \
                --root-pid "$ACTIVE_WF_PID" \
                --target-mb "$TARGET_MB" \
                --purge-arenas \
                --madvise-cold \
                --interval 2 \
                --idle-secs 5 \
                >"$OUT_DIR/${cfg}-daemon.log" 2>&1 &
            ACTIVE_DAEMON_PID=$!
            ;;
    esac

    echo "  launched WF_PID=$ACTIVE_WF_PID profile=$ACTIVE_PROFILE"
    [[ -n "$ACTIVE_DAEMON_PID" ]] && echo "  launched DAEMON_PID=$ACTIVE_DAEMON_PID (target=${TARGET_MB} MiB)"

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
        record_sample "$cfg" "$target_s" "$ACTIVE_WF_PID"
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

python3 - "$SUMMARY_TSV" "$OUT_DIR/summary.json" <<'PY'
import csv, json, sys
rows = []
with open(sys.argv[1], "r") as f:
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
        })
with open(sys.argv[2], "w") as f:
    json.dump({"results": rows}, f, indent=2)
PY

echo "Saved logs and summary JSON to: $OUT_DIR"
