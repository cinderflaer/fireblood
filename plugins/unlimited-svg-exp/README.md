# Octopus Vectorize — 100% Pure-Blood Experimental Plugin

Zero-Python, zero-C WebExtension + loopback daemon that replaces raster **logos, icons, and buttons** with millisecond cubic-Bézier SVGs generated in-process by `gecko/img/src/vectorize.blood` while keeping photographic images untouched.

> Strictly isolated on branch `exp/unlimited-svg-vectorize` (never merged to `main`).

## Run the Pure-Blood Daemon
```bash
fireblood-tool vectorize-serve --port 11439
```
Endpoints (loopback `127.0.0.1` only, CORS enabled, in-memory SHA-256 cache):
- `GET /health` — daemon status & hit/vectorized/skipped counts
- `POST /vectorize` — accepts raw image bytes (PNG/WebP/JPEG/GIF/BMP/ICO) **or** JSON `{"id":"...","data_url":"data:image/...;base64,..."}`
- `GET|POST /__shutdown` — graceful stop

## One-shot CLI & Renderer Flag
```bash
fireblood-tool vectorize logo.png logo.svg
fireblood-tool render page.html out.png --auto-vectorize-graphics --verbose
```

## Load the Extension
Load `plugins/unlimited-svg-exp/manifest.json` as a temporary add-on in Octopus/Firefox (`about:debugging`). The toolbar badge shows how many logos were vectorized on the active tab; click it for live stats and a per-tab ON/OFF toggle.
