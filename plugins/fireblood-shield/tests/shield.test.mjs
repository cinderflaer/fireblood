import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Shield = require(path.join(__dirname, "../shared/engine.js"));
const CORE_PATH = path.join(__dirname, "../rules/shield-core.json");

const coreRaw = fs.readFileSync(CORE_PATH);
const corePack = JSON.parse(coreRaw.toString("utf8"));
const coreEngine = Shield.buildEngine(corePack);
const defaultSettings = Shield.normalizeSettings(Shield.DEFAULT_SETTINGS);

test("shield-core.json stays within size budget and has all 16 lists", () => {
  assert.ok(coreRaw.byteLength <= 950 * 1024, `expected <= 950 KiB, got ${coreRaw.byteLength}`);
  assert.equal(Shield.FILTER_LISTS.length, 16);
  assert.equal(corePack.lists.length, 16);
  assert.ok(coreEngine.stats.totalDomains >= 25000, `expected >= 25000 domains, got ${coreEngine.stats.totalDomains}`);
  assert.ok(coreEngine.stats.totalPatterns >= 100, `expected >= 100 patterns, got ${coreEngine.stats.totalPatterns}`);
  assert.ok(coreEngine.stats.totalCosmetic >= 100, `expected >= 100 cosmetic rules, got ${coreEngine.stats.totalCosmetic}`);
  assert.equal(coreEngine.stats.listsLoaded, 16);
});

test("blocks known ad, tracker, YouTube, and Spotify requests", () => {
  const cases = [
    { url: "https://doubleclick.net/gampad/ads?id=1", host: "doubleclick.net", initiatorHost: "news.example", type: "xmlhttprequest" },
    { url: "https://googlesyndication.com/pagead/js/adsbygoogle.js", host: "googlesyndication.com", initiatorHost: "news.example", type: "script" },
    { url: "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", host: "pagead2.googlesyndication.com", initiatorHost: "news.example", type: "script" },
    { url: "https://www.google-analytics.com/analytics.js", host: "www.google-analytics.com", initiatorHost: "news.example", type: "script" },
    { url: "https://connect.facebook.net/en_US/fbevents.js", host: "connect.facebook.net", initiatorHost: "shop.example", type: "script" },
    { url: "https://ads.tiktok.com/i18n/pixel/events.js", host: "ads.tiktok.com", initiatorHost: "shop.example", type: "script" },
    { url: "https://analytics.twitter.com/i/adsct", host: "analytics.twitter.com", initiatorHost: "shop.example", type: "image" },
    { url: "https://www.youtube.com/api/stats/ads?adformat=1", host: "www.youtube.com", initiatorHost: "www.youtube.com", type: "xmlhttprequest" },
    { url: "https://www.youtube.com/youtubei/v1/player/ad_break?key=abc", host: "www.youtube.com", initiatorHost: "www.youtube.com", type: "xmlhttprequest" },
    { url: "https://spclient.wg.spotify.com/ad-logic/state/config", host: "spclient.wg.spotify.com", initiatorHost: "open.spotify.com", type: "xmlhttprequest" },
  ];

  for (const req of cases) {
    const res = Shield.matchRequest(coreEngine, { ...req, isThirdParty: req.host !== req.initiatorHost }, defaultSettings);
    assert.equal(res.action, "block", `expected block for ${req.url}, got ${JSON.stringify(res)}`);
    assert.ok(["ads", "trackers", "malware", "annoyances"].includes(res.category));
    assert.ok(res.rule.length > 0);
  }
});

