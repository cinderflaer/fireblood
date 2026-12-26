#!/usr/bin/env python3
"""Fetch, verify, unpack, and natively patch the Windows x64 Fireblood browser runtime.

Applies full Fireblood parity on Windows without compiling Gecko C++:
- Hardcoded bloody-fox branding icons, SVGs, wordmarks, and strings in omni.ja / browser/omni.ja
- Suppressed first-run welcome / release-notes tabs + disabled upstream updater
- Native Alt + scrollwheel tab switching (JSWindowActor + chrome wheel handler, zero plugin)
- Native idle-aware Gecko heap minimizer (FirebloodMemory.sys.mjs, 30s deferred init)
- AutoConfig mozilla.cfg defaults + bundled profile/theme assets
"""
import argparse
import hashlib
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

UPSTREAM_VERSION = "6.7.5"
UPSTREAM_URL = (
    f"https://cdn.waterfox.com/waterfox/releases/{UPSTREAM_VERSION}/"
    f"WINNT_x86_64/Waterfox%20Setup%20{UPSTREAM_VERSION}.exe"
)
UPSTREAM_SHA256 = "ae7806e7a61b668bb0ec7af13714179b794195626794852d0dfbfb5c8421643d"

WORDMARK_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="197" height="38" viewBox="0 0 197 38">\n'
    '  <text x="2" y="29" fill="context-fill #fbfbfe" '
    'font-family="system-ui, -apple-system, \'Segoe UI\', Roboto, sans-serif" '
    'font-size="30" font-weight="700" letter-spacing="-0.6">Fireblood</text>\n'
    "</svg>\n"
)

ALT_SCROLL_PARENT_JS = """\
export class FirebloodAltScrollParent extends JSWindowActorParent {
  receiveMessage(message) {
    if (message.name !== "Fireblood:AltScroll") {
      return;
    }
    const dir = message.data?.dir > 0 ? 1 : -1;
    const browser = this.browsingContext?.top?.embedderElement;
    const win = browser?.ownerGlobal;
    if (!win?.gBrowser?.tabContainer) {
      return;
    }
    const now = Date.now();
    if (now - (win.__fbAltScrollTs || 0) < 40) {
      return;
    }
    win.__fbAltScrollTs = now;
    win.gBrowser.tabContainer.advanceSelectedTab(dir, true);
  }
}
"""

ALT_SCROLL_CHILD_JS = """\
export class FirebloodAltScrollChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.type !== "wheel") {
      return;
    }
    if (!event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const delta =
      Math.abs(event.deltaY) >= Math.abs(event.deltaX)
        ? event.deltaY
        : event.deltaX;
    if (!delta) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.sendAsyncMessage("Fireblood:AltScroll", {
      dir: delta > 0 ? 1 : -1,
    });
  }
}
"""

