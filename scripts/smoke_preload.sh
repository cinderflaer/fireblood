#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIB="${LIB:-$ROOT/target/libbloodalloc.so}"
DAEMON="${DAEMON:-$ROOT/target/fireblood-d}"
TORTURE="${TORTURE:-$ROOT/target/fireblood-torture}"
RESULTS_DIR="$ROOT/results"
mkdir -p "$RESULTS_DIR"

if [[ ! -f "$LIB" ]]; then
  echo "error: missing $LIB (run scripts/build.sh first)" >&2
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

echo "==> [3b] LD_PRELOAD python3 100 MiB spike & RSS reclamation + SIGUSR2"
LD_PRELOAD="$LIB" FIREBLOOD_DIRTY_BUDGET_KB=256 python3 - <<'PY' | tee "$RESULTS_DIR/smoke_python_rss.json"
import gc, json, os, signal, sys, time

def read_smaps():
    vals = {"Rss": 0, "Pss": 0, "Anonymous": 0, "SwapPss": 0}
    with open("/proc/self/smaps_rollup", "r") as f:
        for line in f:
            for k in vals:
                if line.startswith(k + ":"):
                    vals[k] = int(line.split()[1])
    return vals

def can_sigusr2_self():
    has_lib = False
    with open("/proc/self/maps", "r") as f:
        for line in f:
            if "libbloodalloc.so" in line:
                has_lib = True
                break
    sigcgt = 0
    with open("/proc/self/status", "r") as f:
        for line in f:
            if line.startswith("SigCgt:"):
                sigcgt = int(line.split()[1], 16)
                break
    return has_lib, bool(sigcgt & 0x800), hex(sigcgt)

base = read_smaps()
chunks = [bytearray(1024 * 1024) for _ in range(100)]
for i, c in enumerate(chunks):
    c[0] = (i & 0xFF)
    c[4096] = 1
    c[-1] = 2
peak = read_smaps()

del chunks
gc.collect()
has_lib, catches_usr2, sigcgt_hex = can_sigusr2_self()
usr2_sent = False
if has_lib and catches_usr2:
    os.kill(os.getpid(), signal.SIGUSR2)
    usr2_sent = True
# Touch a tiny allocation to trigger deferred epoch purge if used.
probe = bytearray(4096)
probe[0] = 7
del probe
gc.collect()
time.sleep(0.1)
after = read_smaps()

spike_mib = (peak["Rss"] - base["Rss"]) / 1024.0
drop_mib = (peak["Rss"] - after["Rss"]) / 1024.0
pss_drop_mib = (peak["Pss"] - after["Pss"]) / 1024.0
result = {
    "lib_mapped": has_lib,
    "sigcgt": sigcgt_hex,
    "sigusr2_caught": catches_usr2,
    "sigusr2_sent": usr2_sent,
    "base_rss_mib": round(base["Rss"] / 1024.0, 2),
    "peak_rss_mib": round(peak["Rss"] / 1024.0, 2),
    "after_rss_mib": round(after["Rss"] / 1024.0, 2),
    "spike_rss_mib": round(spike_mib, 2),
    "reclaimed_rss_mib": round(drop_mib, 2),
    "reclaimed_pss_mib": round(pss_drop_mib, 2),
}
print(json.dumps(result, indent=2))
if not has_lib:
    print("FAIL: libbloodalloc.so not mapped in python3", file=sys.stderr)
    sys.exit(1)
if spike_mib < 80.0:
    print(f"FAIL: RSS spike too small ({spike_mib:.2f} MiB < 80 MiB)", file=sys.stderr)
    sys.exit(1)
if drop_mib < 60.0:
    print(f"FAIL: RSS drop too small ({drop_mib:.2f} MiB < 60 MiB)", file=sys.stderr)
    sys.exit(1)
PY
echo "PASS [3b]: python3 100 MiB spike & reclamation passed"

echo "==> [3c] FIREBLOOD_STATS_ON_EXIT=1 stderr check"
STATS_ERR="$(LD_PRELOAD="$LIB" FIREBLOOD_STATS_ON_EXIT=1 python3 -c "x=[bytearray(1024*1024) for _ in range(16)]; del x; print('ok')" 2>&1 >/dev/null || true)"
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
  echo "==> [3e] fireblood-d safety check (must NOT signal unpreloaded python)"
  python3 -c "import time; time.sleep(5)" &
  SAFE_PID=$!
  trap 'kill "$SAFE_PID" 2>/dev/null || true; wait "$SAFE_PID" 2>/dev/null || true' EXIT
  sleep 0.2
  "$DAEMON" --once --root-pid "$SAFE_PID" --match python3 --purge-arenas --madvise-cold || true
  if kill -0 "$SAFE_PID" 2>/dev/null; then
    echo "PASS [3e]: unpreloaded python PID $SAFE_PID stayed alive"
  else
    echo "FAIL [3e]: unpreloaded python PID $SAFE_PID died!" >&2
    exit 1
  fi
  kill "$SAFE_PID" 2>/dev/null || true
  wait "$SAFE_PID" 2>/dev/null || true
  trap - EXIT
else
  echo "SKIP [3e]: $DAEMON not built yet"
fi

echo "Stage 3 smoke ladder complete."
