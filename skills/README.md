# Fireblood Agent Skills

Standalone, ready-to-install Agent Skills for **Fireblood**, starting with the **Code-Mode Browser-Use MCP (`fireblood-mcp`)**.

## Available Skills

- [`fireblood-mcp/`](./fireblood-mcp/SKILL.md) — Guidance, `fb.*` JavaScript SDK reference, multi-step Code-Mode recipes, and setup configs for the pure-Blood `fireblood-mcp` stdio server (works with both Fireblood and Firefox).

## Install

Copy or symlink `skills/fireblood-mcp` into your agent client's skills directory.

### Symlink (recommended from a cloned repo)

```bash
# Antigravity / Gemini config
mkdir -p ~/.gemini/config/skills
ln -sfn "$(pwd)/skills/fireblood-mcp" ~/.gemini/config/skills/fireblood-mcp

# Generic agents directory
mkdir -p ~/.agents/skills
ln -sfn "$(pwd)/skills/fireblood-mcp" ~/.agents/skills/fireblood-mcp

# Claude Code
mkdir -p ~/.claude/skills
ln -sfn "$(pwd)/skills/fireblood-mcp" ~/.claude/skills/fireblood-mcp
```

### Copy (standalone, no repo needed)

```bash
mkdir -p ~/.gemini/config/skills
cp -r skills/fireblood-mcp ~/.gemini/config/skills/fireblood-mcp
```

### Windows (PowerShell)

```powershell
$dst = Join-Path $HOME ".gemini\config\skills\fireblood-mcp"
New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force "skills\fireblood-mcp" $dst
```

## MCP Client Configuration

After installing the skill, register the `fireblood-mcp` binary in your MCP client config. See [`fireblood-mcp/references/setup.md`](./fireblood-mcp/references/setup.md) and [`fireblood-mcp/examples/mcp_config.json`](./fireblood-mcp/examples/mcp_config.json).