MEMORY_JS = """\
const STARTUP_DEFER_MS = 30_000;
const IDLE_SECONDS = 45;
const MIN_COOLDOWN_MS = 180_000;

export const FirebloodMemory = {
  _initialized: false,
  _registeredIdle: false,
  _lastMinimizeMs: 0,
  _idleService: null,
  _deferTimer: null,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    try {
      Services.obs.addObserver(this, "quit-application");
      const timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
      this._deferTimer = timer;
      timer.initWithCallback(
        () => {
          this._deferTimer = null;
          if (this._registeredIdle) {
            return;
          }
          try {
            this._idleService = Cc[
              "@mozilla.org/widget/useridleservice;1"
            ].getService(Ci.nsIUserIdleService);
            this._idleService.addIdleObserver(this, IDLE_SECONDS);
            this._registeredIdle = true;
          } catch (_) {}
        },
        STARTUP_DEFER_MS,
        Ci.nsITimer.TYPE_ONE_SHOT
      );
    } catch (_) {}
  },

  _anyTabBusyOrFewTabs() {
    let tabs = 0;
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (!win?.gBrowser?.tabs) {
        continue;
      }
      for (const tab of win.gBrowser.tabs) {
        tabs += 1;
        if (tab.hasAttribute("busy")) {
          return true;
        }
      }
    }
    return tabs < 2;
  },

  observe(_subject, topic) {
    if (topic === "quit-application") {
      try {
        this._deferTimer?.cancel();
        this._deferTimer = null;
      } catch (_) {}
      try {
        if (this._registeredIdle) {
          this._idleService?.removeIdleObserver(this, IDLE_SECONDS);
          this._registeredIdle = false;
        }
      } catch (_) {}
      try {
        Services.obs.removeObserver(this, "quit-application");
      } catch (_) {}
      return;
    }
    if (topic !== "idle") {
      return;
    }
    const now = Date.now();
    if (now - this._lastMinimizeMs < MIN_COOLDOWN_MS) {
      return;
    }
    if (this._anyTabBusyOrFewTabs()) {
      return;
    }
    this._lastMinimizeMs = now;
    try {
      const mgr = Cc[
        "@mozilla.org/memory-reporter-manager;1"
      ].getService(Ci.nsIMemoryReporterManager);
      mgr.minimizeMemoryUsage(() => {});
    } catch (_) {}
  },
};
"""

MOZILLA_CFG = """\
// First line must be a comment
pref("xpinstall.signatures.required", false);
pref("privacy.exposeContentTitleInWindow", false);
pref("privacy.exposeContentTitleInWindow.pbm", false);
pref("toolkit.tabbox.switchByScrolling", true);
pref("mousewheel.with_alt.action", 0);
pref("ui.key.menuAccessKeyFocuses", false);
pref("browser.aboutwelcome.enabled", false);
pref("browser.startup.upgradeDialog.enabled", false);
pref("app.update.enabled", false);
pref("app.update.auto", false);
"""


def find_7z() -> str:
    for cand in ("7z", "7za", r"C:\Program Files\7-Zip\7z.exe"):
        found = shutil.which(cand)
        if found:
            return found
        if os.path.isfile(cand):
            return cand
    raise RuntimeError("7z executable not found on PATH or standard Windows location")


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def ensure_upstream_setup(cache_dir: pathlib.Path) -> pathlib.Path:
    cache_dir.mkdir(parents=True, exist_ok=True)
    dest = cache_dir / f"upstream-gecko-{UPSTREAM_VERSION}-win64.exe"
    if dest.is_file() and sha256_file(dest) == UPSTREAM_SHA256:
        print(f"Using cached upstream setup: {dest}")
        return dest
    print(f"Downloading {UPSTREAM_URL} ...")
    tmp = dest.with_suffix(".tmp")
    req = urllib.request.Request(UPSTREAM_URL, headers={"User-Agent": "Fireblood-Builder/0.1"})
    with urllib.request.urlopen(req, timeout=180) as resp, tmp.open("wb") as out:
        shutil.copyfileobj(resp, out)
    got = sha256_file(tmp)
    if got != UPSTREAM_SHA256:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"SHA256 mismatch for upstream setup: got {got}, expected {UPSTREAM_SHA256}")
    tmp.replace(dest)
    print(f"Verified upstream setup SHA256: {got}")
    return dest


def render_png(master_png: pathlib.Path, out_path: pathlib.Path, w: int, h: int) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        from PIL import Image

        with Image.open(master_png) as img:
            resized = img.convert("RGBA").resize((w, h), Image.Resampling.LANCZOS)
            resized.save(out_path, format="PNG", optimize=True)
            return
    except ImportError:
        pass
    magick = shutil.which("magick")
    if magick:
        subprocess.run([magick, str(master_png), "-resize", f"{w}x{h}!", str(out_path)], check=True)
        return
    raise RuntimeError("Neither Pillow (PIL) nor ImageMagick (magick) available for PNG resizing")


