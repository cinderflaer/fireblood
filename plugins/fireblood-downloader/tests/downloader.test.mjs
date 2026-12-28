import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, "..");
const P = require(path.join(pluginRoot, "shared", "protocol.js"));

test("manifest.json follows MV2 and frozen contract", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 2);
  assert.equal(manifest.browser_specific_settings.gecko.id, "fireblood-downloader@fireblood.local");
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "115.0");
  assert.ok(manifest.permissions.includes("nativeMessaging"));
  assert.ok(manifest.permissions.includes("downloads"));
  assert.ok(manifest.permissions.includes("storage"));

  const referenced = [
    manifest.icons["48"],
    manifest.browser_action.default_popup,
    manifest.browser_action.default_icon,
    ...manifest.background.scripts,
    ...manifest.content_scripts.flatMap((cs) => cs.js),
    ...(manifest.web_accessible_resources || [])
  ];
  for (const rel of referenced) {
    assert.ok(fs.existsSync(path.join(pluginRoot, rel)), `Missing file referenced by manifest: ${rel}`);
  }
});

test("URL sanitization rejects dangerous schemes and control chars", () => {
  assert.equal(P.sanitizeUrl("javascript:alert(1)"), "");
  assert.equal(P.sanitizeUrl("data:text/html,<script>x</script>"), "");
  assert.equal(P.sanitizeUrl("file:///etc/passwd"), "");
  assert.equal(P.sanitizeUrl("https://www.youtube.com/watch?v=abc\n--exec=bad"), "");
  assert.equal(P.sanitizeUrl("https://example.com/" + "a".repeat(2100)), "");
  assert.equal(P.sanitizeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
});

test("site detection and canonical parsing for all 4 platforms", () => {
  assert.equal(P.detectSite("https://www.youtube.com/watch?v=abc"), "youtube");
  assert.equal(P.detectSite("https://m.youtube.com/shorts/xyz123"), "youtube");
  assert.equal(P.detectSite("https://youtu.be/abc123?si=track"), "youtube");
  assert.equal(P.detectSite("https://music.youtube.com/watch?v=song1&list=PL9"), "ytmusic");
  assert.equal(P.detectSite("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=xyz"), "spotify");
  assert.equal(P.detectSite("https://x.com/user_1/status/1823456789012345678?s=20"), "twitter");
  assert.equal(P.detectSite("https://twitter.com/user_1/status/1823456789012345678"), "twitter");
  assert.equal(P.detectSite("https://example.com/foo"), null);

  const yt = P.parseMediaInfo("https://www.youtube.com/watch?v=abc&si=secret&utm_source=x");
  assert.equal(yt.site, "youtube");
  assert.equal(yt.kind, "watch");
  assert.equal(yt.mediaId, "abc");
  assert.equal(yt.canonicalUrl, "https://www.youtube.com/watch?v=abc");

  const ytShort = P.parseMediaInfo("https://www.youtube.com/shorts/s123");
  assert.equal(ytShort.kind, "short");
  assert.equal(ytShort.mediaId, "s123");

  const ytList = P.parseMediaInfo("https://www.youtube.com/playlist?list=PL42");
  assert.equal(ytList.kind, "playlist");
  assert.equal(ytList.isPlaylist, true);

  const ytm = P.parseMediaInfo("https://music.youtube.com/watch?v=m1&list=RD1");
  assert.equal(ytm.site, "ytmusic");
  assert.equal(ytm.isPlaylist, true);
  assert.equal(ytm.canonicalUrl, "https://music.youtube.com/watch?v=m1&list=RD1");

  const sp = P.parseMediaInfo("https://open.spotify.com/intl-de/track/12345?si=abc");
  assert.equal(sp.site, "spotify");
  assert.equal(sp.kind, "track");
  assert.equal(sp.canonicalUrl, "https://open.spotify.com/track/12345");

  const tw = P.parseMediaInfo("https://x.com/alice/status/999888777?s=20");
  assert.equal(tw.site, "twitter");
  assert.equal(tw.kind, "tweet");
  assert.equal(tw.authorHandle, "alice");
  assert.equal(tw.mediaId, "999888777");
});

test("upgradeTwitterImageUrl upgrades media URLs to name=orig", () => {
  const upgraded = P.upgradeTwitterImageUrl("https://pbs.twimg.com/media/AbCdEf?format=jpg&name=small");
  assert.ok(upgraded.includes("name=orig"));
  assert.ok(upgraded.includes("format=jpg"));
  assert.equal(
    P.upgradeTwitterImageUrl("https://i.ytimg.com/vi/abc/maxresdefault.jpg"),
    "https://i.ytimg.com/vi/abc/maxresdefault.jpg"
  );
});

test("subfolder and timestamp sanitizers block traversal and injection", () => {
  assert.equal(P.sanitizeSubfolder("../etc"), "");
  assert.equal(P.sanitizeSubfolder("/tmp/evil"), "");
  assert.equal(P.sanitizeSubfolder("C:\\Windows"), "");
  assert.equal(P.sanitizeSubfolder("Music/Favorites"), "Music/Favorites");
  assert.equal(P.sanitizeTimestamp("01:23.5"), "01:23.5");
  assert.equal(P.sanitizeTimestamp("01:23; rm -rf /"), "");
  assert.equal(P.sanitizeSubtitleLangs("en, de;bad"), "en,debad");
  assert.equal(P.formatTime(0), "00:00");
  assert.equal(P.formatTime(75), "01:15");
  assert.equal(P.formatTime(3661), "1:01:01");
});

test("normalizeDownloadOptions clamps audio_fx and coerces mismatched containers", () => {
  const audio = P.normalizeDownloadOptions({ mode: "audio", container: "mp4" });
  assert.equal(audio.container, "mp3");

  const video = P.normalizeDownloadOptions({ mode: "video_audio", container: "flac" });
  assert.equal(video.container, "mp4");

  const fx = P.sanitizeAudioFx({
    enabled: true,
    speed: 99,
    semitones: -99,
    reverb_wet: 2.5,
    lowpass_hz: 10,
    bass_db: 50
  });
  assert.equal(fx.speed, 4);
  assert.equal(fx.semitones, -24);
  assert.equal(fx.reverb_wet, 1);
  assert.equal(fx.lowpass_hz, 200);
  assert.equal(fx.bass_db, 18);
});

test("native messaging builders produce exact contract JSON shape", () => {
  assert.deepEqual(P.buildPingRequest("p1"), { id: "p1", action: "ping" });
  assert.deepEqual(P.buildCancelRequest("j1"), { id: "j1", action: "cancel" });
  assert.deepEqual(P.buildProbeRequest("pr1", "https://www.youtube.com/watch?v=abc&si=1"), {
    id: "pr1",
    action: "probe",
    url: "https://www.youtube.com/watch?v=abc"
  });
  assert.deepEqual(P.buildOpenFolderRequest("o1", "/home/user/Downloads"), {
    id: "o1",
    action: "open_folder",
    path: "/home/user/Downloads"
  });

  const req = P.buildDownloadRequest(
    "job-42",
    "https://music.youtube.com/watch?v=abc&si=track",
    { mode: "audio", container: "flac", audio_bitrate: "lossless", metadata_mode: "strip", subfolder: "Music" },
    { title: "Track", artist: "Artist", album: "Album", thumbnail_url: "https://i.ytimg.com/vi/abc/hqdefault.jpg" }
  );
  assert.equal(req.id, "job-42");
  assert.equal(req.action, "download");
  assert.equal(req.site, "ytmusic");
  assert.equal(req.url, "https://music.youtube.com/watch?v=abc");
  assert.equal(req.mode, "audio");
  assert.equal(req.container, "flac");
  assert.equal(req.audio_bitrate, "lossless");
  assert.equal(req.metadata_mode, "strip");
  assert.equal(req.subfolder, "Music");
  assert.equal(req.meta_hint.artist, "Artist");
  assert.equal(typeof req.audio_fx.speed, "number");
});

test("validateExternalFxMessage allows strictly fireblood-ytm-slowed@fireblood.local", () => {
  const valid = P.validateExternalFxMessage({
    type: "FB_DL_EXPORT_WITH_FX",
    url: "https://music.youtube.com/watch?v=abc",
    site: "ytmusic",
    meta_hint: { title: "Song", artist: "Band" },
    audio_fx: { speed: 0.82, reverb_wet: 0.4, semitones: -2 }
  }, "fireblood-ytm-slowed@fireblood.local");
  assert.equal(valid.ok, true);
  assert.equal(valid.audio_fx.enabled, true);
  assert.equal(valid.audio_fx.speed, 0.82);

  const wrongSender = P.validateExternalFxMessage({
    type: "FB_DL_EXPORT_WITH_FX",
    url: "https://music.youtube.com/watch?v=abc"
  }, "evil@other.local");
  assert.equal(wrongSender.ok, false);

  const wrongType = P.validateExternalFxMessage({
    type: "SOMETHING_ELSE",
    url: "https://music.youtube.com/watch?v=abc"
  }, "fireblood-ytm-slowed@fireblood.local");
  assert.equal(wrongType.ok, false);

  const bypass = P.validateExternalFxMessage({
    type: "FB_DL_EXPORT_WITH_FX",
    url: "https://music.youtube.com/watch?v=abc",
    audio_fx: { enabled: false, speed: 1.0 }
  }, "fireblood-ytm-slowed@fireblood.local");
  assert.equal(bypass.ok, true);
  assert.equal(bypass.audio_fx.enabled, false);
});

test("popover mutual exclusion coordinates with Music tweaks via Xray-safe events", () => {
  const ui = fs.readFileSync(path.join(pluginRoot, "content", "common-ui.js"), "utf8");
  assert.ok(ui.includes('new Event("fireblood:popover-open:downloader")'));
  assert.ok(ui.includes('"fireblood:popover-open:music-tweaks"'));
  const bg = fs.readFileSync(path.join(pluginRoot, "background", "background.js"), "utf8");
  assert.ok(bg.includes('playlist_mode: "single"'));
});

test("buildYtDlpCommand includes delimiter, flags, and spotify search fallback", () => {
  const cmd = P.buildYtDlpCommand(
    "https://www.youtube.com/watch?v=abc",
    {
      mode: "video_audio",
      container: "mp4",
      quality: "1080",
      codec: "avc",
      clip_start: "00:10",
      clip_end: "00:45",
      metadata_mode: "strip",
      sponsorblock_remove: true,
      filename_template: "uploader_title",
      subfolder: "Clips"
    },
    {}
  );
  assert.ok(cmd.includes(" -- "));
  assert.ok(cmd.includes("--merge-output-format mp4"));
  assert.ok(cmd.includes("--download-sections"));
  assert.ok(cmd.includes("*00:10-00:45"));
  assert.ok(cmd.includes("--no-embed-metadata"));
  assert.ok(cmd.includes("--sponsorblock-remove"));
  assert.ok(cmd.includes("Clips/%(uploader)s - %(title)s.%(ext)s"));

  const spCmd = P.buildYtDlpCommand(
    "https://open.spotify.com/track/123",
    { mode: "audio", container: "mp3", audio_bitrate: "320k" },
    { title: "Midnight", artist: "Artist Name" }
  );
  assert.ok(spCmd.includes("ytsearch1:Artist Name - Midnight official audio"));
  assert.ok(spCmd.includes("--audio-format mp3"));
});

test("buildSuggestedFilename formats templates safely", () => {
  const fn1 = P.buildSuggestedFilename(
    { filename_template: "artist_title", subfolder: "Art" },
    { artist: "Band", title: "Track: 1/2?" },
    "mp3"
  );
  assert.equal(fn1, "Art/Band - Track_ 1_2_.mp3");

  const fn2 = P.buildSuggestedFilename({ filename_template: "random" }, {}, "jpg");
  assert.match(fn2, /^media_[0-9a-f]{8}\.jpg$/);
});

test("security scan: zero innerHTML, eval, or new Function in plugin JS", () => {
  function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "tests") continue;
        out.push(...walk(full));
      } else if (entry.name.endsWith(".js")) {
        out.push(full);
      }
    }
    return out;
  }

  const jsFiles = walk(pluginRoot);
  assert.ok(jsFiles.length >= 7);
  for (const file of jsFiles) {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(!src.includes("innerHTML"), `Found innerHTML in ${file}`);
    assert.ok(!/\beval\s*\(/.test(src), `Found eval() in ${file}`);
    assert.ok(!/\bnew\s+Function\b/.test(src), `Found new Function in ${file}`);
  }
});

