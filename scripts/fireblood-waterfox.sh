#!/usr/bin/env bash
# Drop-in Fireblood launcher for Waterfox.
# Leaves existing user profiles untouched unless --profile + (--apply-prefs | --apply-theme) is passed.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"

WATERFOX_BIN="${WATERFOX_BIN:-/run/current-system/sw/bin/waterfox}"
ALLOC_SO="${FIREBLOOD_ALLOC_SO:-$ROOT_DIR/target/libbloodalloc.so}"
DAEMON_BIN="${FIREBLOOD_DAEMON_BIN:-$ROOT_DIR/target/fireblood-d}"
USER_JS="${FIREBLOOD_USER_JS:-$ROOT_DIR/profiles/fireblood-user.js}"
CHROME_DIR="${FIREBLOOD_CHROME_DIR:-$ROOT_DIR/profiles/chrome}"

TARGET_MB="${FIREBLOOD_TARGET_MB:-950}"
INTERVAL_SECS="${FIREBLOOD_INTERVAL_SECS:-2}"
IDLE_SECS="${FIREBLOOD_IDLE_SECS:-8}"
COOLDOWN_SECS="${FIREBLOOD_COOLDOWN_SECS:-15}"
ENABLE_DAEMON=1
APPLY_PREFS=0
APPLY_THEME=0
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-daemon) ENABLE_DAEMON=0; shift ;;
    --target-mb) TARGET_MB="$2"; shift 2 ;;
    --interval) INTERVAL_SECS="$2"; shift 2 ;;
    --idle-secs) IDLE_SECS="$2"; shift 2 ;;
    --cooldown-secs) COOLDOWN_SECS="$2"; shift 2 ;;
    --apply-prefs) APPLY_PREFS=1; shift ;;
    --apply-theme) APPLY_THEME=1; shift ;;
    --) shift; EXTRA_ARGS+=("$@"); break ;;
    *) EXTRA_ARGS+=("$1"); shift ;;
  esac
done

if [[ ! -x "$WATERFOX_BIN" ]]; then
  echo "fireblood-waterfox: waterfox binary not found: $WATERFOX_BIN" >&2
  exit 1
fi
if [[ ! -r "$ALLOC_SO" ]]; then
  echo "fireblood-waterfox: libbloodalloc.so not found: $ALLOC_SO" >&2
  exit 1
fi

if [[ "$APPLY_PREFS" -eq 1 || "$APPLY_THEME" -eq 1 ]]; then
  # Only mutate an explicit --profile dir (never guess or touch ~/.waterfox).
  PROFILE_DIR=""
  for ((i = 0; i < ${#EXTRA_ARGS[@]}; i++)); do
    if [[ "${EXTRA_ARGS[$i]}" == "--profile" && $((i + 1)) -lt ${#EXTRA_ARGS[@]} ]]; then
      PROFILE_DIR="${EXTRA_ARGS[$((i + 1))]}"
      break
    fi
  done
  if [[ -z "$PROFILE_DIR" ]]; then
    echo "fireblood-waterfox: --apply-prefs/--apply-theme requires explicit --profile <dir>" >&2
    exit 2
  fi
  mkdir -p "$PROFILE_DIR"
  if [[ "$APPLY_PREFS" -eq 1 && -f "$USER_JS" ]]; then
    cp -f "$USER_JS" "$PROFILE_DIR/user.js"
  fi
  if [[ -d "$CHROME_DIR" ]]; then
    mkdir -p "$PROFILE_DIR/chrome"
    if [[ -f "$CHROME_DIR/userChrome.css" ]]; then
      cp -f "$CHROME_DIR/userChrome.css" "$PROFILE_DIR/chrome/userChrome.css"
    fi
    if [[ -f "$CHROME_DIR/userContent.css" ]]; then
      cp -f "$CHROME_DIR/userContent.css" "$PROFILE_DIR/chrome/userContent.css"
    fi
    if [[ -f "$CHROME_DIR/fireblood-logo.svg" ]]; then
      cp -f "$CHROME_DIR/fireblood-logo.svg" "$PROFILE_DIR/chrome/fireblood-logo.svg"
    fi
  fi
fi

WF_PID=""
DAEMON_PID=""
cleanup() {
  if [[ -n "$DAEMON_PID" ]]; then
    kill "$DAEMON_PID" 2>/dev/null || true
    wait "$DAEMON_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

FIREBLOOD_MOZ_DIRTY_MODIFIER="${FIREBLOOD_MOZ_DIRTY_MODIFIER:--4}" \
FIREBLOOD_SIGUSR2_ADVISE="${FIREBLOOD_SIGUSR2_ADVISE:-pageout}" \
LD_PRELOAD="${ALLOC_SO}${LD_PRELOAD:+:$LD_PRELOAD}" \
  "$WATERFOX_BIN" "${EXTRA_ARGS[@]}" &
WF_PID=$!

if [[ "$ENABLE_DAEMON" -eq 1 && -x "$DAEMON_BIN" ]]; then
  "$DAEMON_BIN" run \
    --root-pid "$WF_PID" \
    --interval "$INTERVAL_SECS" \
    --idle-secs "$IDLE_SECS" \
    --cooldown-secs "$COOLDOWN_SECS" \
    --target-mb "$TARGET_MB" \
    --purge-arenas \
    --madvise-cold &
  DAEMON_PID=$!
fi

wait "$WF_PID"