def unpack_omni_7z(sevenz: str, ja_path: pathlib.Path, dest: pathlib.Path) -> list[str]:
    dest.mkdir(parents=True, exist_ok=True)
    # Extract original entry order via 7z -slt (falls back to unzip -Z1 if available).
    order: list[str] = []
    ls = subprocess.run([sevenz, "l", "-slt", str(ja_path)], capture_output=True, text=True)
    for line in ls.stdout.splitlines():
        if line.startswith("Path = "):
            rel = line[7:].strip().replace("\\", "/")
            if rel and rel != str(ja_path).replace("\\", "/") and not rel.endswith("/"):
                order.append(rel)

    proc = subprocess.run([sevenz, "x", "-y", str(ja_path), f"-o{dest}"], capture_output=True, text=True)
    if not (dest / "chrome.manifest").is_file():
        # Fallback to unzip if 7z rejected Mozilla's optimized omni.ja preamble.
        unzip = shutil.which("unzip")
        if unzip:
            uproc = subprocess.run([unzip, "-q", str(ja_path), "-d", str(dest)])
            if uproc.returncode not in (0, 1, 2) or not (dest / "chrome.manifest").is_file():
                raise RuntimeError(f"Failed to unpack {ja_path} (7z={proc.returncode}, unzip={uproc.returncode})")
        else:
            raise RuntimeError(f"7z failed ({proc.returncode}) on {ja_path}: {proc.stderr[:400]}")
    return order


def repack_omni_store(src_dir: pathlib.Path, ja_path: pathlib.Path, orig_order: list[str]) -> None:
    tmp_ja = ja_path.with_suffix(".ja.new")
    if tmp_ja.exists():
        tmp_ja.unlink()
    seen: set[str] = set()
    ordered: list[str] = []
    for rel in orig_order:
        p = src_dir / rel
        if p.is_file() and rel not in seen:
            seen.add(rel)
            ordered.append(rel)
    for p in sorted(src_dir.rglob("*")):
        if p.is_file():
            rel = p.relative_to(src_dir).as_posix()
            if rel not in seen:
                seen.add(rel)
                ordered.append(rel)
    with zipfile.ZipFile(tmp_ja, "w", compression=zipfile.ZIP_STORED) as zf:
        for rel in ordered:
            zf.write(src_dir / rel, arcname=rel)
    tmp_ja.replace(ja_path)


def replace_brand_text(text: str) -> str:
    return text.replace("Waterfox", "Fireblood").replace("BrowserWorks", "Fireblood")


