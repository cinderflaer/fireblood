#!/usr/bin/env bash
set -euo pipefail

# Builds libbloodalloc.so from pure Blood v0.0.24 LLVM IR + alloc/abi_rt.ll.
# Zero .c/.h files, zero Blood runtime (rt.ll), zero TLS, zero libc malloc imports.

ALLOC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$ALLOC_DIR/.." && pwd)"
BLOOD="${BLOOD:-/home/cinder/.blood/toolchains/v0.0.24/blood}"
OUT="${1:-${OUT:-$REPO_ROOT/target/libbloodalloc.so}}"
LLVM_LINK="${LLVM_LINK:-llvm-link}"
OPT="${OPT:-opt}"
CC="${BLOOD_CC:-clang}"
STRIP="${STRIP:-strip}"

mkdir -p "$(dirname "$OUT")"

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

python3 - "$SHARD" "$TMP/shard_clean.ll" "$TMP/const_stub.ll" <<'PY'
import re, sys

src = open(sys.argv[1]).read()
exports = {
    "fb_malloc": "malloc",
    "fb_calloc": "calloc",
    "fb_realloc": "realloc",
    "fb_free": "free",
    "fb_posix_memalign": "posix_memalign",
    "fb_aligned_alloc": "aligned_alloc",
    "fb_memalign": "memalign",
    "fb_valloc": "valloc",
    "fb_malloc_usable_size": "malloc_usable_size",
    "fb_cfree": "cfree",
}

for old, new in exports.items():
    src, count = re.subn(rf'(define )hidden (ccc [^@]+ )@{old}\b', rf'\1\2@{new}', src)
    if count != 1:
        raise SystemExit(f"error: expected 1 definition of @{old}, found {count}")

traps = sorted(set(re.findall(r'@(__blood_trap_[A-Za-z0-9_]+)\b', src)))
drops = sorted(set(re.findall(r'@(__blood_drop_t_Str_[A-Za-z0-9_]+)\b', src)))

lines = []
for line in src.splitlines():
    m = re.match(r'^declare .* @([A-Za-z0-9_.$]+)\(', line)
    if m and m.group(1) in exports.values():
        continue
    if re.match(r'^@\.fn_[0-9a-f]+ = external hidden constant i8$', line):
        continue
    if re.match(r'^@\.site_\.fn_[0-9a-f_]+ = ', line):
        continue
    line = re.sub(
        r'call void @__blood_trap_([A-Za-z0-9_]+)\(ptr @\.site_[^)]*\)',
        r'call void @__blood_trap_\1(ptr null)',
        line,
    )
    line = re.sub(
        r'call void @__blood_trap_overflow_among\(ptr @\.site_[^,]*,',
        r'call void @__blood_trap_overflow_among(ptr null,',
        line,
    )
    lines.append(line)

open(sys.argv[2], "w").write("\n".join(lines) + "\n")

stub = [
    'target datalayout = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-f80:128-n8:16:32:64-S128"',
    'target triple = "x86_64-unknown-linux-gnu"',
    'declare void @llvm.trap() cold noreturn nounwind',
]
for t in traps:
    if t.endswith("overflow_among"):
        stub.append(
            f'define hidden void @{t}(ptr %p, i32 %k) cold noreturn nounwind '
            '{ call void @llvm.trap() unreachable }'
        )
    else:
        stub.append(
            f'define hidden void @{t}(ptr %p) cold noreturn nounwind '
            '{ call void @llvm.trap() unreachable }'
        )
for d in drops:
    # Static/inline string literals only; never call libc free().
    stub.append(f'define hidden void @{d}(ptr %p) alwaysinline nounwind {{ ret void }}')

open(sys.argv[3], "w").write("\n".join(stub) + "\n")
PY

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
