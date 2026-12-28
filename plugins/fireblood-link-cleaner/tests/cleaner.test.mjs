import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, "..");
const LC = require(path.join(pluginRoot, "shared", "cleaner.js"));

const clearUrlsData = JSON.parse(fs.readFileSync(path.join(pluginRoot, "rules", "clearurls.min.json"), "utf8"));
const adguardData = JSON.parse(fs.readFileSync(path.join(pluginRoot, "rules", "adguard-extra.json"), "utf8"));
const compiled = LC.compileRules(clearUrlsData, adguardData);

test("manifest.json follows MV2 and frozen contract", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 2);
  assert.equal(manifest.name, "Fireblood Link Cleaner");
  assert.equal(manifest.browser_specific_settings.gecko.id, "fireblood-link-cleaner@fireblood.local");
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "115.0");
  assert.ok(manifest.permissions.includes("webRequest"));
  assert.ok(manifest.permissions.includes("webRequestBlocking"));
  assert.ok(manifest.permissions.includes("clipboardWrite"));

  const referenced = [
    manifest.icons["48"],
    manifest.browser_action.default_popup,
    manifest.browser_action.default_icon,
    ...manifest.background.scripts,
    ...manifest.content_scripts.flatMap((cs) => cs.js),
    ...(manifest.web_accessible_resources || [])
  ];
  for (const rel of referenced) {
    assert.ok(fs.existsSync(path.join(pluginRoot, rel)), `Missing file: ${rel}`);
  }
});

test("bundled rule databases meet schema and size targets", () => {
  assert.ok(LC.validateClearUrlsSchema(clearUrlsData));
  assert.ok(compiled.providerCount >= 200, `Expected >= 200 providers, got ${compiled.providerCount}`);
  assert.ok(compiled.adguardParamCount >= 200);
  assert.ok(compiled.adguardSiteCount >= 50);
  const agBytes = fs.statSync(path.join(pluginRoot, "rules", "adguard-extra.json")).size;
  assert.ok(agBytes < 80 * 1024, `adguard-extra.json too large: ${agBytes} bytes`);
  assert.ok(fs.existsSync(path.join(pluginRoot, "rules", "ATTRIBUTION.md")));
});

test("cleans real-world tracking URLs across major sites", () => {
  const yt = LC.cleanUrl("https://www.youtube.com/watch?v=abc123&si=xyz&pp=ygU&feature=shared", compiled);
  assert.equal(yt.changed, true);
  assert.equal(yt.url, "https://www.youtube.com/watch?v=abc123");

  const ytm = LC.cleanUrl("https://music.youtube.com/watch?v=song9&si=secret", compiled);
  assert.equal(ytm.url, "https://music.youtube.com/watch?v=song9");

  const sp = LC.cleanUrl("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abcdef&nd=1&context=spotify", compiled);
  assert.equal(sp.url, "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");

  const tw = LC.cleanUrl("https://x.com/user/status/123456?s=20&t=abc&ref_src=twsrc", compiled);
  assert.equal(tw.url, "https://x.com/user/status/123456");

  const ig = LC.cleanUrl("https://www.instagram.com/p/Cxyz/?igsh=abc&igshid=def", compiled);
  assert.equal(ig.url, "https://www.instagram.com/p/Cxyz/");

  const tt = LC.cleanUrl("https://www.tiktok.com/@user/video/999?is_from_webapp=1&sender_device=pc&_r=1", compiled);
  assert.equal(tt.url, "https://www.tiktok.com/@user/video/999");

  const rd = LC.cleanUrl("https://www.reddit.com/r/linux/comments/abc/title/?share_id=xyz&utm_source=share", compiled);
  assert.equal(rd.url, "https://www.reddit.com/r/linux/comments/abc/title/");

  const amz = LC.cleanUrl("https://www.amazon.com/dp/B08XYZ/ref=sr_1_1?qid=123&tag=mytag-20&pd_rd_w=abc", compiled);
  assert.ok(amz.changed);
  assert.ok(!amz.url.includes("tag="));
  assert.ok(!amz.url.includes("qid="));
  assert.ok(!amz.url.includes("pd_rd_w="));
});

test("recursively unwraps redirect URLs and blocks dangerous schemes", () => {
  const google = LC.cleanUrl("https://www.google.com/url?q=https%3A%2F%2Fexample.com%2F%3Futm_source%3Dx", compiled);
  assert.equal(google.url, "https://example.com/");
  assert.ok(google.unwrappedCount >= 1);

  const nested = LC.cleanUrl(
    "https://l.facebook.com/l.php?u=" + encodeURIComponent("https://www.youtube.com/redirect?q=" + encodeURIComponent("https://example.org/?fbclid=999")),
    compiled
  );
  assert.equal(nested.url, "https://example.org/");
  assert.ok(nested.unwrappedCount >= 2);

  const jsScheme = LC.cleanUrl("https://www.google.com/url?q=javascript%3Aalert(1)", compiled);
  assert.ok(jsScheme.url.startsWith("https://www.google.com/"));

  const dataScheme = LC.cleanUrl("https://l.facebook.com/l.php?u=data%3Atext%2Fhtml%2C%3Cscript%3E1%3C%2Fscript%3E", compiled);
  assert.ok(dataScheme.url.startsWith("https://l.facebook.com/"));
});

test("OAuth/login allowlist and user whitelist preserve auth parameters", () => {
  const oauth = "https://accounts.google.com/o/oauth2/auth?client_id=123&redirect_uri=https%3A%2F%2Fapp.example&state=xyz&utm_source=keep";
  assert.equal(LC.cleanUrl(oauth, compiled).changed, false);

  const ghOauth = "https://github.com/login/oauth/authorize?client_id=abc&state=s1&code=c1&source=foo";
  assert.equal(LC.cleanUrl(ghOauth, compiled).changed, false);

  const whitelisted = LC.cleanUrl("https://www.youtube.com/watch?v=abc&si=xyz", compiled, {
    whitelistDomains: ["youtube.com"]
  });
  assert.equal(whitelisted.changed, false);
});

test("cleanUrlsInText cleans embedded URLs and preserves trailing punctuation", () => {
  const input = "Check https://youtu.be/abc?si=123, and https://example.com/?utm_source=mail&keep=1.";
  const res = LC.cleanUrlsInText(input, compiled);
  assert.equal(res.cleanedCount, 2);
  assert.equal(res.text, "Check https://youtu.be/abc, and https://example.com/?keep=1.");
});

test("security scan: zero innerHTML, eval, new Function, or inline script injection", () => {
  function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "tests" || entry.name === "rules") continue;
        out.push(...walk(full));
      } else if (entry.name.endsWith(".js")) {
        out.push(full);
      }
    }
    return out;
  }

  for (const file of walk(pluginRoot)) {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(!src.includes("innerHTML"), `Found innerHTML in ${file}`);
    assert.ok(!/\beval\s*\(/.test(src), `Found eval() in ${file}`);
    assert.ok(!/\bnew\s+Function\b/.test(src), `Found new Function in ${file}`);
  }
});
