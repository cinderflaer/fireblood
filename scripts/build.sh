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

build_tools() {
  echo "==> Building Pure-Blood fireblood_tools -> target/fireblood-tool"
  (cd "$ROOT" && "$BLOOD" build fireblood_tools.main --release --opt 3 -o "$TARGET_DIR/fireblood-tool")
  ls -lh "$TARGET_DIR/fireblood-tool"
}

build_alloc() {
  if [[ ! -x "$TARGET_DIR/fireblood-tool" ]]; then
    build_tools
  fi
  echo "==> Building fireblood_alloc -> target/libbloodalloc.so"
  if [[ -x "$ROOT/alloc/build.sh" ]]; then
    BLOOD="$BLOOD" FIREBLOOD_TOOL="$TARGET_DIR/fireblood-tool" OUT="$TARGET_DIR/libbloodalloc.so" "$ROOT/alloc/build.sh"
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
  if [[ ! -x "$TARGET_DIR/fireblood-tool" ]]; then
    build_tools
  fi
  if [[ ! -f "$TARGET_DIR/libbloodalloc.so" ]]; then
    build_alloc
  fi
  echo "==> Embedding libbloodalloc.so + Fireblood profile/theme/logo -> daemon/assets_blob.ll (Pure Blood)"
  "$TARGET_DIR/fireblood-tool" gen-assets --root "$ROOT"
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

build_mcp() {
  echo "==> Building Pure-Blood Code-Mode MCP -> target/fireblood-mcp"
  (cd "$ROOT" && "$BLOOD" build fireblood_mcp.main --release --opt 3 -o "$TARGET_DIR/fireblood-mcp")
  if command -v strip >/dev/null 2>&1; then
    strip --strip-unneeded "$TARGET_DIR/fireblood-mcp" || true
  fi
  ls -lh "$TARGET_DIR/fireblood-mcp"
}

build_torture() {
  echo "==> Building fireblood_torture -> target/fireblood-torture"
  (cd "$ROOT" && "$BLOOD" build fireblood_torture.main --release --opt 3 -o "$TARGET_DIR/fireblood-torture")
  ls -lh "$TARGET_DIR/fireblood-torture"
}

case "$MODE" in
  tools) build_tools ;;
  alloc) build_alloc ;;
  daemon|fireblood) build_daemon ;;
  mcp) build_mcp ;;
  torture) build_torture ;;
  all)
    build_tools
    build_alloc
    build_daemon
    build_mcp
    build_torture
    ;;
  *)
    echo "usage: $0 [all|tools|alloc|fireblood|daemon|mcp|torture]" >&2
    exit 2
    ;;
esac

echo "Build complete."
