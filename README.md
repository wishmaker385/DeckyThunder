Hey, this is 100% AI slop btw. I'll cleanup this readme later but just know this was built entirely by Gemini with minimal steering on my part aside from feedback.
Curtrently tested in Bazzite on the AMD BC-250. I'll test this on a SteamDeck with SteamOS later.
# DeckyThunder (`decky-thunderstore`)

A **Decky Loader** plugin for SteamOS / Bazzite Game Mode that brings **`r2modman`-compatible Thunderstore mod management** directly into Steam Big Picture / Quick Access Menu (QAM).

Browse Thunderstore mods, manage profiles and share codes, auto-update outdated mods, and launch straight into modded games without leaving Game Mode—while sharing profiles, package caches, and configurations seamlessly with **`r2modman`**.

---

## Features

### 100% `r2modman` Compatible
- **Shared Storage:** Auto-detects `~/.config/r2modmanPlus-local` (AppImage / native) and `~/.var/app/io.github.ebkr.r2modmanPlus/config/r2modmanPlus-local` (Flatpak), or lets you browse to a custom location (such as an SD card).
- **Schema Parity:** Reads and writes standard `mods.yml` (`ManifestV2`) and `cache/<Package>/<Version>/` directories with proper desktop-user ownership (`chown` to `DECKY_USER`).
- **Bidirectional Toggling:** Enabling/disabling mods toggles `mods.yml` `enabled` state and uses each loader's native disable mechanism (`.old` renaming for BepInEx / MelonLoader / Shimloader / ReturnOfModding, `.lovelyignore` marker files for Lovely).
- **Multi-Loader Support:** Full pack installation, mod routing, proxy DLL syncing, toggling, config preservation, and Steam launch injection for:
  - **BepInEx / BepInEx IL2CPP** (`winhttp.dll` / `version.dll`, Doorstop v3 & v4)
  - **MelonLoader / Recursive MelonLoader** (`winhttp.dll` / `version.dll` / `dobby.dll`, `--melonloader.basedir`)
  - **Shimloader / UE4SS** (`dwmapi.dll` + `UE4SS.dll` + `UE4SS-settings.ini`, `--mod-dir` / `--pak-dir` / `--cfg-dir` / `--overlay-dir`)
  - **Lovely** (*Balatro*, `winmm.dll` / `version.dll`, `--mod-dir`, `.lovelyignore` toggling)
  - **ReturnOfModding** (*Hades II*, *Risk of Rain Returns*, `d3d12.dll` / `version.dll`, `--rom_modding_root_folder`)

### Automatic Steam Game Discovery
- Parses Steam `libraryfolders.vdf` and `appmanifest_*.acf` against Thunderstore's ecosystem schema (`schema/dev/latest/`) so your installed moddable Steam games appear automatically.

### Full-Screen Game Mode Mod Manager (`/decky-thunder`)
- **Installed Tab:**
  - Filter by name/author or status (`All`, `Updates Available`, `Enabled Only`, `Disabled Only`).
  - One-click **Enable All / Disable All** buttons (keeps modloader pack active while toggling plugins) plus **Update All** and per-mod **Update** buttons (preserving enabled/disabled state).
  - Toggle mods on/off or uninstall them while preserving user config files and ReturnOfModding cache folders.
- **Browse Thunderstore Tab:**
  - Search packages (with Enter or automatic debounced search), sort (`Most Downloaded`, `Highest Rated`, `Recently Updated`, `Name`), filter by game-specific **Categories** and package state (`All`, `Installed`, `Updates Available`, `Pinned`), and toggle NSFW visibility.
  - Recursive dependency resolution that installs latest active versions of dependencies and never downgrades already-installed higher versions.
  - **List View** and controller-navigable **Grid View** with **Show/Hide Mod Thumbnails** toggle (persisted across sessions).
