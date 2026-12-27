---
name: fireblood-mcp
description: Control Fireblood or Firefox via the fireblood-mcp Code-Mode Browser-Use MCP server. Use for live JS-rendered pages, authenticated dashboards, interactive web forms, SPAs, multi-tab comparisons, DOM snapshots, and screenshots.
---

# Fireblood Code-Mode Browser-Use MCP (`fireblood-mcp`)

`fireblood-mcp` is a zero-FFI, pure-Blood JSON-RPC 2.0 stdio MCP server (`MCP_VERSION = 0.1.7`) that drives Fireblood or Firefox over Gecko Marionette v3. It exposes 4 surgical tools and an injected `fb.*` JavaScript SDK so you can execute complete multi-step workflows in a single round-trip.

## When to Use `fireblood-mcp` vs Static Fetch

- **Use `fireblood-mcp`** for JS-rendered SPAs, authenticated apps (reusing live Fireblood/Firefox logins), interactive forms (React/Next.js controlled inputs, `<select>`, `contenteditable`), infinite-scroll feeds, multi-tab comparisons, or visual screenshots.
- **Use static web search or `curl`** for plain documentation pages, public JSON APIs, raw files, or simple factual lookups that do not need a browser engine.

## Core Code-Mode Principle

Batch navigation, waits, clicks, typing, scrolling, and structured extraction into **one `browser_run` call** instead of chattering across 10 tool turns.

- Return only the compact JSON data you need — avoid dumping full `document.body.innerText` when you can extract structured arrays/objects.
- `browser_run` wraps your `code` inside an `async () => { ... }` function body and returns:
  `{ "ok": true, "url": "...", "title": "...", "result": <value|null> }`
  or `{ "ok": false, "url": "...", "title": "...", "error": "<message/stack>" }`.
- `browser_run` and `browser_snapshot` auto-start a headless session with live cookies if none is running.

## Sessions, Authentication, and Headless Mode

- **Authenticated (default `use_cookies: true`):** Safely clones live login state (`cookies.sqlite` + `-wal`/`-shm`, `permissions.sqlite`, `webappsstore.sqlite`, `cert9.db`, `key4.db`, `logins.json`, `storage.sqlite`) into an ephemeral temp profile under `$XDG_RUNTIME_DIR/fireblood-mcp/sess-<pid>-<seq>` (fallback `$TEMP` or `/tmp`). Never locks your open browser (`--no-remote`). Runs `sqlite3 ... "PRAGMA wal_checkpoint(TRUNCATE);"` on the copied `cookies.sqlite` when `sqlite3` is on `PATH`.
- **Clean anonymous (`use_cookies: false`):** Launches a fresh ephemeral profile with no copied cookies or auth files.
- **SPA token storage (`storage_domains`):** Pass substring filters such as `["github.com", "supabase.co"]` to also clone matching subdirectories from `<profile>/storage/default` (up to depth 6) for `localStorage` and `IndexedDB`.
- **Explicit profile (`profile_dir`):** Overrides `FIREBLOOD_MCP_PROFILE` and auto-discovery (`~/.fireblood/default`, `~/.mozilla/firefox` via `profiles.ini`, `%APPDATA%\Fireblood\Profiles\default`, `%APPDATA%\Mozilla\Firefox`).
- **Headless (default `headless: true`) vs visible (`headless: false`):** Headless is lower-RAM and cleaner (software WebRender, reduced motion, no autoplay, muted audio, no disk cache, telemetry disabled). Use `headless: false` only when visually debugging a flow.
- To customize `profile_dir`, `width`, or `height`, call `browser_session(action: "start", ...)` explicitly before `browser_run`.

## Tools Quick Reference

| Tool | Required | Key Parameters & Defaults |
|---|---|---|
| `browser_session` | `action` | `action`: `"start" \| "status" \| "close" \| "tabs" \| "new_tab" \| "switch_tab" \| "close_tab"`. Optional: `headless` (`true`), `use_cookies` (`true`), `storage_domains` (`string[]`), `profile_dir` (`string`), `handle` (`string`, for `switch_tab`), `width` (`1280`), `height` (`800`). |
| `browser_run` | `code` | `code` (async JS body). Optional: `url` (`string`), `headless` (`true`), `use_cookies` (`true`), `storage_domains` (`string[]`). |
| `browser_snapshot` | *(none)* | Optional: `url` (`string`), `max_elements` (`60`), `max_text_chars` (`4000`), `screenshot_path` (`string`, viewport PNG), `headless` (`true`), `use_cookies` (`true`). |
| `browser_cookies` | `action` | `action`: `"list" \| "set" \| "clear"`. Optional: `domain` (`string`), `name` (`string`), `value` (`string`), `path` (`"/"`), `secure` (`true`). **Note:** `list` currently invokes `WebDriver:GetCookies` for the active origin without server-side `domain` filtering; filter client-side if needed. |

## `fb.*` SDK Quick Reference

| Method | Purpose |
|---|---|
| `fb.resolve(target)` | Resolve `@e1`, `e1`, CSS selector, or element to `Element \| null` |
| `fb.snapshot(opts?)` | Tag visible interactive elements with `@e1..@eN` and return `{ url, title, viewport, elements, text }` |
| `fb.click(target)` | Scroll into view, focus, click; returns `{ clicked, tag, text }` |
| `fb.type(target, text, opts?)` | React/Next.js-safe value setter + `contenteditable`, dispatches `input`/`change`; `opts.clear` (`true`), `opts.enter` (`false`) |
| `fb.select(target, value)` | Set `<select>` value and dispatch `change`; returns `{ selected }` |
| `fb.scroll(dx=0, dy=600)` | Relative window scroll; returns `{ x, y }` |
| `fb.scrollTo(target)` | Instant scroll element to center; returns `{ x, y }` |
| `fb.waitFor(target, timeoutMs=8000)` | Poll every 100 ms for predicate fn, `@eN`, or selector |
| `fb.sleep(ms)` | Promise delay in milliseconds |
| `fb.text(selector?)` | Normalized `innerText` of element or `document.body` |
| `fb.links(filter?)` | Up to 100 `{ text, href }` entries, optionally filtered |

Full signatures, return shapes, and battle-tested multi-step recipes: [`references/fb-sdk.md`](./references/fb-sdk.md).
Installation, NixOS/Linux/Windows builds, MCP configs, and env vars: [`references/setup.md`](./references/setup.md).

## Mandatory Hygiene

- **Always close when finished:** Call `browser_session(action: "close")` at the end of a task so the browser process terminates and the ephemeral temp profile is deleted.
- **No CAPTCHA or anti-bot bypassing:** If a site presents a CAPTCHA, human verification, or bot gate, stop immediately and report it to the user.
- **Protect secrets:** Never print, log, commit, or copy sensitive cookie values, session tokens, or credentials from `browser_cookies(action: "list")` or `localStorage` into docs, chat summaries, or source files.
- **Ref invalidation:** Every `fb.snapshot()` clears previous `data-fb-ref` attributes and renumbers `@e1..@eN`; re-resolve after DOM reloads or new snapshots.