def patch_runtime(repo_root: pathlib.Path, runtime_dir: pathlib.Path, work_base: pathlib.Path, sevenz: str) -> None:
    logo_svg = repo_root / "assets" / "fireblood-logo.svg"
    master_png = repo_root / "assets" / "fireblood-512.png"
    logo_ico = repo_root / "assets" / "fireblood.ico"

    # 1. Patch application.ini
    app_ini = runtime_dir / "application.ini"
    if app_ini.is_file():
        ini = app_ini.read_text(encoding="utf-8", errors="replace")
        ini = ini.replace("Vendor=BrowserWorks", "Vendor=Fireblood")
        ini = ini.replace("Name=Waterfox", "Name=Fireblood")
        ini = ini.replace("RemotingName=waterfox", "RemotingName=fireblood")
        ini = ini.replace("Profile=Waterfox", "Profile=Fireblood")
        app_ini.write_text(ini, encoding="utf-8")

    # 2. Replace default window icons and Windows Start Menu tile PNGs
    icon_dir = runtime_dir / "browser" / "chrome" / "icons" / "default"
    if icon_dir.is_dir():
        for ico in icon_dir.glob("*.ico"):
            shutil.copyfile(logo_ico, ico)
        for sz in (16, 22, 24, 32, 48, 64, 128, 256):
            p = icon_dir / f"default{sz}.png"
            if p.exists():
                render_png(master_png, p, sz, sz)

    ve_dir = runtime_dir / "browser" / "VisualElements"
    if ve_dir.is_dir():
        for fname, sz in (
            ("VisualElements_150.png", 150),
            ("VisualElements_70.png", 70),
            ("PrivateBrowsing_150.png", 150),
            ("PrivateBrowsing_70.png", 70),
        ):
            p = ve_dir / fname
            if p.exists():
                render_png(master_png, p, sz, sz)

    # 3. Patch browser/omni.ja
    browser_ja = runtime_dir / "browser" / "omni.ja"
    bwork = work_base / "browser-omni"
    b_order = unpack_omni_7z(sevenz, browser_ja, bwork)

    branding_dir = bwork / "chrome" / "browser" / "content" / "branding"
    if branding_dir.is_dir():
        shutil.copyfile(logo_svg, branding_dir / "about-logo.svg")
        for wm in ("about-wordmark.svg", "firefox-wordmark.svg"):
            p = branding_dir / wm
            if p.exists():
                p.write_text(WORDMARK_SVG, encoding="utf-8")
        if (branding_dir / "document.ico").exists():
            shutil.copyfile(logo_ico, branding_dir / "document.ico")
        png_sizes = {
            "about-logo.png": (192, 192),
            "about-logo@2x.png": (384, 384),
            "about-logo-private.png": (192, 192),
            "about-logo-private@2x.png": (384, 384),
            "about.png": (236, 236),
            "icon16.png": (16, 16),
            "icon32.png": (32, 32),
            "icon48.png": (48, 48),
            "icon64.png": (64, 64),
            "icon128.png": (128, 128),
        }
        for fname, (w, h) in png_sizes.items():
            p = branding_dir / fname
            if p.exists():
                render_png(master_png, p, w, h)

    for extra_svg in (
        bwork / "chrome" / "browser" / "skin" / "classic" / "browser" / "lepton" / "identity-icons-brand.svg",
        bwork / "chrome" / "devtools" / "skin" / "images" / "aboutdebugging-firefox-logo.svg",
    ):
        if extra_svg.exists():
            shutil.copyfile(logo_svg, extra_svg)

    for ftl in bwork.glob("localization/*/branding/brand.ftl"):
        ftl.write_text(replace_brand_text(ftl.read_text(encoding="utf-8", errors="replace")), encoding="utf-8")
    for ftl in bwork.glob("localization/*/browser/waterfox/*.ftl"):
        ftl.write_text(replace_brand_text(ftl.read_text(encoding="utf-8", errors="replace")), encoding="utf-8")
    for prop in bwork.glob("chrome/*/locale/branding/brand.properties"):
        prop.write_text(replace_brand_text(prop.read_text(encoding="utf-8", errors="replace")), encoding="utf-8")

    fb_js = bwork / "defaults" / "preferences" / "firefox-branding.js"
    if fb_js.is_file():
        fb_js.write_text(
            'pref("startup.homepage_override_url", "");\n'
            'pref("startup.homepage_welcome_url", "");\n'
            'pref("startup.homepage_welcome_url.additional", "");\n'
            'pref("browser.startup.upgradeDialog.enabled", false);\n'
            'pref("app.update.enabled", false);\n'
            'pref("app.update.auto", false);\n'
            'pref("app.update.url.manual", "https://github.com/cinderflaer/fireblood/releases");\n'
            'pref("app.update.url.details", "https://github.com/cinderflaer/fireblood/releases");\n'
            'pref("app.releaseNotesURL", "https://github.com/cinderflaer/fireblood/releases");\n'
            'pref("app.releaseNotesURL.aboutDialog", "https://github.com/cinderflaer/fireblood/releases");\n'
            'pref("app.releaseNotesURL.prompt", "https://github.com/cinderflaer/fireblood/releases");\n'
            'pref("devtools.selfxss.count", 0);\n',
            encoding="utf-8",
        )

    modules_dir = bwork / "modules"
    (modules_dir / "FirebloodAltScrollParent.sys.mjs").write_text(ALT_SCROLL_PARENT_JS, encoding="utf-8")
    (modules_dir / "FirebloodAltScrollChild.sys.mjs").write_text(ALT_SCROLL_CHILD_JS, encoding="utf-8")
    (modules_dir / "FirebloodMemory.sys.mjs").write_text(MEMORY_JS, encoding="utf-8")

    glue_path = modules_dir / "WaterfoxGlue.sys.mjs"
    if not glue_path.is_file():
        raise RuntimeError("WaterfoxGlue.sys.mjs not found in browser/omni.ja")
    glue = glue_path.read_text(encoding="utf-8")

    init_anchor = 'Services.obs.addObserver(this, "browser-delayed-startup-finished");'
    if init_anchor not in glue:
        raise RuntimeError("observer registration anchor missing in WaterfoxGlue.sys.mjs")
    actor_reg = (
        'ChromeUtils.registerWindowActor("FirebloodAltScroll", {\n'
        '      parent: { esModuleURI: "resource:///modules/FirebloodAltScrollParent.sys.mjs" },\n'
        '      child: {\n'
        '        esModuleURI: "resource:///modules/FirebloodAltScrollChild.sys.mjs",\n'
        '        events: { wheel: { capture: true } },\n'
        '      },\n'
        '      allFrames: true,\n'
        '      includeChrome: false,\n'
        '      messageManagerGroups: ["browsers"],\n'
        '    });\n'
        '    try {\n'
        '      ChromeUtils.importESModule("resource:///modules/FirebloodMemory.sys.mjs").FirebloodMemory.init();\n'
        '    } catch (_) {}\n'
        '    ' + init_anchor
    )
    glue = glue.replace(init_anchor, actor_reg, 1)

    obs_anchor = "lazy.TreeTabsUI.onWindowOpened(subject);"
    if obs_anchor not in glue:
        raise RuntimeError("window-opened anchor missing in WaterfoxGlue.sys.mjs")
    chrome_wheel = (
        obs_anchor
        + '\n'
        + '        if (subject && !subject.__fbAltScrollBound) {\n'
        + '          subject.__fbAltScrollBound = true;\n'
        + '          subject.addEventListener(\n'
        + '            "wheel",\n'
        + '            event => {\n'
        + '              if (!event.altKey || event.ctrlKey || event.metaKey) {\n'
        + '                return;\n'
        + '              }\n'
        + '              const delta =\n'
        + '                Math.abs(event.deltaY) >= Math.abs(event.deltaX)\n'
        + '                  ? event.deltaY\n'
        + '                  : event.deltaX;\n'
        + '              if (!delta || !subject.gBrowser?.tabContainer) {\n'
        + '                return;\n'
        + '              }\n'
        + '              const now = Date.now();\n'
        + '              if (now - (subject.__fbAltScrollTs || 0) < 40) {\n'
        + '                return;\n'
        + '              }\n'
        + '              subject.__fbAltScrollTs = now;\n'
        + '              event.preventDefault();\n'
        + '              event.stopPropagation();\n'
        + '              subject.gBrowser.tabContainer.advanceSelectedTab(\n'
        + '                delta > 0 ? 1 : -1,\n'
        + '                true\n'
        + '              );\n'
        + '            },\n'
        + '            { capture: true, passive: false }\n'
        + '          );\n'
        + '        }'
    )
    glue = glue.replace(obs_anchor, chrome_wheel, 1)
    glue_path.write_text(glue, encoding="utf-8")

    repack_omni_store(bwork, browser_ja, b_order)

    # 4. Patch root omni.ja toolkit brand strings
    root_ja = runtime_dir / "omni.ja"
    if root_ja.is_file():
        rwork = work_base / "root-omni"
        r_order = unpack_omni_7z(sevenz, root_ja, rwork)
        for ftl in rwork.glob("localization/*/toolkit/branding/brandings.ftl"):
            ftl.write_text(replace_brand_text(ftl.read_text(encoding="utf-8", errors="replace")), encoding="utf-8")
        repack_omni_store(rwork, root_ja, r_order)

    # 5. Install AutoConfig defaults (mozilla.cfg) & disable upstream updater
    pref_dir = runtime_dir / "defaults" / "pref"
    pref_dir.mkdir(parents=True, exist_ok=True)
    (pref_dir / "autoconfig.js").write_text(
        'pref("general.config.filename", "mozilla.cfg");\n'
        'pref("general.config.obscure_value", 0);\n',
        encoding="utf-8",
    )
    (runtime_dir / "mozilla.cfg").write_text(MOZILLA_CFG, encoding="utf-8")

    for dead in (
        "updater.exe",
        "updater.ini",
        "update-settings.ini",
        "maintenanceservice_installer.exe",
        "default-browser-agent.exe",
        "waterfox.exe.sig",
        "waterfox.VisualElementsManifest.xml",
    ):
        p = runtime_dir / dead
        if p.exists():
            p.unlink()

    # 6. Rename main browser executable to fireblood-browser.exe
    wf_exe = runtime_dir / "waterfox.exe"
    fb_exe = runtime_dir / "fireblood-browser.exe"
    if wf_exe.is_file():
        wf_exe.replace(fb_exe)
    if not fb_exe.is_file():
        raise RuntimeError(f"Expected browser executable missing: {fb_exe}")