- **Profiles & Codes Tab:**
  - Create, switch, and delete profiles.
  - **Import** and **Export** `r2modman` share codes (`.r2z` / `export.r2x` + profile config files via Thunderstore's `#r2modman` legacy profile API).
- **Settings Tab:**
  - Switch between Native/Flatpak/Custom `r2modmanPlus-local` folders, set default List/Grid & Thumbnail preferences, and force-refresh Thunderstore caches.

### Quick Access Menu (QAM) & Steam Launch Integration
- Switch the active game and profile (or quickly create a **New Profile**) right from the Decky sidebar.
- **Multi-Loader Launch Injection & Proxy Sync:** Auto-detects `packageLoader` and ships the exact proxy DLL (`winhttp.dll`, `version.dll`, `dwmapi.dll`, `winmm.dll`, `d3d12.dll`) plus loader runtime files (`doorstop_config.ini`, `.doorstop_version`, `UE4SS.dll`, `UE4SS-settings.ini`, `dobby.dll`) into the game directory, generating matching `WINEDLLOVERRIDES` and CLI flags (including Doorstop v3 vs v4 auto-detection).
- **Smart Launch Args Merge & Removal (`Apply Modded Args` / `Remove Modded Args`):** Merges `WINEDLLOVERRIDES` entries and loader CLI flags onto any existing launch options (preserving Lossless Scaling `~/lsfg`, Decky Framegen/DLSS wrappers, env vars, and custom flags without duplication) and updates Steam's live `AppDetails` store plus `userdata/*/config/localconfig.vdf`. Removing modded args strips only DeckyThunder's loader entries while keeping all other user args intact.
- **Launch Modded:** Syncs shims, applies launch options, closes side menus, and launches the game directly inside Game Mode.

---

## Requirements

- **Decky Loader** (`api_version: 1`, tested on Decky Loader `v4.0.0`) on SteamOS / Bazzite / Linux.
- Zero external Python packages required — `main.py` and `py_modules/` run on pure Python stdlib (`urllib.request`, `zipfile`, `json`, plus built-in VDF and YAML subset parsers when `vdf`/`PyYAML` are absent).
- Zero frontend build step required — `dist/index.js` is a standalone ES module using Decky's `SP_REACT`, `window.DFL`, and `window.__DECKY_SECRET_INTERNALS_...` runtime globals.

---

## Installation

### Option 1: From GitHub Releases (Recommended)
1. Download **`DeckyThunder-v0.2.0.zip`** from the [Releases page](https://github.com/wishmaker385/DeckyThunder/releases).
2. In Steam Game Mode, open **Decky -> Settings (gear icon) -> Developer** (enable Developer Mode if needed) and choose **Install Plugin from ZIP** (or paste the release ZIP URL into **Install Plugin from URL**).
3. Restart Decky Loader or your Steam session if prompted, then open **DeckyThunder** in the Quick Access Menu (`...`).

### Option 2: From Source (Manual / SSH Copy)
1. Copy the plugin directory to Decky's plugins folder (requiring root ownership for `flags: ["root"]`):
   ```bash
   sudo mkdir -p ~/homebrew/plugins/decky-thunderstore
   sudo cp -r plugin.json package.json main.py py_modules dist README.md docs ~/homebrew/plugins/decky-thunderstore/
   sudo chown -R root:root ~/homebrew/plugins/decky-thunderstore
   ```
2. Restart Decky Loader:
   ```bash
   sudo systemctl restart plugin_loader
   ```
3. Open the **Decky** Quick Access Menu (`...` button) -> **DeckyThunder**.

---

## Project Structure

```text
decky-thunderstore/
├── plugin.json                 # Decky manifest (api_version: 1, flags: ["root"])
├── package.json                # Plugin package metadata
├── main.py                     # Async Decky Plugin entrypoint & RPC methods
├── dist/
│   └── index.js                # QAM sidebar + full-screen tabbed UI (/decky-thunder)
├── py_modules/
│   ├── utils.py                # Safe paths, user chown, atomic writes, HTTP/TLS, YAML & VDF parsers
│   ├── steam_library.py        # Steam libraryfolders.vdf, appmanifest_*.acf & localconfig.vdf I/O
│   ├── ecosystem.py            # Thunderstore schema/dev/latest cache & AppID mapping
│   ├── r2_store.py             # r2modmanPlus-local discovery, profiles & mods.yml CRUD
│   ├── thunderstore.py         # Package index cache, filters, dependency resolver & share codes
│   ├── installer.py            # Package downloader, multi-loader deployer, Update All & .r2z import/export
│   └── launcher.py             # Multi-loader proxy shim sync & Steam launch option builder
├── docs/
│   └── TECHNICAL_OUTLINE.md    # Detailed architecture & compatibility spec
└── README.md
```

---

## Troubleshooting

- **Game launches unmodded / vanilla after switching profiles:** Make sure you clicked **Apply Modded Args to Steam** or **Launch Modded** in the QAM after switching profiles so `localconfig.vdf` and Doorstop shims update to the new profile.
- **Sharing with `r2modman`:** If you run `r2modman` via Flatpak instead of the AppImage/native install, open **DeckyThunder -> Open Full Mod Manager -> Settings** and select the Flatpak `r2modmanPlus-local` path (or auto-detect on startup if only Flatpak exists).
- **Other loaders / Proton requirement:** Phase 1 supports **BepInEx / IL2CPP**, **MelonLoader / Recursive MelonLoader**, **Shimloader (UE4SS)**, **Lovely**, and **ReturnOfModding**. Note that Windows proxy DLL loaders running via Proton require the Windows Steam depot (Proton enabled in Steam Compatibility) rather than a Linux native build when a game offers both.
- **Games using unsupported specialty loaders:** Any remaining niche loaders (e.g., Northstar, GDWeave) display an informative warning banner for launch injection while still supporting browsing and profile tracking.

---

## Documentation

See [docs/TECHNICAL_OUTLINE.md](docs/TECHNICAL_OUTLINE.md) for the full architectural specification, `r2modman` `ManifestV2`/`.r2z` format details, and Steam CEF `CefV8` integration notes.
