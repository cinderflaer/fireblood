# `fireblood-mcp` Installation & Client Configuration

`fireblood-mcp` is a standalone, zero-FFI binary that speaks JSON-RPC 2.0 over stdio (supports both single-line NDJSON and `Content-Length` framing). It works with either **Fireblood** (`fireblood-browser`) or **Firefox**.

## 1. Install or Build `fireblood-mcp`

### Linux (Release Tarball)

Download the Linux release tarball from the repository's GitHub Releases page, extract `fireblood-mcp`, and place it on your `PATH` (for example `/usr/local/bin/fireblood-mcp` or `~/.local/bin/fireblood-mcp`) with executable permissions (`chmod +x`).

### Linux / NixOS

Ensure `fireblood-browser` (system path `/run/current-system/sw/lib/fireblood-runtime/bin/fireblood-browser`) or `firefox` is installed. If using the Nix flake devShell/package, put `fireblood-mcp` on `PATH` or reference its store path directly in your MCP config.

### Windows

Install `Fireblood-Setup-x64.exe` from Releases (or extract `fireblood-mcp.exe`). Default browser discovery checks:
- `C:\Program Files\Fireblood\runtime\fireblood-browser.exe`
- `C:\Program Files\Mozilla Firefox\firefox.exe`
- `%LOCALAPPDATA%\Programs\Fireblood\runtime\fireblood-browser.exe`

### Build from Source

From the repository root with Blood installed:

```bash
blood build fireblood_mcp.main --release --opt 3
```

## 2. Verify the Binary

```bash
fireblood-mcp --version
# Expected: fireblood-mcp 0.1.7

# Optional headless smoke test against a URL (defaults to https://example.com)
fireblood-mcp --self-test https://example.com

# Optional visible-window smoke test
fireblood-mcp --self-test https://example.com --visible
```

`--self-test` starts an ephemeral session, prints the session status JSON to stderr, executes `fb.snapshot({ max_elements: 15, max_text_chars: 400 })` to stdout, prints `cookies_json_len=<N>` to stderr, and cleanly closes the browser and temp profile.

## 3. Environment Variables

| Variable | Purpose | Default / Auto-Discovery Order |
|---|---|---|
| `FIREBLOOD_MCP_BROWSER` | Explicit path to `fireblood-browser` or `firefox` binary | 1. `/run/current-system/sw/lib/fireblood-runtime/bin/fireblood-browser`<br>2. `/usr/local/lib/fireblood-runtime/bin/fireblood-browser`<br>3. `/usr/bin/firefox`<br>4. `C:\Program Files\Fireblood\runtime\fireblood-browser.exe`<br>5. `C:\Program Files\Mozilla Firefox\firefox.exe`<br>6. `%LOCALAPPDATA%\Programs\Fireblood\runtime\fireblood-browser.exe`<br>7. `PATH`: `fireblood-browser`, `firefox`, `waterfox` |
| `FIREBLOOD_MCP_PROFILE` | Explicit source profile dir for cookie/auth cloning (overridden by `browser_session`'s `profile_dir` arg) | 1. `$HOME/.fireblood/default`<br>2. `$HOME/.mozilla/firefox` (via `profiles.ini`)<br>3. `%APPDATA%\Fireblood\Profiles\default`<br>4. `%APPDATA%\Mozilla\Firefox` (via `profiles.ini`) |
| `FIREBLOOD_ALLOC_SO` | Explicit path to `libbloodalloc.so` (fallback lookup: `$XDG_RUNTIME_DIR/fireblood/*/libbloodalloc.so`) | Optional; currently resolved by `profile.blood` helper (child browser process inherits the parent environment as-is) |

## 4. MCP Client Configuration

### Antigravity (`~/.gemini/antigravity/mcp_config.json`)

```json
{
  "mcpServers": {
    "fireblood": {
      "command": "fireblood-mcp",
      "args": []
    }
  }
}
```

### Claude Desktop

- Linux: `~/.config/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "fireblood": {
      "command": "fireblood-mcp",
      "args": [],
      "env": {
        "FIREBLOOD_MCP_BROWSER": "/run/current-system/sw/lib/fireblood-runtime/bin/fireblood-browser"
      }
    }
  }
}
```

### Cursor (`~/.cursor/mcp.json` or `.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "fireblood": {
      "command": "fireblood-mcp",
      "args": []
    }
  }
}
```

### Windsurf (`~/.codeium/windsurf/mcp_config.json`)

```json
{
  "mcpServers": {
    "fireblood": {
      "command": "fireblood-mcp",
      "args": []
    }
  }
}
```

### Windows Example (Explicit Paths)

```json
{
  "mcpServers": {
    "fireblood": {
      "command": "C:\\Program Files\\Fireblood\\fireblood-mcp.exe",
      "args": [],
      "env": {
        "FIREBLOOD_MCP_BROWSER": "C:\\Program Files\\Fireblood\\runtime\\fireblood-browser.exe"
      }
    }
  }
}
```

## 5. Troubleshooting

- **`no Fireblood/Firefox binary found (set FIREBLOOD_MCP_BROWSER)`:** Set `FIREBLOOD_MCP_BROWSER` in the MCP server's `env` block to the full path of `fireblood-browser` or `firefox`.
- **`timed out waiting for Gecko Marionette on 127.0.0.1:<port>`:** Wait timeout is 15 s. Verify the browser binary starts cleanly with `--headless --no-remote --marionette`.
- **Missing login session on an SPA:** Pass `storage_domains: ["your-domain.com"]` on `browser_session(action: "start", ...)` so `localStorage`/`IndexedDB` under `storage/default` are cloned alongside cookies.
- **SQLite WAL cookies look stale:** Ensure `sqlite3` is on `PATH` so `fireblood-mcp` can run `PRAGMA wal_checkpoint(TRUNCATE);` on the copied `cookies.sqlite`.
- **Temp profile location:** Ephemeral profiles live under `$XDG_RUNTIME_DIR/fireblood-mcp/sess-<pid>-<seq>` (or `$TEMP`, or `/tmp`). Stale directories from dead PIDs are swept automatically on the next session start.
