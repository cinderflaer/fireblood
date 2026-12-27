#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VSECTION="${VSECTION_BIN:-$HOME/.local/bin/vsection}"
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.24/blood}"
SYSTEM_CONF="$ROOT/system.conf"

if [[ ! -f "$ROOT/target/libfireblood_gecko.a" || ! -f "$ROOT/target/libfireblood_gecko.so" ]]; then
    "$ROOT/scripts/build_gecko.sh"
fi

echo "[bench_gecko] running C-ABI link smoke test (.a and .so) inside disposable vsection ..."
if [[ ! -x "$VSECTION" ]]; then
    echo "error: vsection not found at $VSECTION" >&2
    exit 1
fi

TMP_TEST="$(mktemp -d)"
trap 'rm -rf "$TMP_TEST"' EXIT

cat >"$TMP_TEST/smoke.c" <<'EOF'
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "fireblood_gecko.h"

int main(void) {
    /* 1. URL parser */
    const char *url = "https://example.com:8443/a/b?x=1#frag";
    FbParsedUrl u;
    memset(&u, 0, sizeof(u));
    int32_t rc = fb_parse_url((const uint8_t *)url, strlen(url), &u);
    assert(rc == FB_OK);
    assert(fb_gecko_last_trap_code() == 0);
    assert(u.has_port == 1 && u.port == 8443);

    /* 2. HTTP response head parser */
    const char *http = "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello";
    FbHttpResponseHead h;
    FbHttpHeader hdrs[8];
    memset(&h, 0, sizeof(h));
    memset(hdrs, 0, sizeof(hdrs));
    rc = fb_parse_http_response_head((const uint8_t *)http, strlen(http), &h, hdrs, 8);
    assert(rc == FB_OK);
    assert(h.status_code == 200);
    assert(h.content_length == 5);
    assert(h.header_count == 1);

    /* 3. MIME parser */
    const char *mime = "text/html; charset=utf-8";
    FbParsedMime m;
    memset(&m, 0, sizeof(m));
    rc = fb_parse_mime((const uint8_t *)mime, strlen(mime), &m);
    assert(rc == FB_OK);

    /* 4. Surface cache create -> lock -> unlock -> evict -> stats -> destroy */
    uint8_t px[16 * 4];
    memset(px, 0x7f, sizeof(px));
    uint64_t sh = fb_surf_create(4, 4, 16, FB_FMT_RGBA8, px, sizeof(px));
    assert(sh != 0);
    uint64_t slen = 0;
    const uint8_t *p = fb_surf_lock_pixels(sh, &slen);
    assert(p != NULL && slen == sizeof(px));
    assert(fb_surf_unlock(sh) == FB_OK);
    FbSurfaceStats st;
    memset(&st, 0, sizeof(st));
    assert(fb_surf_stats(&st) == FB_OK);
    assert(st.total_surfaces >= 1);
    assert(fb_surf_destroy(sh) == FB_OK);

    /* 5. Cache2 slab open -> put -> get -> stats -> close -> reopen recovery -> delete -> close */
    remove("/tmp/fb_smoke.slab");
    uint64_t ch = fb_cache_open("/tmp/fb_smoke.slab", 1024 * 1024, 65536, 65536);
    assert(ch != 0);
    const char *k = "https://example.com/a";
    const char *meta = "type:text/plain";
    const char *body = "hello-slab";
    assert(fb_cache_put(ch, (const uint8_t *)k, strlen(k), (const uint8_t *)meta, strlen(meta), (const uint8_t *)body, strlen(body)) == FB_OK);
    uint8_t out[128];
    uint64_t out_len = 0, out_meta_len = 0;
    assert(fb_cache_get(ch, (const uint8_t *)k, strlen(k), out, sizeof(out), &out_len, &out_meta_len) == FB_OK);
    assert(out_len == strlen(body) && out_meta_len == strlen(meta));
    assert(memcmp(out + out_meta_len, body, strlen(body)) == 0);
    FbCacheStats cs;
    memset(&cs, 0, sizeof(cs));
    assert(fb_cache_stats(ch, &cs) == FB_OK);
    assert(cs.live_entries == 1 && cs.hits == 1);
    assert(fb_cache_close(ch) == FB_OK);

    /* Reopen and verify crash-safe linear recovery */
    ch = fb_cache_open("/tmp/fb_smoke.slab", 1024 * 1024, 65536, 65536);
    assert(ch != 0);
    memset(&cs, 0, sizeof(cs));
    assert(fb_cache_stats(ch, &cs) == FB_OK);
    assert(cs.live_entries == 1);
    out_len = 0;
    out_meta_len = 0;
    assert(fb_cache_get(ch, (const uint8_t *)k, strlen(k), out, sizeof(out), &out_len, &out_meta_len) == FB_OK);
    assert(out_len == strlen(body) && memcmp(out + out_meta_len, body, strlen(body)) == 0);
    assert(fb_cache_delete(ch, (const uint8_t *)k, strlen(k)) == FB_OK);
    assert(fb_cache_close(ch) == FB_OK);

    /* Reopen after delete and verify tombstone persisted */
    ch = fb_cache_open("/tmp/fb_smoke.slab", 1024 * 1024, 65536, 65536);
    assert(ch != 0);
    memset(&cs, 0, sizeof(cs));
    assert(fb_cache_stats(ch, &cs) == FB_OK);
    assert(cs.live_entries == 0);
    assert(fb_cache_get(ch, (const uint8_t *)k, strlen(k), out, sizeof(out), &out_len, &out_meta_len) == FB_ERR_NOT_FOUND);
    assert(fb_cache_close(ch) == FB_OK);
    remove("/tmp/fb_smoke.slab");

    /* 6. DNS cache put -> fresh -> grace -> expired -> O(1) wake epoch -> stall detector */
    const char *host = "Example.COM";
    const uint8_t ip4[4] = {93, 184, 216, 34};
    assert(fb_dns_put((const uint8_t *)host, strlen(host), 0, ip4, 4, 0, 1000, 5000, 3000) == FB_OK);
    FbDnsResult dr;
    memset(&dr, 0, sizeof(dr));
    assert(fb_dns_lookup((const uint8_t *)"example.com", 11, 2000, &dr) == FB_DNS_FRESH);
    assert(dr.addr_len == 4 && dr.ttl_remaining_ms == 4000);
    assert(fb_dns_lookup((const uint8_t *)"example.com", 11, 7000, &dr) == FB_DNS_STALE_GRACE);
    assert(fb_dns_lookup((const uint8_t *)"example.com", 11, 10000, &dr) == FB_DNS_EXPIRED);
    uint64_t ep = fb_dns_bump_epoch();
    assert(ep >= 2);
    assert(fb_dns_lookup((const uint8_t *)"example.com", 11, 2000, &dr) == FB_DNS_MISS);
    assert(fb_dns_record_probe(3000, 2500) == 0);
    assert(fb_dns_record_probe(3000, 2500) == 0);
    assert(fb_dns_record_probe(3000, 2500) == 1);
    assert(fb_dns_record_probe(50, 2500) == 0);
    FbDnsStats ds;
    memset(&ds, 0, sizeof(ds));
    assert(fb_dns_stats(&ds) == FB_OK && ds.stall_alerts >= 1);
    fb_dns_clear();

    printf("smoke ok\n");
    return 0;
}
EOF

cp "$ROOT/include/fireblood_gecko.h" "$TMP_TEST/"
cp "$ROOT/target/libfireblood_gecko.a" "$TMP_TEST/"
cp "$ROOT/target/libfireblood_gecko.so" "$TMP_TEST/"

"$VSECTION" run -c "$SYSTEM_CONF" --copy "$TMP_TEST" --no-net -- sh -c '
    set -eu
    if [ -f /work/smoke.c ]; then
        cd /work
    else
        cd /work/*
    fi
    clang -std=c11 -O2 -Wall -Wextra -I. smoke.c libfireblood_gecko.a -pthread -ldl -lm -o smoke_static
    ./smoke_static
    clang -std=c11 -O2 -Wall -Wextra -I. smoke.c -L. -Wl,-rpath,"$(pwd)" -lfireblood_gecko -pthread -ldl -lm -o smoke_shared
    ./smoke_shared
'

echo "[bench_gecko] running Pure-Blood benchmark & torture suite ..."
if [[ -f "$ROOT/gecko/bench/package.blood" ]]; then
    (cd "$ROOT" && "$BLOOD" run fireblood_gecko_bench.main --release)
else
    echo "[bench_gecko] gecko/bench not present yet; skipping benchmark binary"
fi
