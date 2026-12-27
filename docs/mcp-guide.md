# `fireblood-mcp` Guide (Code-Mode Browser-Use MCP)

`fireblood-mcp` is a standalone **Pure-Blood `v0.0.24`** MCP server (JSON-RPC 2.0 over stdio) that drives Fireblood or Firefox directly over **Gecko Marionette v3 TCP** — zero Node.js, zero Python, zero Playwright, zero FFI.

## Why Code Mode Beats 30-Tool Bloat

Traditional browser MCP servers expose 25–40 granular tools (`click`, `type`, `scroll`, `wait`, `get_text`, `get_links`, ...). Every simple workflow (search -> wait -> click result -> extract data) costs 5–10 LLM round-trips and floods the context window with repeated accessibility trees.

`fireblood-mcp` exposes **4 surgical tools**. Multi-step workflows run inside a single `browser_run` call using the injected async `fb.*` JavaScript SDK, returning only the JSON data the agent asks for.

## Wire Protocol & Lifecycle

### Marionette v3 TCP Framing (`mcp/src/marionette.blood`)
- Allocates an ephemeral loopback port (`127.0.0.1:0`) via `std.sys.Net.listen`.
- Speaks Marionette v3 length-prefixed JSON: `<byte_len>:<utf8_json>` (64 MiB safety cap per packet).
- Command frame: `[0, msgid, "WebDriver:...", params]`; reply frame: `[1, msgid, error, result]`.
- Uses `pageLoadStrategy: "eager"` and default timeouts `script: 30000`, `pageLoad: 30000`, `implicit: 0`.

### MCP Transport Framing (`mcp/src/main.blood`)
Supports both **NDJSON** (newline-delimited JSON starting with `{`) and **`Content-Length: N\r\n\r\n`** framing over stdin/stdout automatically. Implements `initialize`, `ping`, `tools/list`, and `tools/call`.