def main() -> int:
    ap = argparse.ArgumentParser(description="Build patched Fireblood Windows x64 runtime directory.")
    ap.add_argument("--out", required=True, help="Output staging root (creates runtime/ and assets/)")
    ap.add_argument("--cache", default="", help="Optional download cache directory")
    args = ap.parse_args()

    repo_root = pathlib.Path(__file__).resolve().parent.parent
    out_root = pathlib.Path(args.out).resolve()
    cache_dir = pathlib.Path(args.cache).resolve() if args.cache else (repo_root / "target" / "win-cache")
    sevenz = find_7z()

    setup_exe = ensure_upstream_setup(cache_dir)

    runtime_dir = out_root / "runtime"
    assets_dir = out_root / "assets"
    if runtime_dir.exists():
        shutil.rmtree(runtime_dir)
    if assets_dir.exists():
        shutil.rmtree(assets_dir)
    out_root.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="fireblood-win-rt-") as tmp_s:
        tmp = pathlib.Path(tmp_s)
        ext_dir = tmp / "extracted"
        subprocess.run([sevenz, "x", "-t7z", "-y", str(setup_exe), f"-o{ext_dir}"], check=True)
        core_dir = ext_dir / "core"
        if not core_dir.is_dir():
            raise RuntimeError(f"Expected core/ inside upstream setup archive (got {list(ext_dir.iterdir())})")
        shutil.move(str(core_dir), str(runtime_dir))
        patch_runtime(repo_root, runtime_dir, tmp / "omni-work", sevenz)

    assets_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(repo_root / "profiles" / "fireblood-user.js", assets_dir / "fireblood-user.js")
    shutil.copyfile(repo_root / "profiles" / "chrome" / "userChrome.css", assets_dir / "userChrome.css")
    shutil.copyfile(repo_root / "profiles" / "chrome" / "userContent.css", assets_dir / "userContent.css")
    shutil.copyfile(repo_root / "profiles" / "chrome" / "fireblood-logo.svg", assets_dir / "fireblood-logo.svg")
    shutil.copyfile(repo_root / "assets" / "fireblood.ico", assets_dir / "fireblood.ico")

    print(f"OK: staged Fireblood Windows runtime at {out_root}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
