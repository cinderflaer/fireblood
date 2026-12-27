#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIB="${LIB:-$ROOT/target/libbloodalloc.so}"
TOOL="${TOOL:-$ROOT/target/fireblood-tool}"
DAEMON="${DAEMON:-$ROOT/target/fireblood-d}"
TORTURE="${TORTURE:-$ROOT/target/fireblood-torture}"
RESULTS_DIR="$ROOT/results"
mkdir -p "$RESULTS_DIR"

if [[ ! -f "$LIB" ]]; then
  echo "error: missing $LIB (run scripts/build.sh first)" >&2
  exit 1
fi
if [[ ! -x "$TOOL" ]]; then
  echo "error: missing $TOOL (run scripts/build.sh first)" >&2
  exit 1
fi

LS_BIN="$(command -v ls)"
echo "==> [3a] LD_PRELOAD $LS_BIN smoke"
LS_OUT="$(LD_PRELOAD="$LIB" "$LS_BIN" -la "$ROOT")"
if [[ -z "$LS_OUT" ]]; then
  echo "FAIL: ls produced empty output" >&2
  exit 1
fi
echo "PASS [3a]: $LS_BIN exited 0 ($(echo "$LS_OUT" | wc -l) lines)"

echo "==> [3b] LD_PRELOAD Pure-Blood 100 MiB spike & RSS reclamation + SIGUSR2"
LD_PRELOAD="$LIB" FIREBLOOD_DIRTY_BUDGET_KB=256 "$TOOL" smoke-spike --mb 100 | tee "$RESULTS_DIR/smoke_blood_rss.json"
echo "PASS [3b]: Pure-Blood 100 MiB spike & reclamation passed"

echo "==> [3c] FIREBLOOD_STATS_ON_EXIT=1 stderr check"
STATS_ERR="$(LD_PRELOAD="$LIB" FIREBLOOD_STATS_ON_EXIT=1 "$TOOL" smoke-stats --mb 16 2>&1 >/dev/null || true)"
echo "$STATS_ERR"
if [[ -z "$STATS_ERR" ]]; then
  echo "WARNING: FIREBLOOD_STATS_ON_EXIT=1 produced no stderr output" >&2
fi

if [[ -x "$TORTURE" ]]; then
  echo "==> [3d] LD_PRELOAD fireblood-torture (16 threads + fork)"
  LD_PRELOAD="$LIB" "$TORTURE"
  echo "PASS [3d]: fireblood-torture exited 0 under LD_PRELOAD"
else
  echo "SKIP [3d]: $TORTURE not built yet"
fi

if [[ -x "$DAEMON" ]]; then
  echo "==> [3e] fireblood-d safety check (must NOT signal unpreloaded sleep)"
  sleep 5 &
  SAFE_PID=$!
  trap 'kill "$SAFE_PID" 2>/dev/null || true; wait "$SAFE_PID" 2>/dev/null || true' EXIT
  sleep 0.2
  "$DAEMON" --once --root-pid "$SAFE_PID" --match sleep --purge-arenas --madvise-cold || true
  if kill -0 "$SAFE_PID" 2>/dev/null; then
    echo "PASS [3e]: unpreloaded sleep PID $SAFE_PID stayed alive"
  else
    echo "FAIL [3e]: unpreloaded sleep PID $SAFE_PID died!" >&2
    exit 1
  fi
  kill "$SAFE_PID" 2>/dev/null || true
  wait "$SAFE_PID" 2>/dev/null || true
  trap - EXIT
else
  echo "SKIP [3e]: $DAEMON not built yet"
fi

echo "Stage 3 smoke ladder complete."