### Non-Locking Live Cookie Snapshot (`mcp/src/profile.blood`)
By default (`use_cookies: true`), `fireblood-mcp` locates your live profile (explicit `profile_dir` -> `$FIREBLOOD_MCP_PROFILE` -> `~/.fireblood/default` -> `~/.mozilla/firefox` default -> `%APPDATA%\Fireblood\Profiles\default` -> `%APPDATA%\Mozilla\Firefox` default) and **clones** auth files into an isolated ephemeral directory (`$XDG_RUNTIME_DIR/fireblood-mcp/sess-<pid>-<seq>`):
- Auth files copied: `cookies.sqlite` (`-wal`, `-shm`), `permissions.sqlite`, `webappsstore.sqlite` (`-wal`, `-shm`), `cert9.db`, `key4.db`, `logins.json`, `storage.sqlite`.
- Runs `sqlite3 cookies.sqlite "PRAGMA wal_checkpoint(TRUNCATE);"` on the **copy** (never touching your open browser's profile or lockfile).
- Optional `storage_domains`: copies matching subdirectories under `storage/default/` (up to depth 6) so `localStorage` and `IndexedDB` state carry over for specific apps.
- On startup, `sweep_stale_sessions()` removes any orphaned `sess-<pid>-<seq>` directories whose owner PID is no longer alive.

### Cleaner Low-RAM Headless Mode
Defaults to `headless: true` (`--headless --no-remote --marionette`). Generated `user.js` disables telemetry, captive-portal checks, SafeBrowsing pings, Pocket, crash restore, disk cache, process prelaunching, and forkserver; caps `dom.ipc.processCount.webIsolated=2` and `browser.sessionhistory.max_total_viewers=0`; and in headless mode sets `media.volume_scale="0.0"`, `ui.prefersReducedMotion=1`, `image.animation_mode="none"`, `media.autoplay.default=5`, and `gfx.webrender.software=true`.

## Tool Reference

### 1. `browser_session`
Start, inspect, manage tabs, or close the browser session.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `action` | `string` (required) | — | `"start"`, `"status"`, `"close"`, `"tabs"`, `"new_tab"`, `"switch_tab"`, `"close_tab"`. |
| `headless` | `boolean` | `true` | `true` = low-RAM headless mode; `false` = visible window. |
| `use_cookies` | `boolean` | `true` | Clone live Fireblood/Firefox cookies & auth state into the ephemeral profile. |
| `storage_domains` | `string[]` | `[]` | Optional domain substrings whose `storage/default/` dirs are also cloned. |
| `profile_dir` | `string` | auto | Explicit source profile path. |
| `handle` | `string` | — | Tab/window handle for `switch_tab`. |
| `width` / `height` | `integer` | `1280` / `800` | Initial window dimensions. |

### 2. `browser_run`
Execute an async JavaScript function body in one round-trip with the built-in `fb` SDK. Auto-starts a clean headless session if none is active.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `code` | `string` (required) | — | Async JS body. Return any JSON-serializable value. |
| `url` | `string` | — | Optional URL to navigate to before executing `code`. |
| `headless` | `boolean` | `true` | Used when auto-starting a session. |
| `use_cookies` | `boolean` | `true` | Used when auto-starting a session. |
| `storage_domains` | `string[]` | `[]` | Used when auto-starting a session. |

Returns `{ ok, url, title, result }` (or `{ ok: false, url, title, error }`).

### 3. `browser_snapshot`
Navigate (optional) and return a compact interactive DOM snapshot with clickable `@e1..@eN` refs, visible text, and an optional PNG screenshot written to disk.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `url` | `string` | — | Optional URL to navigate to first. |
| `max_elements` | `integer` | `60` | Maximum interactive elements returned. |
| `max_text_chars` | `integer` | `4000` | Maximum visible body text characters returned. |
| `screenshot_path` | `string` | — | Optional file path to save a viewport PNG via `WebDriver:TakeScreenshot`. |
| `headless` | `boolean` | `true` | Used when auto-starting a session. |
| `use_cookies` | `boolean` | `true` | Used when auto-starting a session. |

### 4. `browser_cookies`
Inspect or modify cookies in the active session via Marionette (`WebDriver:GetCookies`, `AddCookie`, `DeleteAllCookies`).

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `action` | `string` (required) | — | `"list"`, `"set"`, or `"clear"`. |
| `domain` | `string` | — | Domain for `set` (also exposed in schema for `list` filtering). |
| `name` / `value` | `string` | — | Cookie name and value for `set`. |
| `path` | `string` | `"/"` | Cookie path for `set`. |
| `secure` | `boolean` | `true` | Cookie `secure` flag for `set`. |

## Built-In `fb.*` JavaScript SDK (`mcp/src/codemode.blood`)

| Method | Signature | Behavior |
| --- | --- | --- |
| `fb.resolve` | `(target)` | Resolves `@e1` / `e1` refs (`[data-fb-ref="e1"]`), CSS selectors, or DOM elements. |
| `fb.snapshot` | `({ max_elements = 60, max_text_chars = 4000 })` | Clears stale `data-fb-ref`, tags visible interactive elements (`a[href], button, input, textarea, select, [role=...], [contenteditable="true"]`), returns `{ url, title, viewport, elements, text }`. |
| `fb.click` | `(target)` | `scrollIntoView` (instant center), `focus()`, `click()`. Returns `{ clicked, tag, text }`. |
| `fb.type` | `(target, text, { clear = true, enter = false })` | React/framework-compatible native value setter + `input`/`change` events; supports `contenteditable` and `enter` submission (`keydown`/`keypress`/`keyup` + `form.requestSubmit()`). |
| `fb.select` | `(target, value)` | Sets `<select>` value and dispatches `change`. |
| `fb.scroll` | `(dx = 0, dy = 600)` | Calls `window.scrollBy(dx, dy)`. Returns `{ x, y }`. |
| `fb.scrollTo` | `(target)` | Scrolls element into center of viewport. |
| `fb.waitFor` | `(target, timeoutMs = 8000)` | Polls every 100 ms until selector/ref/predicate function returns truthy. |
| `fb.sleep` | `(ms)` | Async delay promise. |
| `fb.text` | `(selector?)` | Returns normalized `innerText` of `selector` or `document.body`. |
| `fb.links` | `(filter?)` | Returns up to 100 `{ text, href }` entries matching optional substring filter. |

### Example `browser_run` Call

```json
{
  "url": "https://example.com",
  "code": "const snap = fb.snapshot({ max_elements: 20 }); const h1 = fb.text('h1'); return { h1, count: snap.elements.length, links: fb.links() };"
}
```

## CLI Flags & Environment Variables

```sh
fireblood-mcp                           # Run JSON-RPC 2.0 stdio server
fireblood-mcp --version                 # Print version (0.1.7)
fireblood-mcp --self-test [URL] [--visible]
```

| Environment Variable | Purpose |
| --- | --- |
| `FIREBLOOD_MCP_BROWSER` | Override browser binary path (otherwise auto-discovers Fireblood, Firefox, or Waterfox). |
| `FIREBLOOD_MCP_PROFILE` | Override default source profile directory for live cookie cloning. |
| `FIREBLOOD_ALLOC_SO` | Explicit path to `libbloodalloc.so` (if overriding runtime lookup). |

## Client Setup

### Antigravity / Claude Desktop / Cursor / Windsurf

Add `fireblood-mcp` as a stdio MCP server in your client's `mcpServers` JSON config:

```json
{
  "mcpServers": {
    "fireblood": {
      "command": "/path/to/fireblood-mcp",
      "args": []
    }
  }
}
```

On Windows:

```json
{
  "mcpServers": {
    "fireblood": {
      "command": "C:\\Program Files\\Fireblood\\fireblood-mcp.exe",
      "args": []
    }
  }
}
```

Restart the client; it should discover `browser_session`, `browser_run`, `browser_snapshot`, and `browser_cookies`.
