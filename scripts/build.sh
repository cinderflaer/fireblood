#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BLOOD="${BLOOD:-/home/cinder/.blood/toolchains/v0.0.24/blood}"
TARGET_DIR="$ROOT/target"
MODE="${1:-all}"

if [[ ! -x "$BLOOD" ]]; then
  echo "error: Blood v0.0.24 not found at $BLOOD" >&2
  exit 1
fi

BLOOD_VER="$("$BLOOD" --version)"
echo "Using: $BLOOD_VER"
if [[ "$BLOOD_VER" != *"0.0.24"* ]]; then
  echo "error: expected Blood 0.0.24, got: $BLOOD_VER" >&2
  exit 1
fi

export PATH="$(dirname "$BLOOD"):$PATH"
mkdir -p "$TARGET_DIR"

build_alloc() {
  echo "==> Building fireblood_alloc -> target/libbloodalloc.so"
  if [[ -x "$ROOT/alloc/build.sh" ]]; then
    BLOOD="$BLOOD" OUT="$TARGET_DIR/libbloodalloc.so" "$ROOT/alloc/build.sh"
  else
    (cd "$ROOT" && "$BLOOD" build fireblood_alloc --release --opt 3 --emit cdylib -o "$TARGET_DIR/libbloodalloc.so")
  fi
  if command -v nm >/dev/null 2>&1; then
    local bad_undef
    bad_undef="$(nm -D -u "$TARGET_DIR/libbloodalloc.so" | grep -E '[[:space:]]U[[:space:]](malloc|calloc|realloc|free)$' || true)"
    if [[ -n "$bad_undef" ]]; then
      echo "WARNING: libbloodalloc.so has undefined allocator imports:" >&2
      echo "$bad_undef" >&2
    else
      echo "OK: zero undefined malloc/calloc/realloc/free imports in libbloodalloc.so (dynamic)"
    fi
  fi
  ls -lh "$TARGET_DIR/libbloodalloc.so"
}

gen_embedded_assets() {
  if [[ ! -f "$TARGET_DIR/libbloodalloc.so" ]]; then
    build_alloc
  fi
  echo "==> Embedding libbloodalloc.so + Fireblood profile/theme/logo -> daemon/assets_blob.ll"
  python3 "$ROOT/scripts/gen_assets_ll.py"
}

build_daemon() {
  gen_embedded_assets
  echo "==> Building single-binary fireblood -> target/fireblood"
  (cd "$ROOT" && "$BLOOD" build fireblood_daemon.main --release --opt 3 -o "$TARGET_DIR/fireblood")
  if command -v strip >/dev/null 2>&1; then
    strip --strip-unneeded "$TARGET_DIR/fireblood" || true
  fi
  ln -sf fireblood "$TARGET_DIR/fireblood-d"
  ls -lh "$TARGET_DIR/fireblood" "$TARGET_DIR/fireblood-d"
}

build_torture() {
  echo "==> Building fireblood_torture -> target/fireblood-torture"
  (cd "$ROOT" && "$BLOOD" build fireblood_torture.main --release --opt 3 -o "$TARGET_DIR/fireblood-torture")
  ls -lh "$TARGET_DIR/fireblood-torture"
}

case "$MODE" in
  alloc)   build_alloc ;;
  daemon|fireblood) build_daemon ;;
  torture) build_torture ;;
  all)
    build_alloc
    build_daemon
    build_torture
    ;;
  *)
    echo "usage: $0 [all|alloc|fireblood|daemon|torture]" >&2
    exit 2
    ;;
esac

echo "Build complete."
