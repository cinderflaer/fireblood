(function (root) {
  "use strict";

  const EXTENSION_ID = "fireblood-downloader@fireblood.local";
  const SLOWED_EXTENSION_ID = "fireblood-ytm-slowed@fireblood.local";
  const NATIVE_HOST_NAME = "fireblood_downloader";
  const MAX_URL_LENGTH = 2048;
  const MAX_HISTORY_ITEMS = 100;

  const SITES = Object.freeze(["youtube", "ytmusic", "spotify", "twitter"]);
  const MODES = Object.freeze(["video_audio", "audio", "video_only", "gif", "thumbnail", "all_media"]);
  const CONTAINERS = Object.freeze(["mp4", "mkv", "webm", "mp3", "flac", "opus", "m4a", "wav", "gif"]);
  const VIDEO_CONTAINERS = Object.freeze(["mp4", "mkv", "webm"]);
  const AUDIO_CONTAINERS = Object.freeze(["mp3", "flac", "opus", "m4a", "wav"]);
  const QUALITIES = Object.freeze(["best", "2160", "1440", "1080", "720", "480", "360"]);
  const FPS_OPTIONS = Object.freeze(["auto", "60", "30"]);
  const CODECS = Object.freeze(["auto", "avc", "vp9", "av1"]);
  const BITRATES = Object.freeze(["320k", "256k", "192k", "128k", "lossless"]);
  const METADATA_MODES = Object.freeze(["embed", "strip", "scramble"]);
  const PLAYLIST_MODES = Object.freeze(["single", "playlist"]);
  const FILENAME_TEMPLATES = Object.freeze([
    "title",
    "artist_title",
    "uploader_title",
    "date_title",
    "random"
  ]);

  const DEFAULT_AUDIO_FX = Object.freeze({
    enabled: false,
    speed: 0.84,
    semitones: 0,
    tape_linked: true,
    reverb_wet: 0.35,
    lowpass_hz: 20000,
    bass_db: 0
  });

  const DEFAULT_OPTIONS = Object.freeze({
    mode: "video_audio",
    container: "mp4",
    quality: "1080",
    fps: "auto",
    codec: "auto",
    audio_bitrate: "320k",
    clip_start: "",
    clip_end: "",
    metadata_mode: "embed",
    embed_thumbnail: false,
    embed_subtitles: false,
    subtitle_langs: "en",
    embed_chapters: false,
    sponsorblock_remove: false,
    playlist_mode: "single",
    filename_template: "title",
    subfolder: "",
    audio_fx: DEFAULT_AUDIO_FX
  });

  const QUICK_PRESETS = Object.freeze([
    {
      id: "best_video",
      label: "Best Video",
      patch: { mode: "video_audio", container: "mkv", quality: "best", fps: "auto", codec: "auto" }
    },
    {
      id: "1080p_mp4",
      label: "1080p MP4",
      patch: { mode: "video_audio", container: "mp4", quality: "1080", fps: "auto", codec: "avc" }
    },
    {
      id: "mp3_320",
      label: "MP3 320k",
      patch: { mode: "audio", container: "mp3", audio_bitrate: "320k", embed_thumbnail: true }
    },
    {
      id: "flac",
      label: "FLAC",
      patch: { mode: "audio", container: "flac", audio_bitrate: "lossless", embed_thumbnail: true }
    },
    {
      id: "clean_strip",
      label: "Clean / Strip",
      patch: { metadata_mode: "strip", embed_thumbnail: false, embed_chapters: false, embed_subtitles: false }
    },
    {
      id: "clip",
      label: "Clip",
      patch: { mode: "video_audio", container: "mp4" }
    }
  ]);

  const TRACKING_PARAMS = new Set([
    "si",
    "feature",
    "pp",
    "ab_channel",
    "s",
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
    "ref",
    "ref_src",
    "ref_url"
  ]);

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function sanitizeText(value, maxLen) {
    if (typeof value !== "string") return "";
    return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maxLen || 256);
  }

  function sanitizeUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > MAX_URL_LENGTH) return "";
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) return "";
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_) {
      return "";
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.href;
  }

  function cleanTrackingParams(rawUrl) {
    const safe = sanitizeUrl(rawUrl);
    if (!safe) return "";
    let parsed;
    try {
      parsed = new URL(safe);
    } catch (_) {
      return safe;
    }
    const keys = Array.from(parsed.searchParams.keys());
    for (const key of keys) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.href;
  }

  function detectSite(rawUrl) {
    const safe = sanitizeUrl(rawUrl);
    if (!safe) return null;
    let host;
    try {
      host = new URL(safe).hostname.toLowerCase();
    } catch (_) {
      return null;
    }
    if (host === "music.youtube.com") return "ytmusic";
    if (
      host === "youtube.com" ||
      host === "www.youtube.com" ||
      host === "m.youtube.com" ||
      host === "youtu.be"
    ) {
      return "youtube";
    }
    if (host === "open.spotify.com") return "spotify";
    if (host === "twitter.com" || host === "www.twitter.com" || host === "x.com" || host === "www.x.com") {
      return "twitter";
    }
    return null;
  }

  function parseMediaInfo(rawUrl) {
    const cleaned = cleanTrackingParams(rawUrl);
    const site = detectSite(cleaned);
    if (!site || !cleaned) {
      return { site: null, kind: "unknown", mediaId: "", canonicalUrl: "", isPlaylist: false };
    }
    const parsed = new URL(cleaned);
    const path = parsed.pathname;

    if (site === "youtube" || site === "ytmusic") {
      const host = parsed.hostname.toLowerCase();
      if (host === "youtu.be") {
        const id = path.split("/").filter(Boolean)[0] || "";
        return {
          site: "youtube",
          kind: "watch",
          mediaId: id,
          canonicalUrl: id ? `https://www.youtube.com/watch?v=${id}` : cleaned,
          isPlaylist: false
        };
      }
      if (path.startsWith("/shorts/")) {
        const id = path.split("/")[2] || "";
        return {
          site,
          kind: "short",
          mediaId: id,
          canonicalUrl: id ? `https://www.youtube.com/shorts/${id}` : cleaned,
          isPlaylist: false
        };
      }
      const listId = parsed.searchParams.get("list") || "";
      const videoId = parsed.searchParams.get("v") || "";
      if (path === "/playlist" && listId) {
        return {
          site,
          kind: "playlist",
          mediaId: listId,
          canonicalUrl: `https://${host}/playlist?list=${encodeURIComponent(listId)}`,
          isPlaylist: true
        };
      }
      if (videoId) {
        const origin = site === "ytmusic" ? "https://music.youtube.com" : "https://www.youtube.com";
        const canonical = listId
          ? `${origin}/watch?v=${encodeURIComponent(videoId)}&list=${encodeURIComponent(listId)}`
          : `${origin}/watch?v=${encodeURIComponent(videoId)}`;
        return {
          site,
          kind: "watch",
          mediaId: videoId,
          canonicalUrl: canonical,
          isPlaylist: Boolean(listId)
        };
      }
      return { site, kind: "page", mediaId: "", canonicalUrl: cleaned, isPlaylist: Boolean(listId) };
    }

    if (site === "spotify") {
      const parts = path.split("/").filter(Boolean);
      const offset = parts[0] && parts[0].startsWith("intl-") ? 1 : 0;
      const type = parts[offset] || "page";
      const id = parts[offset + 1] || "";
      const kindMap = { track: "track", album: "album", playlist: "playlist", artist: "artist", episode: "episode" };
      const kind = kindMap[type] || "page";
      return {
        site: "spotify",
        kind,
        mediaId: id,
        canonicalUrl: id && kind !== "page" ? `https://open.spotify.com/${kind}/${encodeURIComponent(id)}` : cleaned,
        isPlaylist: kind === "playlist" || kind === "album"
      };
    }

    if (site === "twitter") {
      const statusMatch = path.match(/^\/([A-Za-z0-9_]+)\/status\/(\d+)/);
      if (statusMatch) {
        return {
          site: "twitter",
          kind: "tweet",
          mediaId: statusMatch[2],
          authorHandle: statusMatch[1],
          canonicalUrl: `https://x.com/${statusMatch[1]}/status/${statusMatch[2]}`,
          isPlaylist: false
        };
      }
      return { site: "twitter", kind: "page", mediaId: "", canonicalUrl: cleaned, isPlaylist: false };
    }

    return { site, kind: "page", mediaId: "", canonicalUrl: cleaned, isPlaylist: false };
  }

  function upgradeTwitterImageUrl(rawUrl) {
    const safe = sanitizeUrl(rawUrl);
    if (!safe) return "";
    let parsed;
    try {
      parsed = new URL(safe);
    } catch (_) {
      return safe;
    }
    if (parsed.hostname.toLowerCase() !== "pbs.twimg.com") return safe;
    if (parsed.pathname.startsWith("/media/")) {
      parsed.searchParams.set("name", "orig");
      if (!parsed.searchParams.get("format")) {
        const extMatch = parsed.pathname.match(/\.(jpg|jpeg|png|webp)$/i);
        if (extMatch) {
          parsed.searchParams.set("format", extMatch[1].toLowerCase() === "jpeg" ? "jpg" : extMatch[1].toLowerCase());
        }
      }
      return parsed.href;
    }
    return safe;
  }

  function sanitizeSubfolder(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("/") || trimmed.startsWith("\\") || /^[A-Za-z]:/.test(trimmed)) {
      return "";
    }
    const rawSegs = trimmed.split(/[\\/]+/).map((seg) => seg.trim());
    if (rawSegs.some((seg) => seg === "..")) return "";
    const parts = rawSegs.filter((seg) => seg.length > 0 && seg !== ".");
    return parts.map((seg) => seg.replace(/[<>:"|?*]/g, "_")).join("/");
  }

  function sanitizeTimestamp(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (!/^[0-9:.,]+$/.test(trimmed)) return "";
    return trimmed.slice(0, 20);
  }

  function sanitizeSubtitleLangs(raw) {
    if (typeof raw !== "string") return "en";
    const cleaned = raw
      .split(",")
      .map((lang) => lang.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ""))
      .filter(Boolean)
      .slice(0, 8);
    return cleaned.length > 0 ? cleaned.join(",") : "en";
  }

  function formatTime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
    return `${pad(mins)}:${pad(secs)}`;
  }

  function pickOne(val, allowed, fallback) {
    return allowed.includes(val) ? val : fallback;
  }

  function sanitizeAudioFx(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      enabled: Boolean(src.enabled),
      speed: Math.round(clampNumber(src.speed, 0.25, 4.0, DEFAULT_AUDIO_FX.speed) * 1000) / 1000,
      semitones: Math.round(clampNumber(src.semitones, -24, 24, DEFAULT_AUDIO_FX.semitones) * 100) / 100,
      tape_linked: src.tape_linked !== undefined ? Boolean(src.tape_linked) : DEFAULT_AUDIO_FX.tape_linked,
      reverb_wet: Math.round(clampNumber(src.reverb_wet, 0, 1, DEFAULT_AUDIO_FX.reverb_wet) * 1000) / 1000,
      lowpass_hz: Math.round(clampNumber(src.lowpass_hz, 200, 20000, DEFAULT_AUDIO_FX.lowpass_hz)),
      bass_db: Math.round(clampNumber(src.bass_db, -12, 18, DEFAULT_AUDIO_FX.bass_db) * 10) / 10
    };
  }

  function sanitizeMetaHint(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      title: sanitizeText(src.title, 200),
      artist: sanitizeText(src.artist, 150),
      album: sanitizeText(src.album, 150),
      thumbnail_url: sanitizeUrl(src.thumbnail_url)
    };
  }

  function normalizeDownloadOptions(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const mode = pickOne(src.mode, MODES, DEFAULT_OPTIONS.mode);
    let container = pickOne(src.container, CONTAINERS, DEFAULT_OPTIONS.container);
    if (mode === "audio" && !AUDIO_CONTAINERS.includes(container)) {
      container = "mp3";
    } else if (mode === "gif") {
      container = "gif";
    } else if ((mode === "video_audio" || mode === "video_only") && !VIDEO_CONTAINERS.includes(container)) {
      container = "mp4";
    }
    return {
      mode,
      container,
      quality: pickOne(String(src.quality || DEFAULT_OPTIONS.quality), QUALITIES, DEFAULT_OPTIONS.quality),
      fps: pickOne(String(src.fps || DEFAULT_OPTIONS.fps), FPS_OPTIONS, DEFAULT_OPTIONS.fps),
      codec: pickOne(src.codec, CODECS, DEFAULT_OPTIONS.codec),
      audio_bitrate: pickOne(src.audio_bitrate, BITRATES, DEFAULT_OPTIONS.audio_bitrate),
      clip_start: sanitizeTimestamp(src.clip_start),
      clip_end: sanitizeTimestamp(src.clip_end),
      metadata_mode: pickOne(src.metadata_mode, METADATA_MODES, DEFAULT_OPTIONS.metadata_mode),
      embed_thumbnail: src.embed_thumbnail !== undefined ? Boolean(src.embed_thumbnail) : DEFAULT_OPTIONS.embed_thumbnail,
      embed_subtitles: Boolean(src.embed_subtitles),
      subtitle_langs: sanitizeSubtitleLangs(src.subtitle_langs),
      embed_chapters: src.embed_chapters !== undefined ? Boolean(src.embed_chapters) : DEFAULT_OPTIONS.embed_chapters,
      sponsorblock_remove: Boolean(src.sponsorblock_remove),
      playlist_mode: pickOne(src.playlist_mode, PLAYLIST_MODES, DEFAULT_OPTIONS.playlist_mode),
      filename_template: pickOne(src.filename_template, FILENAME_TEMPLATES, DEFAULT_OPTIONS.filename_template),
      subfolder: sanitizeSubfolder(src.subfolder),
      audio_fx: sanitizeAudioFx(src.audio_fx)
    };
  }

  function buildPingRequest(id) {
    return { id: String(id || "ping-1"), action: "ping" };
  }

  function buildProbeRequest(id, url) {
    const safeUrl = cleanTrackingParams(url);
    if (!safeUrl) throw new Error("Invalid URL");
    return { id: String(id || "probe-1"), action: "probe", url: safeUrl };
  }

  function buildCancelRequest(id) {
    return { id: String(id), action: "cancel" };
  }

  function buildOpenFolderRequest(id, targetPath) {
    if (typeof targetPath !== "string" || !targetPath.trim()) {
      throw new Error("Invalid path");
    }
    return { id: String(id || "open-1"), action: "open_folder", path: targetPath.trim() };
  }

  function buildDownloadRequest(id, rawUrl, rawOptions, rawMetaHint) {
    const safeUrl = cleanTrackingParams(rawUrl);
    if (!safeUrl) throw new Error("Invalid or unsupported URL");
    const site = detectSite(safeUrl) || (rawOptions && SITES.includes(rawOptions.site) ? rawOptions.site : "youtube");
    const opts = normalizeDownloadOptions(rawOptions);
    const metaHint = sanitizeMetaHint(rawMetaHint);

    return {
      id: String(id || `job-${Date.now()}`),
      action: "download",
      site,
      url: safeUrl,
      mode: opts.mode,
      container: opts.container,
      quality: opts.quality,
      fps: opts.fps,
      codec: opts.codec,
      audio_bitrate: opts.audio_bitrate,
      clip_start: opts.clip_start,
      clip_end: opts.clip_end,
      metadata_mode: opts.metadata_mode,
      embed_thumbnail: opts.embed_thumbnail,
      embed_subtitles: opts.embed_subtitles,
      subtitle_langs: opts.subtitle_langs,
      embed_chapters: opts.embed_chapters,
      sponsorblock_remove: opts.sponsorblock_remove,
      playlist_mode: opts.playlist_mode,
      filename_template: opts.filename_template,
      subfolder: opts.subfolder,
      meta_hint: metaHint,
      audio_fx: opts.audio_fx
    };
  }

  function validateExternalFxMessage(msg, senderId) {
    if (senderId !== SLOWED_EXTENSION_ID) {
      return { ok: false, error: "Unauthorized sender extension" };
    }
    if (!msg || typeof msg !== "object" || msg.type !== "FB_DL_EXPORT_WITH_FX") {
      return { ok: false, error: "Unsupported message type" };
    }
    const safeUrl = cleanTrackingParams(msg.url);
    if (!safeUrl) {
      return { ok: false, error: "Invalid track URL" };
    }
    const metaHint = sanitizeMetaHint(msg.meta_hint);
    const fxEnabled = msg.audio_fx && msg.audio_fx.enabled === false ? false : true;
    const audioFx = sanitizeAudioFx(Object.assign({}, msg.audio_fx, { enabled: fxEnabled }));
    return {
      ok: true,
      url: safeUrl,
      site: detectSite(safeUrl) === "ytmusic" ? "ytmusic" : "youtube",
      meta_hint: metaHint,
      audio_fx: audioFx
    };
  }

  function shellQuote(arg) {
    const str = String(arg);
    if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(str)) return str;
    return `'${str.replace(/'/g, "'\\''")}'`;
  }

  function buildFormatSelector(opts) {
    if (opts.mode === "audio") return "bestaudio/best";
    const parts = [];
    if (opts.quality && opts.quality !== "best") {
      parts.push(`[height<=${opts.quality}]`);
    }
    if (opts.fps === "60" || opts.fps === "30") {
      parts.push(`[fps<=${opts.fps}]`);
    }
    if (opts.codec === "avc") {
      parts.push("[vcodec^=avc1]");
    } else if (opts.codec === "vp9") {
      parts.push("[vcodec^=vp9]");
    } else if (opts.codec === "av1") {
      parts.push("[vcodec^=av01]");
    }
    const constraint = parts.join("");
    if (opts.mode === "video_only") {
      return `bestvideo${constraint}/bestvideo`;
    }
    return `bestvideo${constraint}+bestaudio/best${constraint}/best`;
  }

  function filenameTemplateToYtDlp(template) {
    switch (template) {
      case "artist_title":
        return "%(artist,uploader)s - %(title)s.%(ext)s";
      case "uploader_title":
        return "%(uploader)s - %(title)s.%(ext)s";
      case "date_title":
        return "%(upload_date)s - %(title)s.%(ext)s";
      case "random":
        return "media_%(id)s.%(ext)s";
      case "title":
      default:
        return "%(title)s.%(ext)s";
    }
  }

  function buildYtDlpCommand(rawUrl, rawOptions, rawMetaHint) {
    const opts = normalizeDownloadOptions(rawOptions);
    const metaHint = sanitizeMetaHint(rawMetaHint);
    const safeUrl = cleanTrackingParams(rawUrl);
    const site = detectSite(safeUrl) || "youtube";

    let target = safeUrl;
    if (site === "spotify" && (metaHint.artist || metaHint.title)) {
      const q = [metaHint.artist, metaHint.title].filter(Boolean).join(" - ");
      target = `ytsearch1:${q} official audio`;
    }

    const args = ["yt-dlp", "--newline", "--progress"];
    if (opts.playlist_mode === "playlist") {
      args.push("--yes-playlist");
    } else {
      args.push("--no-playlist");
    }

    if (opts.mode === "thumbnail") {
      args.push("--skip-download", "--write-thumbnail", "--convert-thumbnails", "png");
    } else if (opts.mode === "audio") {
      args.push("-f", "bestaudio/best", "-x", "--audio-format", opts.container);
      args.push("--audio-quality", opts.audio_bitrate === "lossless" ? "0" : opts.audio_bitrate.replace("k", "K"));
    } else {
      args.push("-f", buildFormatSelector(opts));
      if (opts.mode === "video_audio" && VIDEO_CONTAINERS.includes(opts.container)) {
        args.push("--merge-output-format", opts.container);
      }
      if (opts.mode === "gif") {
        args.push("--recode-video", "gif");
      }
    }

    if (opts.clip_start || opts.clip_end) {
      const start = opts.clip_start || "0";
      const end = opts.clip_end || "inf";
      args.push("--download-sections", `*${start}-${end}`);
    }

    if (opts.metadata_mode === "embed") {
      args.push("--embed-metadata");
      if (opts.embed_thumbnail && opts.mode !== "thumbnail") args.push("--embed-thumbnail");
      if (opts.embed_chapters) args.push("--embed-chapters");
      if (opts.embed_subtitles) {
        args.push("--embed-subs", "--sub-langs", opts.subtitle_langs);
      }
    } else if (opts.metadata_mode === "strip") {
      args.push("--no-embed-metadata", "--no-embed-thumbnail", "--no-embed-chapters");
    }

    if (opts.sponsorblock_remove) {
      args.push("--sponsorblock-remove", "sponsor,intro,outro,selfpromo");
    }

    const outputTpl = opts.subfolder
      ? `${opts.subfolder}/${filenameTemplateToYtDlp(opts.filename_template)}`
      : filenameTemplateToYtDlp(opts.filename_template);
    args.push("-o", outputTpl);
    args.push("--", target);

    return args.map(shellQuote).join(" ");
  }

  function sanitizeFilenamePart(value) {
    return sanitizeText(value, 120)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
      .replace(/\s+/g, " ")
      .replace(/\.+$/, "")
      .trim();
  }

  function buildSuggestedFilename(rawOptions, rawMetaHint, ext) {
    const opts = normalizeDownloadOptions(rawOptions);
    const meta = sanitizeMetaHint(rawMetaHint);
    const safeExt = (ext || opts.container || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
    let base = "";

    if (opts.filename_template === "random") {
      const token = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0");
      base = `media_${token}`;
    } else if (opts.filename_template === "artist_title" && meta.artist && meta.title) {
      base = `${meta.artist} - ${meta.title}`;
    } else if (opts.filename_template === "uploader_title" && meta.artist && meta.title) {
      base = `${meta.artist} - ${meta.title}`;
    } else if (opts.filename_template === "date_title" && meta.title) {
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      base = `${date} - ${meta.title}`;
    } else {
      base = meta.title || "media";
    }

    const cleanBase = sanitizeFilenamePart(base) || "media";
    const filename = `${cleanBase}.${safeExt}`;
    return opts.subfolder ? `${opts.subfolder}/${filename}` : filename;
  }

  const api = {
    EXTENSION_ID,
    SLOWED_EXTENSION_ID,
    NATIVE_HOST_NAME,
    MAX_URL_LENGTH,
    MAX_HISTORY_ITEMS,
    SITES,
    MODES,
    CONTAINERS,
    VIDEO_CONTAINERS,
    AUDIO_CONTAINERS,
    QUALITIES,
    FPS_OPTIONS,
    CODECS,
    BITRATES,
    METADATA_MODES,
    PLAYLIST_MODES,
    FILENAME_TEMPLATES,
    DEFAULT_AUDIO_FX,
    DEFAULT_OPTIONS,
    QUICK_PRESETS,
    sanitizeUrl,
    cleanTrackingParams,
    detectSite,
    parseMediaInfo,
    upgradeTwitterImageUrl,
    sanitizeSubfolder,
    sanitizeTimestamp,
    sanitizeSubtitleLangs,
    formatTime,
    sanitizeAudioFx,
    sanitizeMetaHint,
    normalizeDownloadOptions,
    buildPingRequest,
    buildProbeRequest,
    buildCancelRequest,
    buildOpenFolderRequest,
    buildDownloadRequest,
    validateExternalFxMessage,
    shellQuote,
    buildFormatSelector,
    filenameTemplateToYtDlp,
    buildYtDlpCommand,
    buildSuggestedFilename
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.FirebloodDL = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
