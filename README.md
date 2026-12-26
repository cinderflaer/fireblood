# Fireblood

Pure Blood (`v0.0.24`) low-RAM toolkit for Waterfox (Gecko/Fission) on Linux `x86_64`.

## Components
- `alloc/` (`fireblood_alloc`) — `target/libbloodalloc.so` (`LD_PRELOAD` allocator targeting tight small-class fragmentation and aggressive `MADV_DONTNEED` reclamation)
- `daemon/` (`fireblood_daemon`) — `target/fireblood-d` (process tree monitor, idle detector, safe `SIGUSR2` arena purge, `process_madvise` coordinator)
- `tests/torture/` (`fireblood_torture`) — standalone multithreaded & `fork()` allocator torture test
- `scripts/` — `build.sh`, `smoke_preload.sh`, and `bench_waterfox.sh`

## Toolchain
Pinned to Blood `v0.0.24` (without changing `~/.blood/default`):

```sh
export BLOOD="$HOME/.blood/toolchains/v0.0.24/blood"
export PATH="$HOME/.blood/toolchains/v0.0.24:$PATH"
```

## Build & Verify
```sh
./scripts/build.sh
./scripts/smoke_preload.sh
./scripts/bench_waterfox.sh
```