test("rejects spoofed lookalike domains and keeps normal browsing unblocked", () => {
  const safe = [
    { url: "https://notdoubleclick.net/app.js", host: "notdoubleclick.net", initiatorHost: "notdoubleclick.net", type: "script", isThirdParty: false },
    { url: "https://evil-google-analytics.com.example.org/ok.js", host: "evil-google-analytics.com.example.org", initiatorHost: "example.org", type: "script", isThirdParty: false },
    { url: "https://github.com/torvalds/linux", host: "github.com", initiatorHost: "github.com", type: "main_frame", isThirdParty: false },
    { url: "https://www.wikipedia.org/wiki/Main_Page", host: "www.wikipedia.org", initiatorHost: "www.wikipedia.org", type: "main_frame", isThirdParty: false },
    { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", host: "www.youtube.com", initiatorHost: "www.youtube.com", type: "main_frame", isThirdParty: false },
    { url: "https://open.spotify.com/track/12345", host: "open.spotify.com", initiatorHost: "open.spotify.com", type: "main_frame", isThirdParty: false },
  ];

  for (const req of safe) {
    const res = Shield.matchRequest(coreEngine, req, defaultSettings);
    assert.notEqual(res.action, "block", `unexpected block for ${req.url}: ${JSON.stringify(res)}`);
  }
});

test("skips non-http/https schemes", () => {
  for (const url of ["about:blank", "chrome://browser/content/browser.xhtml", "moz-extension://abc/popup.html", "data:text/html,hi"]) {
    const res = Shield.matchRequest(coreEngine, { url, host: "", initiatorHost: "", type: "other" }, defaultSettings);
    assert.equal(res.action, "none");
  }
});

test("@@ unbreak rules override domain and pattern blocks", () => {
  const customEngine = Shield.buildEngine(
    {
      domains: { ads: ["blocked.example.com", "pat.example.com"] },
      allowDomains: ["blocked.example.com"],
      patterns: [{ p: "/adserver/", cat: "ads" }],
    },
    "@@||pat.example.com/adserver/safe.js"
  );

  const domRes = Shield.matchRequest(
    customEngine,
    { url: "https://sub.blocked.example.com/x.js", host: "sub.blocked.example.com", initiatorHost: "site.org", type: "script", isThirdParty: true },
    defaultSettings
  );
  assert.equal(domRes.action, "allow");
  assert.equal(domRes.rule, "@@||blocked.example.com^");

  const patRes = Shield.matchRequest(
    customEngine,
    { url: "https://pat.example.com/adserver/safe.js", host: "pat.example.com", initiatorHost: "site.org", type: "script", isThirdParty: true },
    defaultSettings
  );
  assert.equal(patRes.action, "allow");
});

test("main_frame only blocks malware category", () => {
  const eng = Shield.buildEngine({
    domains: {
      ads: ["adsite.example"],
      trackers: ["tracksite.example"],
      malware: ["badware.example"],
    },
  });

  assert.equal(
    Shield.matchRequest(eng, { url: "https://adsite.example/", host: "adsite.example", initiatorHost: "adsite.example", type: "main_frame" }, defaultSettings).action,
    "none"
  );
  assert.equal(
    Shield.matchRequest(eng, { url: "https://tracksite.example/", host: "tracksite.example", initiatorHost: "tracksite.example", type: "main_frame" }, defaultSettings).action,
    "none"
  );
  const mal = Shield.matchRequest(eng, { url: "https://badware.example/", host: "badware.example", initiatorHost: "badware.example", type: "main_frame" }, defaultSettings);
  assert.equal(mal.action, "block");
  assert.equal(mal.category, "malware");
});

test("respects per-site allowlist and global disabled toggle", () => {
  const siteAllowed = Shield.normalizeSettings({ allowlistDomains: ["Example.COM"] });
  const r1 = Shield.matchRequest(
    coreEngine,
    { url: "https://doubleclick.net/a.js", host: "doubleclick.net", initiatorHost: "www.example.com", type: "script", isThirdParty: true },
    siteAllowed
  );
  assert.equal(r1.action, "allow");
  assert.equal(r1.rule, "site-allowlist");

  const disabled = Shield.normalizeSettings({ enabled: false });
  const r2 = Shield.matchRequest(
    coreEngine,
    { url: "https://doubleclick.net/a.js", host: "doubleclick.net", initiatorHost: "other.org", type: "script", isThirdParty: true },
    disabled
  );
  assert.equal(r2.action, "allow");
  assert.equal(r2.rule, "site-allowlist");
});

test("category toggles and strictThirdParty work properly", () => {
  const noTrackers = Shield.normalizeSettings({ categories: { ads: true, trackers: false, malware: true, annoyances: true } });
  const tr = Shield.matchRequest(
    coreEngine,
    { url: "https://www.google-analytics.com/analytics.js", host: "www.google-analytics.com", initiatorHost: "site.example", type: "script", isThirdParty: true },
    noTrackers
  );
  assert.equal(tr.action, "none");

  const strict = Shield.normalizeSettings({ strictThirdParty: true });
  const firstPartyAd = Shield.matchRequest(
    coreEngine,
    { url: "https://www.youtube.com/api/stats/ads?x=1", host: "www.youtube.com", initiatorHost: "www.youtube.com", type: "xmlhttprequest", isThirdParty: false },
    strict
  );
  assert.equal(firstPartyAd.action, "none");
});

test("parseListText parses domains, hosts, and ABP rules accurately", () => {
  const dom = Shield.parseListText("# comment\n*.ads.example.com\ntracker.example.org\nlocalhost\n", "domains", "ads");
  assert.deepEqual(dom.blockDomains, ["ads.example.com", "tracker.example.org"]);

  const hosts = Shield.parseListText("# hosts\n0.0.0.0 a.example.net # inline\n127.0.0.1 localhost\n127.0.0.1 b.example.net\n", "hosts", "trackers");
  assert.deepEqual(hosts.blockDomains, ["a.example.net", "b.example.net"]);

  const abp = Shield.parseListText(
    [
      "! EasyList style",
      "[Adblock Plus 2.0]",
      "||ad.example.com^",
      "||tp-only.example.com^$third-party,script",
      "@@||safe.example.com^",
      "/banner-ad-script.js",
      "###global-ad-banner",
      "news.example.com##.sponsored-box",
      "news.example.com#@#.keep-me",
      "news.example.com##+js(set, foo, bar)",
    ].join("\n"),
    "abp",
    "ads"
  );
  assert.deepEqual(abp.blockDomains, ["ad.example.com"]);
  assert.deepEqual(abp.allowDomains, ["safe.example.com"]);
  assert.equal(abp.patterns.length, 2);
  assert.equal(abp.patterns[0].tp, true);
  assert.deepEqual(abp.patterns[0].types, ["script"]);
  assert.deepEqual(abp.cosmeticGeneric, ["#global-ad-banner"]);
  assert.deepEqual(abp.cosmeticSite["news.example.com"], [".sponsored-box"]);
});

test("pruneSubdomains removes covered subdomains without dropping roots", () => {
  const pruned = Shield.pruneSubdomains([
    "example.com",
    "a.example.com",
    "b.a.example.com",
    "other.example.org",
    "sub.other.example.org",
    "notexample.com",
  ]);
  assert.deepEqual(Array.from(pruned).sort(), ["example.com", "notexample.com", "other.example.org"]);
});

test("getCosmeticCss handles site rules, annoyances toggle, and allowlist", () => {
  const eng = Shield.buildEngine({
    cosmetic: {
      generic: [".adsbygoogle"],
      genericAnnoyances: [".cookie-banner"],
      site: { "youtube.com": ["ytd-ad-slot-renderer"] },
      siteAnnoyances: { "youtube.com": [".yt-cookie-modal"] },
    },
  });

  const full = Shield.getCosmeticCss(eng, "www.youtube.com", defaultSettings);
  assert.ok(full.includes(".adsbygoogle { display: none !important; }"));
  assert.ok(full.includes(".cookie-banner { display: none !important; }"));
  assert.ok(full.includes("ytd-ad-slot-renderer { display: none !important; }"));
  assert.ok(full.includes(".yt-cookie-modal { display: none !important; }"));

  const noAnn = Shield.getCosmeticCss(
    eng,
    "www.youtube.com",
    Shield.normalizeSettings({ categories: { ads: true, trackers: true, malware: true, annoyances: false } })
  );
  assert.ok(noAnn.includes("ytd-ad-slot-renderer { display: none !important; }"));
  assert.ok(!noAnn.includes(".cookie-banner"));
  assert.ok(!noAnn.includes(".yt-cookie-modal"));

  const allow = Shield.getCosmeticCss(eng, "www.youtube.com", Shield.normalizeSettings({ allowlistDomains: ["youtube.com"] }));
  assert.equal(allow, "");
});

test("lookup performance stays fast (< 2ms avg per 100 checks)", () => {
  const samples = [
    { url: "https://example.org/assets/main.css", host: "example.org", initiatorHost: "example.org", type: "stylesheet", isThirdParty: false },
    { url: "https://cdn.example.org/images/hero.webp", host: "cdn.example.org", initiatorHost: "example.org", type: "image", isThirdParty: false },
    { url: "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", host: "pagead2.googlesyndication.com", initiatorHost: "example.org", type: "script", isThirdParty: true },
    { url: "https://www.google-analytics.com/g/collect?v=2", host: "www.google-analytics.com", initiatorHost: "example.org", type: "xmlhttprequest", isThirdParty: true },
    { url: "https://fonts.example.org/inter.woff2", host: "fonts.example.org", initiatorHost: "example.org", type: "font", isThirdParty: false },
  ];
  // Warmup JIT
  for (let i = 0; i < 200; i++) {
    Shield.matchRequest(coreEngine, samples[i % samples.length], defaultSettings);
  }
  const start = performance.now();
  const iterations = 1000;
  for (let i = 0; i < iterations; i++) {
    Shield.matchRequest(coreEngine, samples[i % samples.length], defaultSettings);
  }
  const elapsedMs = performance.now() - start;
  const per100 = (elapsedMs / iterations) * 100;
  assert.ok(per100 < 2.0, `expected <2ms per 100 checks, got ${per100.toFixed(3)}ms`);
});

test("parseListTextAsync and pruneSubdomainsAsync match sync output", async () => {
  const sample = [
    "! comment",
    "||ads.example.com^",
    "||tp.example.org^$third-party,script",
    "@@||safe.example.com^",
    "/banner-ad-script.js",
    "###global-ad",
    "news.example.com##.promo",
    "||other.example.net^",
  ].join("\n");
  const syncParsed = Shield.parseListText(sample, "abp", "ads");
  const asyncParsed = await Shield.parseListTextAsync(sample, "abp", "ads", 2);
  assert.deepEqual(asyncParsed, syncParsed);

  const domains = ["a.com", "sub.a.com", "deep.sub.a.com", "b.org", "x.b.org"];
  assert.deepEqual(
    Array.from(await Shield.pruneSubdomainsAsync(domains, 2)).sort(),
    Array.from(Shield.pruneSubdomains(domains)).sort()
  );
});

test("critical media/auth hosts are protected from accidental domain blocks while ad URL patterns still block", () => {
  const eng = Shield.buildEngine({
    domains: {
      ads: ["googlevideo.com", "music.youtube.com", "i.ytimg.com", "accounts.google.com", "gemini.google.com"],
    },
    patterns: [
      { p: "||tracker-tp.example.com^", tp: true, types: ["script"], cat: "trackers" },
      { p: "/api/stats/ads", cat: "ads" },
    ],
  });
  const critical = [
    ["https://rr1---sn-4g5e6nze.googlevideo.com/videoplayback?sig=" + "a".repeat(1200), "rr1---sn-4g5e6nze.googlevideo.com", "music.youtube.com", "xmlhttprequest"],
    ["https://music.youtube.com/youtubei/v1/player?key=abc", "music.youtube.com", "music.youtube.com", "xmlhttprequest"],
    ["https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", "i.ytimg.com", "music.youtube.com", "image"],
    ["https://accounts.google.com/ServiceLogin", "accounts.google.com", "music.youtube.com", "sub_frame"],
    ["https://gemini.google.com/app", "gemini.google.com", "gemini.google.com", "main_frame"],
  ];
  for (const [url, host, initiatorHost, type] of critical) {
    const res = Shield.matchRequest(eng, { url, host, initiatorHost, type, isThirdParty: host !== initiatorHost }, defaultSettings);
    assert.notEqual(res.action, "block", `unexpected block for critical host ${url}: ${JSON.stringify(res)}`);
  }
  const adPat = Shield.matchRequest(
    eng,
    { url: "https://music.youtube.com/api/stats/ads?adformat=1", host: "music.youtube.com", initiatorHost: "music.youtube.com", type: "xmlhttprequest", isThirdParty: false },
    defaultSettings
  );
  assert.equal(adPat.action, "block");
  const tpAnchor = Shield.matchRequest(
    eng,
    { url: "https://sub.tracker-tp.example.com/pixel.js", host: "sub.tracker-tp.example.com", initiatorHost: "news.example", type: "script", isThirdParty: true },
    defaultSettings
  );
  assert.equal(tpAnchor.action, "block");
});

test("scriptlets.js uses Xray-safe cloneInto and exportFunction defineAs", () => {
  const src = fs.readFileSync(path.join(__dirname, "../content/scriptlets.js"), "utf8");
  assert.ok(!src.includes("obj[key] = [];"), "must not assign raw content-script array to page object");
  assert.ok(src.includes("cloneInto([], win)"), "must clone empty array into page compartment");
  assert.ok(src.includes('exportFunction(wrappedFetch, win, { defineAs: "fetch" })'), "must export fetch with defineAs");
  assert.ok(src.includes("cloneInto({ status: resp.status, statusText: resp.statusText }, win)"), "must clone Response init into page compartment");
});

test("background.js defers initial refresh and parses sequentially", () => {
  const src = fs.readFileSync(path.join(__dirname, "../background/background.js"), "utf8");
  assert.ok(src.includes("INITIAL_UPDATE_DELAY_MS"), "must defer cold-start refresh");
  assert.ok(src.includes("parseListTextAsync"), "must use async chunked list parser");
  assert.ok(src.includes("pruneSubdomainsAsync"), "must use async chunked subdomain pruning");
});
