# `fb.*` Code-Mode JavaScript SDK Reference & Recipes

Injected automatically into every `browser_run` and `browser_snapshot` call via `WebDriver:ExecuteAsyncScript` (source: `mcp/src/codemode.blood`).

## Execution Model

- Your `code` runs as the body of an `async () => { ... }` function with `await` allowed.
- Default timeouts configured on session start: `script: 30000` ms, `pageLoad: 30000` ms (`pageLoadStrategy: "eager"`), `implicit: 0` ms.
- Return value must be JSON-serializable (`undefined` becomes `null`).
- Response envelope returned to the MCP client:
  - Success: `{ "ok": true, "url": "<location.href>", "title": "<document.title>", "result": <returnValue> }`
  - Error: `{ "ok": false, "url": "<location.href>", "title": "<document.title>", "error": "<err.stack || err>" }`

## Complete API Table

| Signature | Options / Defaults | Return Shape | Notes |
|---|---|---|---|
| `fb.resolve(target)` | `target`: `@eN`, `eN`, CSS selector string, or DOM `Element` | `Element \| null` | Returns `null` if falsy. Matches `[data-fb-ref="eN"]` for `@eN`/`eN`, otherwise `document.querySelector(s)`. |
| `fb.sleep(ms)` | `ms`: number (`Math.max(0, ms \| 0)`) | `Promise<void>` | Uses `setTimeout`. |
| `await fb.waitFor(target, timeoutMs = 8000)` | `target`: predicate function `() => truthy`, `@eN`, `eN`, or CSS selector | `Promise<Element \| any>` | Polls every `100` ms. Throws `Error("waitFor timed out: ...")` on expiry. |
| `fb.click(target)` | `target`: any `fb.resolve` target | `{ clicked: true, tag: string, text: string }` | Scrolls centered (`instant`), calls `focus()` if function, calls `click()`. `text` capped at 80 chars. Throws if missing. |
| `fb.type(target, text, opts = {})` | `opts.clear`: boolean (default `true`); `opts.enter`: boolean (default falsy) | `{ typed: true, len: number }` | Uses native `HTMLInputElement`/`HTMLTextAreaElement` prototype `value` setter for React/Next.js compatibility; sets `textContent` for `contentEditable`. Dispatches bubbling `input` and `change`. When `opts.enter` is truthy, dispatches `keydown`/`keypress`/`keyup` Enter (`keyCode: 13`) and calls `el.form.requestSubmit()` if present. |
| `fb.select(target, value)` | `value`: coerced via `String(value)` | `{ selected: string }` | Sets `el.value` and dispatches bubbling `change`. Throws if missing. |
| `fb.scroll(dx = 0, dy = 600)` | `dx`, `dy`: pixel deltas | `{ x: number, y: number }` | Calls `window.scrollBy(dx, dy)`. |
| `fb.scrollTo(target)` | `target`: any `fb.resolve` target | `{ x: number, y: number }` | Scrolls centered (`instant`). Throws if missing. |
| `fb.text(selector?)` | `selector`: optional `fb.resolve` target (defaults to `document.body`) | `string` | Normalizes `\n{3,}` to `\n\n` and trims. Returns `""` if selector not found. |
| `fb.links(filter?)` | `filter`: optional substring | `Array<{ text: string, href: string }>` | Max `100` links. Matches `href.includes(filter)` (case-sensitive) or `text.toLowerCase().includes(filter.toLowerCase())`. `text` capped at 120 chars. |
| `fb.snapshot(opts = {})` | `opts.max_elements` (`60`), `opts.max_text_chars` (`4000`) | `{ url, title, viewport: { w, h, scrollY }, elements, text }` | **Clears previous `[data-fb-ref]` attributes** before tagging. Scans `a[href],button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[role="tab"],[role="menuitem"],[contenteditable="true"]`. Skips hidden/zero-size elements (`width<2 \|\| height<2`, `visibility:hidden`, `display:none`, `opacity:0`). |

### `fb.snapshot()` Element Shape

Each entry in `elements` contains:
- `ref`: `"@e1"`, `"@e2"`, ...
- `tag`: lowercase tag name
- `rect`: `[x, y, width, height]` (rounded integers)
- Optional: `role`, `text` (max 120 chars), `href` (max 200 chars, `<a>` only), `type` (`<input>` only), `placeholder` (max 80 chars), `value` (max 80 chars; **redacted when `type === "password"`**).

---

## Code-Mode Recipes

