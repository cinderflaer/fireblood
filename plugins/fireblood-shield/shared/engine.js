/* Fireblood Shield — shared filter list parser, compiler, and matcher engine.
 * Works in Gecko MV2 extension contexts (globalThis.FirebloodShield) and Node.
 */
(function (root) {
  "use strict";

  const CAT_ADS = 1;
  const CAT_TRACKERS = 2;
  const CAT_MALWARE = 4;
  const CAT_ANNOYANCES = 8;

  const CAT_BITS = {
    ads: CAT_ADS,
    trackers: CAT_TRACKERS,
    malware: CAT_MALWARE,
    annoyances: CAT_ANNOYANCES,
    unbreak: 0,
  };

  const TYPE_BITS = {
    script: 1 << 0,
    image: 1 << 1,
    imageset: 1 << 1,
    stylesheet: 1 << 2,
    css: 1 << 2,
    xmlhttprequest: 1 << 3,
    xhr: 1 << 3,
    fetch: 1 << 3,
    sub_frame: 1 << 4,
    subdocument: 1 << 4,
    media: 1 << 5,
    font: 1 << 6,
    websocket: 1 << 7,
    ping: 1 << 8,
    beacon: 1 << 8,
    other: 1 << 9,
    main_frame: 1 << 10,
    document: 1 << 10,
    object: 1 << 11,
  };

  const FILTER_LISTS = [
    {
      id: "hagezi-pro",
      name: "HaGeZi Multi PRO",
      category: "ads",
      url: "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/pro-onlydomains.txt",
      format: "domains",
      enabledByDefault: true,
    },
    {
      id: "oisd-big",
      name: "OISD Big",
      category: "ads",
      url: "https://big.oisd.nl/domainswild2",
      format: "domains",
      enabledByDefault: true,
    },
    {
      id: "stevenblack",
      name: "StevenBlack Unified Hosts",
      category: "ads",
      url: "https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts",
      format: "hosts",
      enabledByDefault: true,
    },
    {
      id: "peter-lowe",
      name: "Peter Lowe's Ad & Tracking Servers",
      category: "ads",
      url: "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&showintro=0&mimetype=plaintext",
      format: "hosts",
      enabledByDefault: true,
    },
    {
      id: "easylist",
      name: "EasyList",
      category: "ads",
      url: "https://easylist.to/easylist/easylist.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "easyprivacy",
      name: "EasyPrivacy",
      category: "trackers",
      url: "https://easylist.to/easylist/easyprivacy.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "ubo-filters",
      name: "uBlock Origin Filters",
      category: "ads",
      url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "ubo-privacy",
      name: "uBlock Origin Privacy",
      category: "trackers",
      url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "ubo-badware",
      name: "uBlock Origin Badware",
      category: "malware",
      url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/badware.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "ubo-quick-fixes",
      name: "uBlock Origin Quick Fixes",
      category: "ads",
      url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "ubo-unbreak",
      name: "uBlock Origin Unbreak",
      category: "unbreak",
      url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/unbreak.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "adguard-base",
      name: "AdGuard Base Filter",
      category: "ads",
      url: "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters/filter_2_Base/filter.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "adguard-tracking",
      name: "AdGuard Tracking Protection",
      category: "trackers",
      url: "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters/filter_3_Spyware/filter.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "adguard-annoyances",
      name: "AdGuard Annoyances / Cookie Notices",
      category: "annoyances",
      url: "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters/filter_14_Annoyances/filter.txt",
      format: "abp",
      enabledByDefault: true,
    },
    {
      id: "urlhaus-malware",
      name: "URLHaus Malware Domains",
      category: "malware",
      url: "https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt",
      format: "domains",
      enabledByDefault: true,
    },
    {
      id: "fanboy-cookies",
      name: "Fanboy's Cookie Monster",
      category: "annoyances",
      url: "https://secure.fanboy.co.nz/fanboy-cookiemonster.txt",
      format: "abp",
      enabledByDefault: true,
    },
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    categories: {
      ads: true,
      trackers: true,
      malware: true,
      annoyances: true,
    },
    cosmeticEnabled: true,
    scriptletsEnabled: true,
    strictThirdParty: false,
    disabledLists: [],
    allowlistDomains: [],
    customRules: "",
  };

  const LOCAL_HOSTS = new Set([
    "localhost",
    "localhost.localdomain",
    "local",
    "broadcasthost",
    "ip6-localhost",
    "ip6-loopback",
    "ip6-localnet",
    "ip6-mcastprefix",
    "ip6-allnodes",
    "ip6-allrouters",
    "ip6-allhosts",
    "0.0.0.0",
    "127.0.0.1",
  ]);

  const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  const MULTI_PART_TLDS = new Set([
    "co.uk", "org.uk", "gov.uk", "ac.uk", "co.jp", "ne.jp", "or.jp",
    "com.au", "net.au", "org.au", "co.nz", "com.br", "com.mx", "com.cn",
    "com.tw", "co.kr", "co.in", "co.za", "com.tr", "com.ar", "com.sg",
    "com.hk", "co.id", "co.th", "com.pl", "com.ua", "com.ru",
  ]);

  function normalizeHost(raw) {
    if (typeof raw !== "string" || !raw) return "";
    let h = raw.trim().toLowerCase();
    if (!h) return "";
    const colon = h.indexOf(":");
    if (colon !== -1 && h[0] !== "[") {
      h = h.slice(0, colon);
    }
    while (h.endsWith(".")) {
      h = h.slice(0, -1);
    }
    return h;
  }

  function isValidDomain(domain) {
    if (!domain || domain.length > 253) return false;
    if (LOCAL_HOSTS.has(domain)) return false;
    return DOMAIN_RE.test(domain);
  }

  function extractBaseDomain(host) {
    if (!host) return "";
    const parts = host.split(".");
    if (parts.length <= 2) return host;
    const lastTwo = parts[parts.length - 2] + "." + parts[parts.length - 1];
    if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join(".");
    }
    return lastTwo;
  }

  function normalizeDomainList(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const h = normalizeHost(String(list[i] || ""));
      if (!h || seen.has(h)) continue;
      seen.add(h);
      out.push(h);
    }
    return out;
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const cats = src.categories && typeof src.categories === "object" ? src.categories : {};
    return {
      enabled: src.enabled !== false,
      categories: {
        ads: cats.ads !== false,
        trackers: cats.trackers !== false,
        malware: cats.malware !== false,
        annoyances: cats.annoyances !== false,
      },
      cosmeticEnabled: src.cosmeticEnabled !== false,
      scriptletsEnabled: src.scriptletsEnabled !== false,
      strictThirdParty: Boolean(src.strictThirdParty),
      disabledLists: Array.isArray(src.disabledLists)
        ? src.disabledLists.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim())
        : [],
      allowlistDomains: normalizeDomainList(src.allowlistDomains),
      customRules: typeof src.customRules === "string" ? src.customRules.slice(0, 262144) : "",
    };
  }

  function isSafeCssSelector(sel) {
    if (!sel || sel.length < 2 || sel.length > 240) return false;
    // Reject procedural/non-standard selectors and characters that could break CSS framing.
    if (
      sel.includes("{") ||
      sel.includes("}") ||
      sel.includes(";") ||
      sel.includes("<") ||
      sel.includes(">\n") ||
      sel.includes("/*") ||
      sel.includes(":-abp-") ||
      sel.includes(":has-text(") ||
      sel.includes(":upward(") ||
      sel.includes(":remove(") ||
      sel.includes(":style(") ||
      sel.includes(":matches-css(") ||
      sel.includes(":matches-path(") ||
      sel.includes(":xpath(") ||
      sel.includes(":nth-ancestor(") ||
      sel.includes(":min-text-length(") ||
      sel.includes(":watch-attr(")
    ) {
      return false;
    }
    return true;
  }

  const MAX_TOKEN_SCAN_LEN = 512;

  const CRITICAL_DOMAIN_PROTECT = new Set([
    "music.youtube.com",
    "googlevideo.com",
    "i.ytimg.com",
    "s.ytimg.com",
    "accounts.google.com",
    "jnn-pa.googleapis.com",
    "gemini.google.com",
    "drive.proton.me",
    "github.githubassets.com",
  ]);

  function isProtectedDomain(host) {
    if (!host) return false;
    if (CRITICAL_DOMAIN_PROTECT.has(host)) return true;
    return isHostEqualOrSub(host, "googlevideo.com");
  }

  function yieldTick() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function pruneSubdomains(domainInput) {
    const src = domainInput instanceof Set ? domainInput : new Set(domainInput || []);
    const result = new Set();
    for (const raw of src) {
      const dom = normalizeHost(raw);
      if (!dom) continue;
      let covered = false;
      let dot = dom.indexOf(".");
      while (dot !== -1) {
        const parent = dom.slice(dot + 1);
        if (src.has(parent) && parent.includes(".")) {
          covered = true;
          break;
        }
        dot = dom.indexOf(".", dot + 1);
      }
      if (!covered) {
        result.add(dom);
      }
    }
    return result;
  }

  async function pruneSubdomainsAsync(domainInput, chunkSize) {
    const src = domainInput instanceof Set ? domainInput : new Set(domainInput || []);
    const result = new Set();
    const limit = chunkSize > 0 ? chunkSize : 10000;
    let processed = 0;
    for (const raw of src) {
      const dom = normalizeHost(raw);
      if (dom) {
        let covered = false;
        let dot = dom.indexOf(".");
        while (dot !== -1) {
          const parent = dom.slice(dot + 1);
          if (src.has(parent) && parent.includes(".")) {
            covered = true;
            break;
          }
          dot = dom.indexOf(".", dot + 1);
        }
        if (!covered) result.add(dom);
      }
      processed += 1;
      if (processed % limit === 0) {
        await yieldTick();
      }
    }
    return result;
  }

  const SKIP_NETWORK_OPTIONS = [
    "redirect=",
    "redirect-rule=",
    "removeparam=",
    "csp=",
    "replace=",
    "urltransform=",
    "uritransform=",
    "header=",
    "permissions=",
    "badfilter",
    "domain=",
    "to=",
    "denyallow=",
    "from=",
    "method=",
    "match-case",
  ];

  const COSMETIC_ONLY_ALLOW_OPTIONS = new Set([
    "generichide",
    "ghide",
    "elemhide",
    "ehide",
    "specifichide",
    "shide",
    "genericblock",
    "gblock",
    "document",
    "doc",
    "popup",
    "popunder",
    "inline-script",
    "inline-font",
    "all",
  ]);

  function parseAbpOptions(optStr) {
    const out = {
      skip: false,
      thirdParty: false,
      firstPartyOnly: false,
      types: [],
      hasCosmeticOnlyAllow: false,
    };
    if (!optStr) return out;
    const parts = optStr.split(",");
    for (let i = 0; i < parts.length; i++) {
      const tok = parts[i].trim().toLowerCase();
      if (!tok) continue;
      if (tok === "important" || tok === "empty" || tok === "mp4") continue;
      if (tok === "third-party" || tok === "3p") {
        out.thirdParty = true;
        continue;
      }
      if (tok === "~third-party" || tok === "~3p" || tok === "first-party" || tok === "1p") {
        out.firstPartyOnly = true;
        continue;
      }
      if (COSMETIC_ONLY_ALLOW_OPTIONS.has(tok)) {
        out.hasCosmeticOnlyAllow = true;
        continue;
      }
      let shouldSkip = false;
      for (let j = 0; j < SKIP_NETWORK_OPTIONS.length; j++) {
        if (tok.startsWith(SKIP_NETWORK_OPTIONS[j])) {
          shouldSkip = true;
          break;
        }
      }
      if (shouldSkip) {
        out.skip = true;
        return out;
      }
      if (tok.startsWith("~")) {
        // Negated resource types are uncommon; skip to keep matcher conservative.
        out.skip = true;
        return out;
      }
      if (TYPE_BITS[tok]) {
        const canonical = tok === "xhr" || tok === "fetch"
          ? "xmlhttprequest"
          : tok === "subdocument"
            ? "sub_frame"
            : tok === "beacon"
              ? "ping"
              : tok === "document"
                ? "main_frame"
                : tok === "css"
                  ? "stylesheet"
                  : tok === "imageset"
                    ? "image"
                    : tok;
        if (!out.types.includes(canonical)) out.types.push(canonical);
      } else {
        out.skip = true;
        return out;
      }
    }
    return out;
  }

  function parseListLineRange(lines, start, end, format, cat, isUnbreak, out) {
    const { blockDomains, allowDomains, patterns, cosmeticGeneric, cosmeticSite } = out;
    for (let i = start; i < end; i++) {
      let line = lines[i].trim();
      if (!line) continue;

      if (format === "domains") {
        if (line[0] === "#" || line[0] === "!" || line[0] === ";") continue;
        const hashIdx = line.indexOf("#");
        if (hashIdx !== -1) line = line.slice(0, hashIdx).trim();
        if (line.startsWith("*.")) line = line.slice(2);
        else if (line.startsWith(".")) line = line.slice(1);
        const dom = normalizeHost(line);
        if (!isValidDomain(dom)) continue;
        if (isUnbreak) allowDomains.push(dom);
        else blockDomains.push(dom);
        continue;
      }

      if (format === "hosts") {
        if (line[0] === "#" || line[0] === "!") continue;
        const hashIdx = line.indexOf("#");
        if (hashIdx !== -1) line = line.slice(0, hashIdx).trim();
        const cols = line.split(/\s+/);
        if (cols.length < 2) continue;
        const ip = cols[0];
        if (ip !== "0.0.0.0" && ip !== "127.0.0.1" && ip !== "::" && ip !== "::1") continue;
        for (let c = 1; c < cols.length; c++) {
          const dom = normalizeHost(cols[c]);
          if (!isValidDomain(dom)) continue;
          if (isUnbreak) allowDomains.push(dom);
          else blockDomains.push(dom);
        }
        continue;
      }

      // ABP / uBlock / AdGuard format
      if (line[0] === "!" || line[0] === "[") continue;

      // Cosmetic hiding rules (skip exceptions, procedural, scriptlets, HTML filters)
      if (
        line.includes("#@#") ||
        line.includes("#?#") ||
        line.includes("#@?#") ||
        line.includes("#%#") ||
        line.includes("#$#") ||
        line.includes("##+js(") ||
        line.includes("$$")
      ) {
        continue;
      }

      const hideIdx = line.indexOf("##");
      if (hideIdx !== -1) {
        const prefix = line.slice(0, hideIdx).trim();
        const sel = line.slice(hideIdx + 2).trim();
        if (!isSafeCssSelector(sel)) continue;
        if (!prefix) {
          cosmeticGeneric.push(sel);
        } else if (!prefix.includes("~") && !prefix.includes("*") && !prefix.includes("/")) {
          const hosts = prefix.split(",");
          for (let h = 0; h < hosts.length; h++) {
            const dom = normalizeHost(hosts[h]);
            if (!isValidDomain(dom)) continue;
            if (!cosmeticSite[dom]) cosmeticSite[dom] = [];
            cosmeticSite[dom].push(sel);
          }
        }
        continue;
      }

      let isAllow = isUnbreak;
      if (line.startsWith("@@")) {
        isAllow = true;
        line = line.slice(2);
      }

      // Skip regex network rules.
      if (line.length >= 2 && line[0] === "/" && line.lastIndexOf("/") > 0) {
        const lastSlash = line.lastIndexOf("/");
        if (lastSlash === line.length - 1 || line[lastSlash + 1] === "$") {
          continue;
        }
      }

      let optStr = "";
      const dollarIdx = line.lastIndexOf("$");
      if (dollarIdx !== -1) {
        optStr = line.slice(dollarIdx + 1);
        line = line.slice(0, dollarIdx);
      }

      const opts = parseAbpOptions(optStr);
      if (opts.skip) continue;
      if (opts.firstPartyOnly) continue;
      if (isAllow && opts.hasCosmeticOnlyAllow && !opts.types.length) continue;
      if (!isAllow && opts.hasCosmeticOnlyAllow) continue;

      if (!line) continue;

      // Pure domain rule: ||example.com^ or ||example.com
      if (line.startsWith("||")) {
        let body = line.slice(2);
        const isPureDomain = body.endsWith("^") || (!body.includes("/") && !body.includes("*") && !body.includes("?") && !body.includes("^"));
        if (isPureDomain) {
          const domCandidate = body.endsWith("^") ? body.slice(0, -1) : body;
          const dom = normalizeHost(domCandidate);
          if (isValidDomain(dom)) {
            if (!opts.thirdParty && opts.types.length === 0) {
              if (isAllow) allowDomains.push(dom);
              else blockDomains.push(dom);
            } else {
              const entry = { p: "||" + dom + "^", cat: isAllow ? "ads" : cat };
              if (opts.thirdParty) entry.tp = true;
              if (opts.types.length) entry.types = opts.types;
              if (isAllow) entry.allow = true;
              patterns.push(entry);
            }
            continue;
          }
        }
      }

      // URL substring/wildcard pattern rule.
      const cleanLiteral = line.replace(/^\|\|/, "").replace(/^\||\|$/g, "").replace(/[\^*]/g, "");
      if (cleanLiteral.length < 5) continue;
      if (line.length > 220) continue;

      const entry = { p: line, cat: isAllow ? "ads" : cat };
      if (opts.thirdParty) entry.tp = true;
      if (opts.types.length) entry.types = opts.types;
      if (isAllow) entry.allow = true;
      patterns.push(entry);
    }
  }

  function parseListText(text, format, category) {
    const out = {
      blockDomains: [],
      allowDomains: [],
      patterns: [],
      cosmeticGeneric: [],
      cosmeticSite: Object.create(null),
    };
    if (typeof text !== "string" || !text) return out;
    const cat = CAT_BITS[category] !== undefined ? category : "ads";
    const isUnbreak = cat === "unbreak";
    const lines = text.split(/\r?\n/);
    parseListLineRange(lines, 0, lines.length, format, cat, isUnbreak, out);
    return out;
  }

  async function parseListTextAsync(text, format, category, chunkSize) {
    const out = {
      blockDomains: [],
      allowDomains: [],
      patterns: [],
      cosmeticGeneric: [],
      cosmeticSite: Object.create(null),
    };
    if (typeof text !== "string" || !text) return out;
    const cat = CAT_BITS[category] !== undefined ? category : "ads";
    const isUnbreak = cat === "unbreak";
    const lines = text.split(/\r?\n/);
    const step = chunkSize > 0 ? chunkSize : 5000;
    for (let i = 0; i < lines.length; i += step) {
      const end = Math.min(i + step, lines.length);
      parseListLineRange(lines, i, end, format, cat, isUnbreak, out);
      if (end < lines.length) {
        await yieldTick();
      }
    }
    return out;
  }

  function extractIndexToken(rawPattern) {
    // Pick the best 4-char lowercase literal token for indexing.
    let best = "";
    const s = rawPattern.toLowerCase();
    // Split on ABP metacharacters so token is guaranteed to appear literally in matching URLs.
    const runs = s.replace(/^\|\|/, "").replace(/^\||\|$/g, "").split(/[\^*]/);
    const lowValue = new Set(["http", "ttps", "://w", "www.", ".com", ".net", ".org", "js?v", "/js/", "/css"]);
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (r.length < 4) continue;
      for (let j = 0; j <= r.length - 4; j++) {
        const tok = r.slice(j, j + 4);
        if (lowValue.has(tok)) continue;
        if (!best || (!/[./:?=&]/.test(tok) && /[./:?=&]/.test(best))) {
          best = tok;
          if (!/[./:?=&]/.test(best)) return best;
        }
      }
    }
    if (best) return best;
    for (let i = 0; i < runs.length; i++) {
      if (runs[i].length >= 4) return runs[i].slice(0, 4);
    }
    return "";
  }

  function compilePattern(entry) {
    if (!entry || typeof entry.p !== "string" || !entry.p) return null;
    const raw = entry.p;
    const lower = raw.toLowerCase();
    const cat = CAT_BITS[entry.cat] !== undefined && entry.cat !== "unbreak" ? entry.cat : "ads";
    const catBit = CAT_BITS[cat];
    let typesMask = 0;
    if (Array.isArray(entry.types)) {
      for (let i = 0; i < entry.types.length; i++) {
        typesMask |= TYPE_BITS[String(entry.types[i]).toLowerCase()] || 0;
      }
    }

    let anchorHost = "";
    let matchBody = lower;
    if (lower.startsWith("||")) {
      const after = lower.slice(2);
      if (after.endsWith("^") && after.indexOf("^") === after.length - 1 && !after.includes("/") && !after.includes("*")) {
        anchorHost = normalizeHost(after.slice(0, -1));
      } else {
        matchBody = after;
      }
    }

    let parts = null;
    let isAnchoredStart = false;
    let isAnchoredEnd = false;
    if (!anchorHost) {
      if (matchBody.startsWith("|")) {
        isAnchoredStart = true;
        matchBody = matchBody.slice(1);
      }
      if (matchBody.endsWith("|")) {
        isAnchoredEnd = true;
        matchBody = matchBody.slice(0, -1);
      }
      if (matchBody.includes("*") || matchBody.includes("^")) {
        parts = matchBody.split("*");
      }
    }

    return {
      p: raw,
      lower: matchBody,
      anchorHost,
      catBit,
      category: cat,
      thirdPartyOnly: Boolean(entry.tp),
      typesMask,
      allow: Boolean(entry.allow),
      parts,
      isAnchoredStart,
      isAnchoredEnd,
    };
  }

  function isHostEqualOrSub(host, target) {
    if (host === target) return true;
    const diff = host.length - target.length;
    return diff > 1 && host.endsWith(target) && host.charCodeAt(diff - 1) === 46;
  }

  function isSeparatorChar(code) {
    if (code === -1) return true;
    // Separator in ABP: anything except a-z, 0-9, _, -, ., %
    if (code >= 97 && code <= 122) return false; // a-z
    if (code >= 48 && code <= 57) return false; // 0-9
    if (code === 95 || code === 45 || code === 46 || code === 37) return false; // _ - . %
    return true;
  }

  function matchSegmentWithCaret(url, segment, fromPos) {
    if (!segment.includes("^")) {
      return url.indexOf(segment, fromPos);
    }
    const subParts = segment.split("^");
    let searchPos = fromPos;
    const limit = url.length;
    while (searchPos <= limit) {
      const first = subParts[0];
      const start = first ? url.indexOf(first, searchPos) : searchPos;
      if (start === -1) return -1;
      let cursor = start + first.length;
      let ok = true;
      for (let i = 1; i < subParts.length; i++) {
        const sepCode = cursor < limit ? url.charCodeAt(cursor) : -1;
        if (!isSeparatorChar(sepCode)) {
          ok = false;
          break;
        }
        cursor = cursor < limit ? cursor + 1 : cursor;
        const next = subParts[i];
        if (next) {
          if (!url.startsWith(next, cursor)) {
            ok = false;
            break;
          }
          cursor += next.length;
        }
      }
      if (ok) return start;
      searchPos = start + 1;
    }
    return -1;
  }

  function segmentEndLength(url, segment, startPos) {
    if (!segment.includes("^")) return segment.length;
    const subParts = segment.split("^");
    let cursor = startPos + subParts[0].length;
    for (let i = 1; i < subParts.length; i++) {
      if (cursor < url.length) cursor += 1;
      cursor += subParts[i].length;
    }
    return cursor - startPos;
  }

  function matchesCompiledPattern(pat, urlLower, host) {
    if (pat.anchorHost) {
      return isHostEqualOrSub(host, pat.anchorHost);
    }
    if (!pat.parts) {
      const idx = urlLower.indexOf(pat.lower);
      if (idx === -1) return false;
      if (pat.isAnchoredStart && idx !== 0) return false;
      if (pat.isAnchoredEnd && idx + pat.lower.length !== urlLower.length) return false;
      return true;
    }
    let pos = 0;
    const parts = pat.parts;
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      if (!seg) continue;
      const idx = matchSegmentWithCaret(urlLower, seg, pos);
      if (idx === -1) return false;
      if (i === 0 && pat.isAnchoredStart && idx !== 0) return false;
      const consumed = segmentEndLength(urlLower, seg, idx);
      if (i === parts.length - 1 && pat.isAnchoredEnd && idx + consumed !== urlLower.length) {
        return false;
      }
      pos = idx + consumed;
    }
    return true;
  }

  function buildEngine(pack, extraRulesText) {
    const domainMap = new Map();
    const allowDomainSet = new Set();
    const blockPatterns = [];
    const allowPatterns = [];
    const patternTokenIndex = new Map();
    const shortBlockPatterns = [];
    const anchorBlockMap = new Map();
    const allowTokenIndex = new Map();
    const shortAllowPatterns = [];
    const anchorAllowMap = new Map();
    const cosmeticGeneric = [];
    const cosmeticGenericAnnoyances = [];
    const cosmeticSite = new Map();
    const cosmeticSiteAnnoyances = new Map();
    const seenGeneric = new Set();
    const seenGenericAnn = new Set();
    let listsLoaded = 0;

    function addDomain(dom, bit) {
      const h = normalizeHost(dom);
      if (!h) return;
      domainMap.set(h, (domainMap.get(h) || 0) | bit);
    }

    function addPattern(entry) {
      const compiled = compilePattern(entry);
      if (!compiled) return;
      const isAllow = compiled.allow;
      const list = isAllow ? allowPatterns : blockPatterns;
      const idx = list.length;
      list.push(compiled);
      if (compiled.anchorHost) {
        const hostMap = isAllow ? anchorAllowMap : anchorBlockMap;
        let bucket = hostMap.get(compiled.anchorHost);
        if (!bucket) {
          bucket = [];
          hostMap.set(compiled.anchorHost, bucket);
        }
        bucket.push(idx);
        return;
      }
      const index = isAllow ? allowTokenIndex : patternTokenIndex;
      const shortList = isAllow ? shortAllowPatterns : shortBlockPatterns;
      const tok = extractIndexToken(compiled.p);
      if (tok && tok.length === 4) {
        let bucket = index.get(tok);
        if (!bucket) {
          bucket = [];
          index.set(tok, bucket);
        }
        bucket.push(idx);
      } else {
        shortList.push(idx);
      }
    }

    function addCosmeticGeneric(list, isAnnoyance) {
      if (!Array.isArray(list)) return;
      const target = isAnnoyance ? cosmeticGenericAnnoyances : cosmeticGeneric;
      const seen = isAnnoyance ? seenGenericAnn : seenGeneric;
      for (let i = 0; i < list.length; i++) {
        const sel = typeof list[i] === "string" ? list[i].trim() : "";
        if (!sel || seen.has(sel) || !isSafeCssSelector(sel)) continue;
        seen.add(sel);
        target.push(sel);
      }
    }

    function addCosmeticSite(obj, isAnnoyance) {
      if (!obj || typeof obj !== "object") return;
      const target = isAnnoyance ? cosmeticSiteAnnoyances : cosmeticSite;
      const keys = Object.keys(obj);
      for (let i = 0; i < keys.length; i++) {
        const dom = normalizeHost(keys[i]);
        const list = obj[keys[i]];
        if (!dom || !Array.isArray(list)) continue;
        let existing = target.get(dom);
        if (!existing) {
          existing = [];
          target.set(dom, existing);
        }
        for (let j = 0; j < list.length; j++) {
          const sel = typeof list[j] === "string" ? list[j].trim() : "";
          if (!sel || !isSafeCssSelector(sel) || existing.includes(sel)) continue;
          existing.push(sel);
        }
      }
    }

    if (pack && typeof pack === "object") {
      if (Array.isArray(pack.lists)) {
        listsLoaded = pack.lists.length;
      }

      if (pack.domains && typeof pack.domains === "object") {
        const cats = ["ads", "trackers", "malware", "annoyances"];
        for (let c = 0; c < cats.length; c++) {
          const name = cats[c];
          const bit = CAT_BITS[name];
          const arr = pack.domains[name];
          if (!Array.isArray(arr)) continue;
          for (let i = 0; i < arr.length; i++) {
            addDomain(arr[i], bit);
          }
        }
      }

      if (Array.isArray(pack.allowDomains)) {
        for (let i = 0; i < pack.allowDomains.length; i++) {
          const h = normalizeHost(pack.allowDomains[i]);
          if (h) allowDomainSet.add(h);
        }
      }

      if (Array.isArray(pack.patterns)) {
        for (let i = 0; i < pack.patterns.length; i++) {
          addPattern(pack.patterns[i]);
        }
      }

      if (pack.cosmetic && typeof pack.cosmetic === "object") {
        addCosmeticGeneric(pack.cosmetic.generic, false);
        addCosmeticGeneric(pack.cosmetic.genericAnnoyances, true);
        addCosmeticSite(pack.cosmetic.site, false);
        addCosmeticSite(pack.cosmetic.siteAnnoyances, true);
      } else {
        addCosmeticGeneric(pack.cosmeticGeneric, false);
        addCosmeticSite(pack.cosmeticSite, false);
      }
    }

    if (typeof extraRulesText === "string" && extraRulesText.trim()) {
      const parsed = parseListText(extraRulesText, "abp", "ads");
      for (let i = 0; i < parsed.blockDomains.length; i++) {
        addDomain(parsed.blockDomains[i], CAT_ADS);
      }
      for (let i = 0; i < parsed.allowDomains.length; i++) {
        allowDomainSet.add(parsed.allowDomains[i]);
      }
      for (let i = 0; i < parsed.patterns.length; i++) {
        addPattern(parsed.patterns[i]);
      }
      addCosmeticGeneric(parsed.cosmeticGeneric, false);
      addCosmeticSite(parsed.cosmeticSite, false);
    }

    let totalCosmetic = cosmeticGeneric.length + cosmeticGenericAnnoyances.length;
    for (const arr of cosmeticSite.values()) totalCosmetic += arr.length;
    for (const arr of cosmeticSiteAnnoyances.values()) totalCosmetic += arr.length;

    return {
      domainMap,
      allowDomainSet,
      blockPatterns,
      allowPatterns,
      patternTokenIndex,
      shortBlockPatterns,
      anchorBlockMap,
      allowTokenIndex,
      shortAllowPatterns,
      anchorAllowMap,
      _seenBlock: new Int32Array(blockPatterns.length),
      _seenAllow: new Int32Array(allowPatterns.length),
      _seenGen: 0,
      cosmeticGeneric,
      cosmeticGenericAnnoyances,
      cosmeticSite,
      cosmeticSiteAnnoyances,
      stats: {
        totalDomains: domainMap.size,
        totalAllowDomains: allowDomainSet.size,
        totalPatterns: blockPatterns.length + allowPatterns.length,
        totalCosmetic,
        listsLoaded,
      },
    };
  }

  function bitToCategory(bit) {
    if (bit & CAT_MALWARE) return "malware";
    if (bit & CAT_TRACKERS) return "trackers";
    if (bit & CAT_ADS) return "ads";
    if (bit & CAT_ANNOYANCES) return "annoyances";
    return "ads";
  }

  function isHostInAllowlist(host, list) {
    if (!host || !Array.isArray(list) || list.length === 0) return false;
    for (let i = 0; i < list.length; i++) {
      const target = list[i];
      if (target && isHostEqualOrSub(host, target)) return true;
    }
    return false;
  }

  function lookupDomainSet(host, set) {
    if (!host || !set || set.size === 0) return "";
    let candidate = host;
    for (;;) {
      if (set.has(candidate)) return candidate;
      const dot = candidate.indexOf(".");
      if (dot === -1) break;
      candidate = candidate.slice(dot + 1);
      if (!candidate.includes(".")) break;
    }
    return "";
  }

  function lookupDomainMap(host, map) {
    if (!host || !map || map.size === 0) return null;
    let candidate = host;
    for (;;) {
      const mask = map.get(candidate);
      if (mask !== undefined) {
        return { domain: candidate, mask };
      }
      const dot = candidate.indexOf(".");
      if (dot === -1) break;
      candidate = candidate.slice(dot + 1);
      if (!candidate.includes(".")) break;
    }
    return null;
  }

  function matchRequest(engine, req, rawSettings) {
    const NO_MATCH = { action: "none", category: "", rule: "" };
    if (!engine || !req || typeof req.url !== "string") return NO_MATCH;

    const url = req.url;
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      return NO_MATCH;
    }

    const settings = rawSettings && typeof rawSettings === "object" ? rawSettings : DEFAULT_SETTINGS;
    if (settings.enabled === false) {
      return { action: "allow", category: "", rule: "site-allowlist" };
    }

    const host = normalizeHost(req.host || "");
    const initiatorHost = normalizeHost(req.initiatorHost || "");
    const allowlist = Array.isArray(settings.allowlistDomains) ? settings.allowlistDomains : [];
    if (initiatorHost && isHostInAllowlist(initiatorHost, allowlist)) {
      return { action: "allow", category: "", rule: "site-allowlist" };
    }
    if (req.type === "main_frame" && host && isHostInAllowlist(host, allowlist)) {
      return { action: "allow", category: "", rule: "site-allowlist" };
    }

    const cats = settings.categories || DEFAULT_SETTINGS.categories;
    let enabledMask = 0;
    if (cats.ads !== false) enabledMask |= CAT_ADS;
    if (cats.trackers !== false) enabledMask |= CAT_TRACKERS;
    if (cats.malware !== false) enabledMask |= CAT_MALWARE;
    if (cats.annoyances !== false) enabledMask |= CAT_ANNOYANCES;

    const isMainFrame = req.type === "main_frame";
    const effectiveMask = isMainFrame ? (enabledMask & CAT_MALWARE) : enabledMask;
    if (effectiveMask === 0) return NO_MATCH;

    const isThirdParty = typeof req.isThirdParty === "boolean"
      ? req.isThirdParty
      : Boolean(initiatorHost && host && extractBaseDomain(host) !== extractBaseDomain(initiatorHost));
    const reqTypeBit = TYPE_BITS[String(req.type || "").toLowerCase()] || 0;
    const urlLower = url.toLowerCase();

    // 1. Allow always wins (domain unbreak + token-indexed @@ URL patterns).
    if (host) {
      const allowedDom = lookupDomainSet(host, engine.allowDomainSet);
      if (allowedDom) {
        return { action: "allow", category: "", rule: "@@||" + allowedDom + "^" };
      }
    }

    const gen = ((engine._seenGen | 0) + 1) | 0;
    engine._seenGen = gen === 0 ? 1 : gen;
    const activeGen = engine._seenGen;

    const allowPatterns = engine.allowPatterns;
    if (allowPatterns.length > 0) {
      const seenAllow = engine._seenAllow;
      if (seenAllow && activeGen === 1) seenAllow.fill(0);

      const anchorAllowMap = engine.anchorAllowMap;
      if (host && anchorAllowMap && anchorAllowMap.size > 0) {
        let candidate = host;
        for (;;) {
          const bucket = anchorAllowMap.get(candidate);
          if (bucket) {
            for (let j = 0; j < bucket.length; j++) {
              const pat = allowPatterns[bucket[j]];
              if (pat.thirdPartyOnly && !isThirdParty) continue;
              if (pat.typesMask !== 0 && reqTypeBit !== 0 && (pat.typesMask & reqTypeBit) === 0) continue;
              return { action: "allow", category: "", rule: "@@" + pat.p };
            }
          }
          const dot = candidate.indexOf(".");
          if (dot === -1) break;
          candidate = candidate.slice(dot + 1);
          if (!candidate.includes(".")) break;
        }
      }

      const allowIdx = engine.allowTokenIndex;
      const allowScanEnd = Math.min(urlLower.length - 4, MAX_TOKEN_SCAN_LEN);
      if (allowIdx && allowIdx.size > 0 && allowScanEnd >= 0) {
        for (let i = 0; i <= allowScanEnd; i++) {
          const bucket = allowIdx.get(urlLower.slice(i, i + 4));
          if (!bucket) continue;
          for (let j = 0; j < bucket.length; j++) {
            const idx = bucket[j];
            if (seenAllow) {
              if (seenAllow[idx] === activeGen) continue;
              seenAllow[idx] = activeGen;
            }
            const pat = allowPatterns[idx];
            if (pat.thirdPartyOnly && !isThirdParty) continue;
            if (pat.typesMask !== 0 && reqTypeBit !== 0 && (pat.typesMask & reqTypeBit) === 0) continue;
            if (matchesCompiledPattern(pat, urlLower, host)) {
              return { action: "allow", category: "", rule: "@@" + pat.p };
            }
          }
        }
      }
      const shortAllow = engine.shortAllowPatterns;
      if (shortAllow) {
        for (let i = 0; i < shortAllow.length; i++) {
          const pat = allowPatterns[shortAllow[i]];
          if (pat.thirdPartyOnly && !isThirdParty) continue;
          if (pat.typesMask !== 0 && reqTypeBit !== 0 && (pat.typesMask & reqTypeBit) === 0) continue;
          if (matchesCompiledPattern(pat, urlLower, host)) {
            return { action: "allow", category: "", rule: "@@" + pat.p };
          }
        }
      }
    }

    // 2. O(labels) domain suffix lookup.
    if (host && !isProtectedDomain(host)) {
      const hit = lookupDomainMap(host, engine.domainMap);
      if (hit) {
        const matchedMask = hit.mask & effectiveMask;
        if (matchedMask !== 0) {
          if (settings.strictThirdParty && !isThirdParty && (matchedMask & CAT_MALWARE) === 0) {
            return NO_MATCH;
          }
          return {
            action: "block",
            category: bitToCategory(matchedMask),
            rule: "||" + hit.domain + "^",
          };
        }
      }
    }

    // 3. Host-anchored & token-indexed URL pattern matching (zero-allocation generation array).
    const blockPatterns = engine.blockPatterns;
    const tokenIndex = engine.patternTokenIndex;
    const seenBlock = engine._seenBlock;
    if (seenBlock && activeGen === 1) seenBlock.fill(0);

    function checkIdx(idx) {
      if (seenBlock) {
        if (seenBlock[idx] === activeGen) return null;
        seenBlock[idx] = activeGen;
      }
      const pat = blockPatterns[idx];
      if (!pat) return null;
      const matchedMask = pat.catBit & effectiveMask;
      if (matchedMask === 0) return null;
      if (pat.thirdPartyOnly && !isThirdParty) return null;
      if (settings.strictThirdParty && !isThirdParty && pat.catBit !== CAT_MALWARE) return null;
      if (pat.typesMask !== 0 && reqTypeBit !== 0 && (pat.typesMask & reqTypeBit) === 0) return null;
      if (matchesCompiledPattern(pat, urlLower, host)) {
        return {
          action: "block",
          category: bitToCategory(matchedMask),
          rule: pat.p,
        };
      }
      return null;
    }

    const anchorBlockMap = engine.anchorBlockMap;
    if (host && !isProtectedDomain(host) && anchorBlockMap && anchorBlockMap.size > 0) {
      let candidate = host;
      for (;;) {
        const bucket = anchorBlockMap.get(candidate);
        if (bucket) {
          for (let j = 0; j < bucket.length; j++) {
            const res = checkIdx(bucket[j]);
            if (res) return res;
          }
        }
        const dot = candidate.indexOf(".");
        if (dot === -1) break;
        candidate = candidate.slice(dot + 1);
        if (!candidate.includes(".")) break;
      }
    }

    const blockScanEnd = Math.min(urlLower.length - 4, MAX_TOKEN_SCAN_LEN);
    if (tokenIndex && tokenIndex.size > 0 && blockScanEnd >= 0) {
      for (let i = 0; i <= blockScanEnd; i++) {
        const bucket = tokenIndex.get(urlLower.slice(i, i + 4));
        if (!bucket) continue;
        for (let j = 0; j < bucket.length; j++) {
          const res = checkIdx(bucket[j]);
          if (res) return res;
        }
      }
    }

    const shortList = engine.shortBlockPatterns;
    if (shortList) {
      for (let i = 0; i < shortList.length; i++) {
        const res = checkIdx(shortList[i]);
        if (res) return res;
      }
    }

    return NO_MATCH;
  }

  function getCosmeticCss(engine, rawHost, rawSettings) {
    if (!engine) return "";
    const settings = rawSettings && typeof rawSettings === "object" ? rawSettings : DEFAULT_SETTINGS;
    if (settings.enabled === false || settings.cosmeticEnabled === false) return "";

    const host = normalizeHost(rawHost || "");
    const allowlist = Array.isArray(settings.allowlistDomains) ? settings.allowlistDomains : [];
    if (host && isHostInAllowlist(host, allowlist)) return "";

    const includeAnnoyances = !settings.categories || settings.categories.annoyances !== false;
    const seen = new Set();
    const lines = [];

    function pushSelectors(arr) {
      if (!arr) return;
      for (let i = 0; i < arr.length; i++) {
        const sel = arr[i];
        if (!sel || seen.has(sel)) continue;
        seen.add(sel);
        lines.push(sel + " { display: none !important; }");
      }
    }

    pushSelectors(engine.cosmeticGeneric);
    if (includeAnnoyances) {
      pushSelectors(engine.cosmeticGenericAnnoyances);
    }

    if (host) {
      let candidate = host;
      for (;;) {
        pushSelectors(engine.cosmeticSite.get(candidate));
        if (includeAnnoyances && engine.cosmeticSiteAnnoyances) {
          pushSelectors(engine.cosmeticSiteAnnoyances.get(candidate));
        }
        const dot = candidate.indexOf(".");
        if (dot === -1) break;
        candidate = candidate.slice(dot + 1);
        if (!candidate.includes(".")) break;
      }
    }

    return lines.join("\n");
  }

  const api = {
    FILTER_LISTS,
    DEFAULT_SETTINGS,
    normalizeSettings,
    parseListText,
    parseListTextAsync,
    pruneSubdomains,
    pruneSubdomainsAsync,
    buildEngine,
    matchRequest,
    getCosmeticCss,
  };

  root.FirebloodShield = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
