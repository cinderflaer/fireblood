# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately via [GitHub Security Advisories](https://github.com/cinderflaer/Fireblood/security/advisories/new). Do not open public issues for undisclosed vulnerabilities.

Include:
- Affected component and commit or release version
- Minimal steps or input to reproduce
- Expected vs. actual impact

## Native, FFI, and Process Execution Boundaries

Fireblood minimizes unsafe code and shell usage, with the following essential native boundaries:

- **Memory Allocator (`alloc/`):** `LD_PRELOAD` slab allocator exposing C symbols (`mmap`, `munmap`, `madvise`, `sigaction`, `pthread_atfork`, `dlsym`, `fb_*`) with a small LLVM IR ABI shim (`abi_rt.ll`).
- **Gecko C-ABI (`gecko/cabi/`, `gecko/surface_cache/`, `gecko/cache2_slab/`):** Exposes `fb_*` symbols over memory-mapped surface and disk cache slabs for Gecko integration (`cabi_rt.ll`).
- **Browser Launcher & Daemon (`daemon/`, `win/`):** Directly spawns the browser binary and `fireblood-tool` via explicit argv arrays (`fork`/`execvp` on Linux, `CreateProcessA` on Windows) and uses `pidfd_open`/`process_madvise` for memory management.
- **CLI & Packaging Tools (`tools/`):** Builds runtime assets, runs C-ABI smoke tests inside disposable `vsection` sandboxes, and uses `std.crypto.Sha256` solely for non-cryptographic public asset build digests and release checksum verification.
- **Native Messaging Downloader Host (`daemon/src/dl_host.blood`):** Handles browser native messaging requests for the bundled downloader extension.

## Supported Versions

Security fixes apply to the latest tagged release and `main`.
