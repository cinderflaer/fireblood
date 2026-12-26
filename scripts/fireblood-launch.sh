#!/usr/bin/env bash
# Drop-in Fireblood browser launcher.
# Leaves existing user profiles untouched unless --profile + (--apply-prefs | --apply-theme) is passed.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"

BROWSER_BIN="${FIREBLOOD_BROWSER_BIN:-/run/current-system/sw/lib/fireblood-runtime/bin/fireblood-browser}"
ALLOC_SO="${FIREBLOOD_ALLOC_SO:-$ROOT_DIR/target/libbloodalloc.so}"
DAEMON_BIN="${FIREBLOOD_DAEMON_BIN:-$ROOT_DIR/target/fireblood-d}"
USER_JS="${FIREBLOOD_USER_JS:-$ROOT_DIR/profiles/fireblood-user.js}"
CHROME_DIR="${FIREBLOOD_CHROME_DIR:-$ROOT_DIR/profiles/chrome}"

TARGET_MB="${FIREBLOOD_TARGET_MB:-500}"
INTERVAL_SECS="${FIREBLOOD_INTERVAL_SECS:-2}"
IDLE_SECS="${FIREBLOOD_IDLE_SECS:-8}"
GRACE_SECS="${FIREBLOOD_GRACE_SECS:-15}"
COOLDOWN_SECS="${FIREBLOOD_COOLDOWN_SECS:-6}"
ARM_WAIT_SECS="${FIREBLOOD_ARM_WAIT_SECS:-2}"
REAP_PARENT=1
ENABLE_DAEMON=1
APPLY_PREFS=0
APPLY_THEME=0
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-daemon) ENABLE_DAEMON=0; shift ;;
    --no-reap-parent) REAP_PARENT=0; shift ;;
    --reap-parent) REAP_PARENT=1; shift ;;
    --target-mb) TARGET_MB="$2"; shift 2 ;;
    --interval) INTERVAL_SECS="$2"; shift 2 ;;
    --idle-secs) IDLE_SECS="$2"; shift 2 ;;
    --grace-secs) GRACE_SECS="$2"; shift 2 ;;
    --cooldown-secs) COOLDOWN_SECS="$2"; shift 2 ;;
    --arm-wait-secs) ARM_WAIT_SECS="$2"; shift 2 ;;
    --apply-prefs) APPLY_PREFS=1; shift ;;
    --apply-theme) APPLY_THEME=1; shift ;;
    --) shift; EXTRA_ARGS+=("$@"); break ;;
    *) EXTRA_ARGS+=("$1"); shift ;;
  esac
done

if [[ ! -x "$BROWSER_BIN" ]]; then
  echo "fireblood-launch: browser binary not found: $BROWSER_BIN" >&2
  exit 1
fi
if [[ ! -r "$ALLOC_SO" ]]; then
  echo "fireblood-launch: libbloodalloc.so not found: $ALLOC_SO" >&2
  exit 1
fi

if [[ "$APPLY_PREFS" -eq 1 || "$APPLY_THEME" -eq 1 ]]; then
  # Only mutate an explicit --profile dir (never guess or touch default profiles).
  PROFILE_DIR=""
  for ((i = 0; i < ${#EXTRA_ARGS[@]}; i++)); do
    if [[ "${EXTRA_ARGS[$i]}" == "--profile" && $((i + 1)) -lt ${#EXTRA_ARGS[@]} ]]; then
      PROFILE_DIR="${EXTRA_ARGS[$((i + 1))]}"
      break
    fi
  done
  if [[ -z "$PROFILE_DIR" ]]; then
    echo "fireblood-launch: --apply-prefs/--apply-theme requires explicit --profile <dir>" >&2
    exit 2
  fi
  mkdir -p "$PROFILE_DIR"
  if [[ "$APPLY_PREFS" -eq 1 && -f "$USER_JS" ]]; then
    cp -f "$USER_JS" "$PROFILE_DIR/user.js"
  fi
  if [[ -d "$CHROME_DIR" ]]; then
    mkdir -p "$PROFILE_DIR/chrome"
    for asset in userChrome.css userContent.css fireblood-logo.svg; do
      if [[ -f "$CHROME_DIR/$asset" ]]; then
        cp -f "$CHROME_DIR/$asset" "$PROFILE_DIR/chrome/$asset"
      fi
    done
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

FIREBLOOD_MOZ_DIRTY_MODIFIER="${FIREBLOOD_MOZ_DIRTY_MODIFIER:--6}" \
FIREBLOOD_SIGUSR2_ADVISE="${FIREBLOOD_SIGUSR2_ADVISE:-smart-pageout}" \
LD_PRELOAD="${ALLOC_SO}${LD_PRELOAD:+:$LD_PRELOAD}" \
  "$BROWSER_BIN" "${EXTRA_ARGS[@]}" &
WF_PID=$!

if [[ "$ENABLE_DAEMON" -eq 1 && -x "$DAEMON_BIN" ]]; then
  DAEMON_ARGS=(
    run
    --root-pid "$WF_PID"
    --interval "$INTERVAL_SECS"
    --idle-secs "$IDLE_SECS"
    --grace-secs "$GRACE_SECS"
    --cooldown-secs "$COOLDOWN_SECS"
    --arm-wait-secs "$ARM_WAIT_SECS"
    --target-mb "$TARGET_MB"
    --purge-arenas
    --madvise-cold
  )
  if [[ "$REAP_PARENT" -eq 1 ]]; then
    DAEMON_ARGS+=(--reap-parent)
  fi
  "$DAEMON_BIN" "${DAEMON_ARGS[@]}" &
  DAEMON_PID=$!
fi

wait "$WF_PID"
