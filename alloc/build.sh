#!/usr/bin/env bash
set -euo pipefail

# Builds libbloodalloc.so from pure Blood v0.0.24 LLVM IR + alloc/abi_rt.ll.
# Zero .c/.h files, zero Python, zero Blood runtime (rt.ll), zero TLS, zero libc malloc imports.

ALLOC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$ALLOC_DIR/.." && pwd)"
BLOOD="${BLOOD:-/home/cinder/.blood/toolchains/v0.0.24/blood}"
OUT="${1:-${OUT:-$REPO_ROOT/target/libbloodalloc.so}}"
TOOL="${FIREBLOOD_TOOL:-$REPO_ROOT/target/fireblood-tool}"
LLVM_LINK="${LLVM_LINK:-llvm-link}"
OPT="${OPT:-opt}"
CC="${BLOOD_CC:-clang}"
STRIP="${STRIP:-strip}"

mkdir -p "$(dirname "$OUT")" "$REPO_ROOT/target"

if [[ ! -x "$TOOL" ]]; then
  echo "==> Building Pure-Blood fireblood-tool -> $TOOL"
  (cd "$REPO_ROOT" && "$BLOOD" build fireblood_tools.main --release --opt 3 -o "$TOOL")
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/fireblood-alloc-build-XXXXXX")"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

# Stage package with a minimal entry that roots all @c_fn wrappers + init/fini/hooks
# so Blood emits them into shard_0 without modifying alloc/src/.
mkdir -p "$TMP/src"
cp "$ALLOC_DIR/package.blood" "$ALLOC_DIR/abi_rt.ll" "$TMP/"
cp "$ALLOC_DIR"/src/*.blood "$TMP/src/"
rm -f "$TMP/src/alloc_tests.blood"

cat > "$TMP/src/cdylib_entry.blood" <<'EOF'
namespace fireblood_alloc

pub fn main() -> u8 {
    provide { Sys } {
        fb_init()
        let p = fb_malloc(64u64)
        let c = fb_calloc(4u64, 16u64)
        let r = fb_realloc(p, 128u64)
        let _ = fb_malloc_usable_size(r)
        let _ = fb_aligned_alloc(64u64, 128u64)
        let _ = fb_memalign(32u64, 64u64)
        let _ = fb_valloc(128u64)
        let _ = fb_posix_memalign(0u64, 64u64, 64u64)
        fb_free(c)
        fb_cfree(r)
        fb_sigusr2_handler(12i32)
        fb_atfork_prepare()
        fb_atfork_parent()
        fb_atfork_child()
        fb_fini()
    }
    0u8
}
EOF

(cd "$TMP" && "$BLOOD" build fireblood_alloc.main --release --emit ir -o "$TMP/ir_out")

SHARD="$(grep -l "@fb_malloc" "$TMP/ir_out"/*.ll | head -n 1)"
if [[ -z "$SHARD" ]]; then
  echo "error: could not locate emitted IR shard containing @fb_malloc" >&2
  exit 1
fi

"$TOOL" rewrite-alloc-ir "$SHARD" "$TMP/shard_clean.ll" "$TMP/const_stub.ll"

"$LLVM_LINK" "$TMP/shard_clean.ll" "$ALLOC_DIR/abi_rt.ll" "$TMP/const_stub.ll" -o "$TMP/linked.bc"
"$OPT" -passes='default<O3>' -mcpu=x86-64-v3 "$TMP/linked.bc" -o "$TMP/opt.bc"
"$CC" -O3 -march=x86-64-v3 -fomit-frame-pointer -ffunction-sections -fdata-sections \
    -shared -fPIC "$TMP/opt.bc" -o "$OUT" \
    -Wl,-soname,libbloodalloc.so \
    -Wl,--version-script="$ALLOC_DIR/libbloodalloc.ver" \
    -Wl,--gc-sections \
    -Wl,-O2 \
    -Wl,-init,fb_init \
    -Wl,-fini,fb_fini
"$STRIP" --strip-unneeded "$OUT"

# Hard gate: zero undefined malloc/calloc/realloc/free/pthread/__blood_ imports.
BAD="$(nm -D -u "$OUT" | grep -E '[[:space:]](U|w)[[:space:]](malloc|calloc|realloc|free|posix_memalign|aligned_alloc|memalign|valloc|__blood_.*|pthread_.*)(@|$)' || true)"
if [[ -n "$BAD" ]]; then
  echo "error: forbidden undefined imports in $OUT:" >&2
  echo "$BAD" >&2
  exit 1
fi

echo "OK: built $OUT ($(wc -c < "$OUT") bytes)"
