# Gecko 153 Integration Patches (`libfireblood_gecko`)

Unified patch queue exported from Gargoyle branch `feat/fireblood-gecko` for wiring `libfireblood_gecko` behind `MOZ_FIREBLOOD_GECKO`:

- `0001-feat-fireblood-add-MOZ_FIREBLOOD_GECKO-C-adapter-sea.patch`:
  - `third_party/fireblood_gecko/{moz.build,include/fireblood_gecko.h}`
  - `image/{FirebloodSurfaceStore.{h,cpp},SurfaceCache.{h,cpp},moz.build}`
  - `netwerk/cache2/{FirebloodSlabStore.{h,cpp},moz.build}`
  - `netwerk/protocol/http/{FirebloodFastParsers.{h,cpp},moz.build}`

## Apply

```sh
git apply patches/gecko-153/*.patch
```

Enable in `mozconfig` with `-DMOZ_FIREBLOOD_GECKO` and link `target/libfireblood_gecko.a` (or `libfireblood_gecko.so`).