test("fast defaults, loopback browser_download bridge, sizing, and custom dark checkboxes", () => {
  assert.equal(P.DEFAULT_OPTIONS.embed_thumbnail, false);
  assert.equal(P.DEFAULT_OPTIONS.embed_chapters, false);

  const bg = fs.readFileSync(path.join(pluginRoot, "background", "background.js"), "utf8");
  assert.ok(bg.includes('msg.type === "browser_download"'));
  assert.ok(bg.includes('parsed.hostname === "127.0.0.1"'));
  assert.ok(bg.includes("browser.downloads.download("));
  assert.ok(bg.includes('conflictAction: "uniquify"'));
  assert.ok(bg.includes("browser.downloads.onChanged.addListener"));
  assert.ok(bg.includes("function finalizeJob("));
  assert.ok(bg.includes("job.history_recorded"));
  assert.ok(bg.includes("Browser downloads API unavailable"));
  assert.equal(P.sanitizeSubfolder("Wait.. what.mp3"), "Wait.. what.mp3");
  assert.equal(P.sanitizeSubfolder("a/../b"), "");

  const yt = fs.readFileSync(path.join(pluginRoot, "content", "adapters", "youtube.js"), "utf8");
  assert.ok(yt.includes("box-sizing: border-box;"));
  assert.ok(yt.includes("height: 40px;"));
  assert.ok(yt.includes("padding: 0 16px;"));
  assert.ok(yt.includes("border-radius: 20px;"));
  assert.ok(yt.includes("UI.downloadIcon(22, 1.85)"));
  assert.ok(yt.includes("syncButtonStyleFromSibling"));

  const ytm = fs.readFileSync(path.join(pluginRoot, "content", "adapters", "ytmusic.js"), "utf8");
  assert.ok(ytm.includes("width: 40px;"));
  assert.ok(ytm.includes("height: 40px;"));
  assert.ok(ytm.includes("UI.downloadIcon(24, 1.85)"));

  const ui = fs.readFileSync(path.join(pluginRoot, "content", "common-ui.js"), "utf8");
  assert.ok(ui.includes("M12 3v13"));
  assert.ok(ui.includes("M4 21h16"));
  assert.ok(ui.includes('msg.job.stage === "browser_download"'));
  assert.ok(ui.includes("Downloading in Fireblood Downloads"));
  assert.ok(ui.includes('input[type="checkbox"]'));
  assert.ok(ui.includes("background: #2a2a2a;"));

  const css = fs.readFileSync(path.join(pluginRoot, "popup", "popup.css"), "utf8");
  assert.ok(css.includes('input[type="checkbox"]'));
  assert.ok(css.includes("appearance: none;"));
  assert.ok(css.includes("background: #2a2a2a;"));
});