### 1. Search & Structured Extraction (Single Round-Trip)

```json
{
  "url": "https://news.ycombinator.com",
  "code": "await fb.waitFor('.athing'); const items = [...document.querySelectorAll('.athing')].slice(0, 10).map((row, i) => { const a = row.querySelector('.titleline > a'); const sub = row.nextElementSibling?.querySelector('.score'); return { rank: i + 1, title: a?.innerText?.trim() || '', url: a?.href || '', score: sub?.innerText?.trim() || '0' }; }); return items;"
}
```

### 2. React / Next.js Controlled Form Submission

`fb.type` invokes the native value setter and dispatches bubbling `input` + `change` events so controlled state updates properly.

```json
{
  "url": "https://app.example.com/search",
  "code": "await fb.waitFor('input[type=\"search\"], input[name=\"q\"]'); fb.type('input[type=\"search\"], input[name=\"q\"]', 'fireblood', { clear: true, enter: true }); await fb.waitFor(() => document.querySelectorAll('[data-result]').length > 0, 10000); return { count: document.querySelectorAll('[data-result]').length, preview: fb.text('main').slice(0, 1200) };"
}
```

When choosing a `<select>` filter before submitting:

```js
fb.select('select[name="status"]', 'open');
fb.click('button[type="submit"]');
await fb.waitFor(() => !document.querySelector('[data-loading="true"]'));
return fb.snapshot({ max_elements: 30, max_text_chars: 1500 });
```

### 3. Authenticated Dashboard Inspection (Cookies + SPA Storage)

If the app keeps auth tokens in `localStorage` or `IndexedDB`, start the session with `storage_domains` first:

```json
// Tool: browser_session
{
  "action": "start",
  "headless": true,
  "use_cookies": true,
  "storage_domains": ["app.example.com"]
}
```

Then inspect and extract in one `browser_run`:

```json
// Tool: browser_run
{
  "url": "https://app.example.com/dashboard",
  "code": "await fb.waitFor('main', 10000); await fb.sleep(400); const loggedOut = /sign in|log in/i.test(location.pathname + ' ' + document.title); if (loggedOut) return { authenticated: false, url: location.href }; return { authenticated: true, title: document.title, links: fb.links('/projects').slice(0, 20), summary: fb.text('main').slice(0, 2000) };"
}
```

### 4. SPA Infinite-Scroll Pagination

Deduplicate rows by a stable key (`href` or `data-id`) and stop when growth stalls. Keep `script` timeout (30 s) in mind.

```json
{
  "url": "https://example.com/feed",
  "code": "await fb.waitFor('article'); const seen = new Map(); let stale = 0; for (let step = 0; step < 8 && stale < 2; step++) { const before = seen.size; for (const el of document.querySelectorAll('article')) { const a = el.querySelector('a[href]'); if (!a) continue; if (!seen.has(a.href)) seen.set(a.href, a.innerText.trim().slice(0, 120)); } if (seen.size === before) stale++; else stale = 0; fb.scroll(0, 1200); await fb.sleep(600); } return { total: seen.size, items: [...seen.entries()].map(([href, text]) => ({ text, href })) };"
}
```

### 5. Multi-Tab Comparison

Use `browser_session` tab actions to keep both pages open side-by-side:

1. `browser_run(url: "https://site-a.example/pricing", code: "await fb.waitFor('main'); return fb.text('main').slice(0, 1500);")`
2. `browser_session(action: "new_tab")` -> note returned tab handle.
3. `browser_session(action: "tabs")` -> verify handles if needed.
4. `browser_run(url: "https://site-b.example/pricing", code: "await fb.waitFor('main'); return fb.text('main').slice(0, 1500);")`
5. Switch back with `browser_session(action: "switch_tab", handle: "<handle-a>")` or close the extra tab with `browser_session(action: "close_tab")`.
6. Finish with `browser_session(action: "close")`.

### 6. Screenshot + DOM Snapshot Debugging

Use `browser_snapshot` when you need both clickable `@eN` refs and a viewport PNG (`full: false`):

```json
{
  "url": "https://example.com/checkout",
  "max_elements": 60,
  "max_text_chars": 2500,
  "screenshot_path": "/tmp/checkout-debug.png"
}
```

Then inspect `/tmp/checkout-debug.png` (confirm the file was created — `browser_snapshot` ignores write errors silently) and use the returned `@eN` refs in the next `browser_run`. Remember that calling `fb.snapshot()` inside `browser_run` resets all `@eN` refs.
