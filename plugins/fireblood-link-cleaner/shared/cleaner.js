(function (root) {
  "use strict";

  const EXTENSION_ID = "fireblood-link-cleaner@fireblood.local";
  const MAX_URL_REGEX_LEN = 8192;
  const MAX_REDIRECT_DEPTH = 5;

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    cleanNavigation: true,
    cleanCopyShare: true,
    cleanAddressBar: true,
    unwrapRedirects: true,
    stripReferrals: true,
    blockPings: true,
    showToast: true,
    whitelistDomains: []
  });

  const BUILTIN_REDIRECTORS = [
    { match: /(^|\.)google\.[a-z.]+$/i, pathPrefix: "/url", params: ["q", "url"] },
    { match: /(^|\.)youtube\.com$/i, pathPrefix: "/redirect", params: ["q"] },
    { match: /(^|\.)l\.facebook\.com$/i, pathPrefix: "/l.php", params: ["u"] },
    { match: /(^|\.)l\.instagram\.com$/i, pathPrefix: "/", params: ["u"] },
    { match: /(^|\.)out\.reddit\.com$/i, pathPrefix: "/", params: ["url"] },
    { match: /(^|\.)steamcommunity\.com$/i, pathPrefix: "/linkfilter", params: ["u", "url"] },
    { match: /(^|\.)safelinks\.protection\.outlook\.com$/i, pathPrefix: "/", params: ["url"] },
    { match: /(^|\.)vk\.com$/i, pathPrefix: "/away.php", params: ["to"] },
    { match: /(^|\.)link\.zhihu\.com$/i, pathPrefix: "/", params: ["target"] }
  ];

  const CORE_ALLOWLIST_DOMAINS = [
    "accounts.google.com",
    "login.microsoftonline.com",
    "appleid.apple.com",
    "auth0.com",
    "login.yahoo.com",
    "id.atlassian.com"
  ];

  const CORE_ALLOWLIST_PATTERNS = [
    /\/oauth/i,
    /\/auth(?:\/|$|\?)/i,
    /\/login(?:\/|$|\?)/i,
    /\/signin(?:\/|$|\?)/i,
    /\/sso(?:\/|$|\?)/i,
    /\/saml/i,
    /\/callback(?:\/|$|\?)/i,
    /\/checkout(?:\/|$|\?)/i,
    /\/verify(?:\/|$|\?)/i
  ];

  function safeRegex(pattern, flags) {
    if (typeof pattern !== "string" || !pattern || pattern.length > 512) return null;
    try {
      return new RegExp(pattern, flags || "i");
    } catch (_) {
      return null;
    }
  }

  function safeHttpUrl(raw) {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_) {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed;
  }

  function hostMatches(hostname, domain) {
    const h = hostname.toLowerCase();
    const d = domain.toLowerCase();
    return h === d || h.endsWith(`.${d}`);
  }

  function tryDecodeUrlCandidate(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let candidate = raw.trim();
    let parsed = safeHttpUrl(candidate);
    if (parsed) return parsed.href;
    for (let i = 0; i < 2; i += 1) {
      try {
        const decoded = decodeURIComponent(candidate);
        if (decoded === candidate) break;
        candidate = decoded;
        parsed = safeHttpUrl(candidate);
        if (parsed) return parsed.href;
      } catch (_) {
        break;
      }
    }
    return null;
  }

  function compileProvider(name, raw) {
    if (!raw || typeof raw !== "object") return null;
    const urlPattern = safeRegex(raw.urlPattern, "i");
    if (!urlPattern) return null;
    const rules = Array.isArray(raw.rules)
      ? raw.rules.map((r) => safeRegex(`^(?:${r})$`, "i")).filter(Boolean)
      : [];
    const referralMarketing = Array.isArray(raw.referralMarketing)
      ? raw.referralMarketing.map((r) => safeRegex(`^(?:${r})$`, "i")).filter(Boolean)
      : [];
    const exceptions = Array.isArray(raw.exceptions)
      ? raw.exceptions.map((r) => safeRegex(r, "i")).filter(Boolean)
      : [];
    const rawRules = Array.isArray(raw.rawRules)
      ? raw.rawRules.map((r) => safeRegex(r, "gi")).filter(Boolean)
      : [];
    const redirections = Array.isArray(raw.redirections)
      ? raw.redirections.map((r) => safeRegex(r, "i")).filter(Boolean)
      : [];
    return {
      name,
      urlPattern,
      completeProvider: Boolean(raw.completeProvider),
      forceRedirection: Boolean(raw.forceRedirection),
      rules,
      referralMarketing,
      exceptions,
      rawRules,
      redirections
    };
  }

  function compileRules(clearUrlsData, adguardData) {
    const providers = [];
    if (clearUrlsData && typeof clearUrlsData.providers === "object") {
      for (const [name, raw] of Object.entries(clearUrlsData.providers)) {
        const compiled = compileProvider(name, raw);
        if (compiled) providers.push(compiled);
      }
    }

    const generalParams = new Set();
    const generalRegexes = [];
    const siteRules = new Map();
    const allowlistDomains = new Set(CORE_ALLOWLIST_DOMAINS);
    const allowlistPatterns = [...CORE_ALLOWLIST_PATTERNS];

    if (adguardData && typeof adguardData === "object") {
      if (Array.isArray(adguardData.generalParams)) {
        for (const p of adguardData.generalParams) {
          if (typeof p === "string" && p) generalParams.add(p.toLowerCase());
        }
      }
      if (Array.isArray(adguardData.generalRegexes)) {
        for (const r of adguardData.generalRegexes) {
          const re = safeRegex(r, "i");
          if (re) generalRegexes.push(re);
        }
      }
      if (adguardData.siteRules && typeof adguardData.siteRules === "object") {
        for (const [domain, rule] of Object.entries(adguardData.siteRules)) {
          if (!rule || typeof rule !== "object") continue;
          const params = new Set(
            Array.isArray(rule.params) ? rule.params.map((p) => String(p).toLowerCase()) : []
          );
          const regexes = Array.isArray(rule.regexes)
            ? rule.regexes.map((r) => safeRegex(r, "i")).filter(Boolean)
            : [];
          if (params.size > 0 || regexes.length > 0) {
            siteRules.set(domain.toLowerCase(), { params, regexes });
          }
        }
      }
      if (Array.isArray(adguardData.allowlistDomains)) {
        for (const d of adguardData.allowlistDomains) {
          if (typeof d === "string" && d) allowlistDomains.add(d.toLowerCase());
        }
      }
      if (Array.isArray(adguardData.allowlistPatterns)) {
        for (const p of adguardData.allowlistPatterns) {
          const re = safeRegex(p, "i");
          if (re) allowlistPatterns.push(re);
        }
      }
    }

    return {
      providerCount: providers.length,
      adguardParamCount: generalParams.size + generalRegexes.length,
      adguardSiteCount: siteRules.size,
      providers,
      generalParams,
      generalRegexes,
      siteRules,
      allowlistDomains,
      allowlistPatterns
    };
  }

  function isAllowlisted(parsedUrl, compiled, settings) {
    const host = parsedUrl.hostname.toLowerCase();
    const userList = settings && Array.isArray(settings.whitelistDomains) ? settings.whitelistDomains : [];
    for (const d of userList) {
      if (d && hostMatches(host, d)) return true;
    }
    for (const d of compiled.allowlistDomains) {
      if (hostMatches(host, d)) return true;
    }
    const href = parsedUrl.href;
    if (href.length <= MAX_URL_REGEX_LEN) {
      const pathAndQuery = parsedUrl.pathname + parsedUrl.search;
      for (const re of compiled.allowlistPatterns) {
        if (re.test(pathAndQuery)) return true;
      }
    }
    return false;
  }

  function tryBuiltinUnwrap(parsedUrl) {
    const host = parsedUrl.hostname.toLowerCase();
    for (const redir of BUILTIN_REDIRECTORS) {
      if (!redir.match.test(host)) continue;
      if (redir.pathPrefix !== "/" && !parsedUrl.pathname.startsWith(redir.pathPrefix)) continue;
      for (const param of redir.params) {
        const val = parsedUrl.searchParams.get(param);
        if (val) {
          const decoded = tryDecodeUrlCandidate(val);
          if (decoded) return decoded;
        }
      }
    }
    return null;
  }

  function matchingSiteRules(hostname, compiled) {
    const results = [];
    const parts = hostname.toLowerCase().split(".");
    for (let i = 0; i < parts.length - 1; i += 1) {
      const candidate = parts.slice(i).join(".");
      const rule = compiled.siteRules.get(candidate);
      if (rule) results.push(rule);
    }
    return results;
  }

  function cleanUrl(rawUrl, compiled, rawSettings) {
    const settings = Object.assign({}, DEFAULT_SETTINGS, rawSettings || {});
    if (!settings.enabled || !compiled) {
      return { url: rawUrl, changed: false, removedParams: [], unwrappedCount: 0, matchedProviders: [] };
    }
    let parsed = safeHttpUrl(rawUrl);
    if (!parsed) {
      return { url: rawUrl, changed: false, removedParams: [], unwrappedCount: 0, matchedProviders: [] };
    }

    const originalHref = parsed.href;
    if (isAllowlisted(parsed, compiled, settings)) {
      return { url: originalHref, changed: false, removedParams: [], unwrappedCount: 0, matchedProviders: [] };
    }

    const removedParams = [];
    const matchedProviders = [];
    let unwrappedCount = 0;

    // 1. Recursive redirect unwrapping (up to MAX_REDIRECT_DEPTH)
    if (settings.unwrapRedirects) {
      for (let depth = 0; depth < MAX_REDIRECT_DEPTH; depth += 1) {
        let nextUrl = tryBuiltinUnwrap(parsed);
        if (!nextUrl && parsed.href.length <= MAX_URL_REGEX_LEN) {
          for (const provider of compiled.providers) {
            if (provider.redirections.length === 0) continue;
            if (!provider.urlPattern.test(parsed.href)) continue;
            if (provider.exceptions.some((re) => re.test(parsed.href))) continue;
            for (const redirRe of provider.redirections) {
              const m = parsed.href.match(redirRe);
              if (m && m[1]) {
                const candidate = tryDecodeUrlCandidate(m[1]);
                if (candidate) {
                  nextUrl = candidate;
                  if (!matchedProviders.includes(provider.name)) matchedProviders.push(provider.name);
                  break;
                }
              }
            }
            if (nextUrl) break;
          }
        }
        if (!nextUrl) break;
        const nextParsed = safeHttpUrl(nextUrl);
        if (!nextParsed || nextParsed.href === parsed.href) break;
        parsed = nextParsed;
        unwrappedCount += 1;
        if (isAllowlisted(parsed, compiled, settings)) {
          return {
            url: parsed.href,
            changed: parsed.href !== originalHref,
            removedParams,
            unwrappedCount,
            matchedProviders
          };
        }
      }
    }

    // 2. ClearURLs rawRules & param rules
    let currentHref = parsed.href;
    const allowRegexes = currentHref.length <= MAX_URL_REGEX_LEN;
    const activeProviders = [];
    if (allowRegexes) {
      for (const provider of compiled.providers) {
        if (!provider.urlPattern.test(currentHref)) continue;
        if (provider.exceptions.some((re) => re.test(currentHref))) continue;
        activeProviders.push(provider);
        if (!matchedProviders.includes(provider.name)) matchedProviders.push(provider.name);
      }
    }

    for (const provider of activeProviders) {
      for (const rawRe of provider.rawRules) {
        rawRe.lastIndex = 0;
        const updated = currentHref.replace(rawRe, "");
        if (updated !== currentHref) {
          const check = safeHttpUrl(updated);
          if (check) {
            currentHref = check.href;
            parsed = check;
          }
        }
      }
    }

    // Re-parse search params cleanly and drop matching keys
    const keys = Array.from(parsed.searchParams.keys());
    if (keys.length > 0) {
      const domainRules = matchingSiteRules(parsed.hostname, compiled);
      const toDelete = new Set();

      for (const key of keys) {
        const lowerKey = key.toLowerCase();
        if (compiled.generalParams.has(lowerKey)) {
          toDelete.add(key);
          continue;
        }
        if (allowRegexes && compiled.generalRegexes.some((re) => re.test(key))) {
          toDelete.add(key);
          continue;
        }
        let matchedSite = false;
        for (const sr of domainRules) {
          if (sr.params.has(lowerKey)) {
            matchedSite = true;
            break;
          }
          if (allowRegexes && sr.regexes.some((re) => re.test(key))) {
            matchedSite = true;
            break;
          }
        }
        if (matchedSite) {
          toDelete.add(key);
          continue;
        }
        for (const provider of activeProviders) {
          if (provider.rules.some((re) => re.test(key))) {
            toDelete.add(key);
            break;
          }
          if (settings.stripReferrals && provider.referralMarketing.some((re) => re.test(key))) {
            toDelete.add(key);
            break;
          }
        }
      }

      for (const key of toDelete) {
        parsed.searchParams.delete(key);
        removedParams.push(key);
      }
    }

    const finalUrl = parsed.href;
    return {
      url: finalUrl,
      changed: finalUrl !== originalHref,
      removedParams,
      unwrappedCount,
      matchedProviders
    };
  }

  function cleanUrlsInText(text, compiled, settings) {
    if (typeof text !== "string" || !text) {
      return { text, cleanedCount: 0, removedParams: [], unwrappedCount: 0 };
    }
    const urlRegex = /https?:\/\/[^\s<>"'()[\]{}]+/gi;
    let cleanedCount = 0;
    let unwrappedCount = 0;
    const removedParams = [];

    const out = text.replace(urlRegex, (match) => {
      // Preserve trailing sentence punctuation
      let trailing = "";
      let core = match;
      while (/[.,;:!?]$/.test(core)) {
        trailing = core.slice(-1) + trailing;
        core = core.slice(0, -1);
      }
      const res = cleanUrl(core, compiled, settings);
      if (res.changed) {
        cleanedCount += 1;
        unwrappedCount += res.unwrappedCount;
        removedParams.push(...res.removedParams);
        return res.url + trailing;
      }
      return match;
    });

    return { text: out, cleanedCount, removedParams, unwrappedCount };
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const whitelist = Array.isArray(src.whitelistDomains)
      ? Array.from(new Set(src.whitelistDomains.map((d) => String(d).trim().toLowerCase()).filter(Boolean)))
      : [];
    return {
      enabled: src.enabled !== undefined ? Boolean(src.enabled) : DEFAULT_SETTINGS.enabled,
      cleanNavigation: src.cleanNavigation !== undefined ? Boolean(src.cleanNavigation) : DEFAULT_SETTINGS.cleanNavigation,
      cleanCopyShare: src.cleanCopyShare !== undefined ? Boolean(src.cleanCopyShare) : DEFAULT_SETTINGS.cleanCopyShare,
      cleanAddressBar: src.cleanAddressBar !== undefined ? Boolean(src.cleanAddressBar) : DEFAULT_SETTINGS.cleanAddressBar,
      unwrapRedirects: src.unwrapRedirects !== undefined ? Boolean(src.unwrapRedirects) : DEFAULT_SETTINGS.unwrapRedirects,
      stripReferrals: src.stripReferrals !== undefined ? Boolean(src.stripReferrals) : DEFAULT_SETTINGS.stripReferrals,
      blockPings: src.blockPings !== undefined ? Boolean(src.blockPings) : DEFAULT_SETTINGS.blockPings,
      showToast: src.showToast !== undefined ? Boolean(src.showToast) : DEFAULT_SETTINGS.showToast,
      whitelistDomains: whitelist
    };
  }

  function validateClearUrlsSchema(data) {
    if (!data || typeof data !== "object" || !data.providers || typeof data.providers !== "object") {
      return false;
    }
    const keys = Object.keys(data.providers);
    return keys.length >= 20;
  }

  const api = {
    EXTENSION_ID,
    DEFAULT_SETTINGS,
    compileRules,
    cleanUrl,
    cleanUrlsInText,
    normalizeSettings,
    validateClearUrlsSchema,
    hostMatches,
    safeHttpUrl
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.FirebloodLC = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
