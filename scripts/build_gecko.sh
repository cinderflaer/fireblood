#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.25/blood}"
RT_PREFIX="fb_gecko"

if [[ ! -x "$BLOOD" ]]; then
    echo "error: blood toolchain not found at $BLOOD" >&2
    exit 1
fi

mkdir -p "$ROOT/target" "$ROOT/include"

echo "[build_gecko] building libfireblood_gecko.a ..."
(cd "$ROOT" && "$BLOOD" build fireblood_gecko_cabi.cabi_parse_url \
    --release --opt 3 \
    --emit staticlib \
    --rt-prefix "$RT_PREFIX" \
    --emit-header "$ROOT/include/fireblood_gecko_gen.h" \
    -o "$ROOT/target/libfireblood_gecko.a")

echo "[build_gecko] building libfireblood_gecko.so ..."
(cd "$ROOT" && "$BLOOD" build fireblood_gecko_cabi.cabi_parse_url \
    --release --opt 3 \
    --emit cdylib \
    --rt-prefix "$RT_PREFIX" \
    -o "$ROOT/target/libfireblood_gecko.so")

echo "[build_gecko] verifying undefined runtime symbols ..."
if command -v nm >/dev/null 2>&1; then
    UNDEF_BLOOD="$(nm -D -u "$ROOT/target/libfireblood_gecko.so" | grep -E '__blood_|^ *U blood_' || true)"
    if [[ -n "$UNDEF_BLOOD" ]]; then
        echo "error: unexpected undefined blood runtime symbols:" >&2
        echo "$UNDEF_BLOOD" >&2
        exit 1
    fi
    echo "[build_gecko] nm -D -u check passed (0 undefined __blood_* symbols)"
fi

echo "[build_gecko] outputs:"
ls -lh "$ROOT/target/libfireblood_gecko.a" "$ROOT/target/libfireblood_gecko.so" "$ROOT/include/fireblood_gecko.h" "$ROOT/include/fireblood_gecko_gen.h"
