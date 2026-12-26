# Waterblood

Pure Blood (`v0.0.24`) low-RAM toolkit for Waterfox (Gecko/Fission) on Linux `x86_64`.

## Components
- `alloc/` — `libbloodalloc.so` (`LD_PRELOAD` allocator targeting tight small-class fragmentation and aggressive `MADV_DONTNEED` reclamation)
- `daemon/` — `waterblood-d` (process tree monitor, idle detector, safe `SIGUSR2` arena purge, `process_madvise` coordinator)
- `tests/torture/` — standalone multithreaded & `fork()` allocator torture test
- `scripts/` — build, `LD_PRELOAD` smoke ladder, and side-by-side Waterfox benchmark harness

## Toolchain
Pinned to Blood `v0.0.24` (without changing `~/.blood/default`):

```sh
export BLOOD="$HOME/.blood/toolchains/v0.0.24/blood"
export PATH="$HOME/.blood/toolchains/v0.0.24:$PATH"
```
