# DeckyThunder — Technical Outline & Architecture

**DeckyThunder** (`decky-thunderstore`) is a Decky Loader plugin for SteamOS / Bazzite Game Mode that brings `r2modman`-compatible Thunderstore mod management directly into Steam Big Picture / Game Mode.

Unlike standalone Decky mod tools that invent their own folder layouts, DeckyThunder is **100% file- and schema-compatible with `r2modman`**, allowing users to seamlessly share profiles, cached packages, configs, and launch configurations between Desktop Mode (`r2modman`) and Game Mode (`DeckyThunder`).

---

## 1. Design Goals & Scope

### v1 Core Capabilities
1. **Shared `r2modman` Data Store:** Auto-detect native/AppImage (`~/.config/r2modmanPlus-local`) or Flatpak (`~/.var/app/io.github.ebkr.r2modmanPlus/config/r2modmanPlus-local`), plus allow a custom data directory override.
2. **Automatic Game & Ecosystem Detection:** Parse Steam `libraryfolders.vdf` + `appmanifest_*.acf` to detect installed Steam games and match their Steam AppID against Thunderstore's ecosystem schema (`schema/dev/latest/`).
3. **Profile Management:** List, create, select, delete, import (`r2modman` share code or local `.r2z`), and export (`r2modman` share code / `.r2z`) profiles with full `mods.yml` and `BepInEx/config/` parity.
4. **Thunderstore Browser & Dependency Installer:**
   - Fetch, cache locally, search, sort, and paginate per-community package listings (`/c/<community>/api/v1/package/`).
   - Resolve dependency trees recursively (`Namespace-Name-Version`), download packages into `<DataDir>/<Game>/cache/`, and deploy into the active profile following `ecosystem.json` `installRules`.
   - Enable/disable/uninstall mods cleanly, mirroring `r2modman`'s `.old` renaming + `mods.yml` `enabled` boolean.
5. **Multi-Loader Deployment & Steam Launch Integration:**
   - Resolves `modloaderPackages` from `ecosystem.json` and dispatches pack deployment, mod routing, toggling (`.old` vs `.lovelyignore`), uninstall cleanup/config preservation, and `.r2z` export pruning across **BepInEx / BepInEx IL2CPP**, **MelonLoader / Recursive MelonLoader**, **Shimloader (UE4SS)**, **Lovely**, and **ReturnOfModding**.
   - Auto-detects the shipped proxy DLL (`winhttp.dll`, `version.dll`, `dwmapi.dll`, `winmm.dll`, `d3d12.dll`), syncs loader root files (plus `UE4SS.dll`/`UE4SS-settings.ini` and Doorstop files) into the resolved Steam executable directory, and generates exact `WINEDLLOVERRIDES` + loader CLI flags (including Doorstop v3 vs v4 auto-detection from `.doorstop_version` and `linux_wrapper.sh` support).
   - Provide **Copy Launch Options**, **Apply Modded / Vanilla to Steam Properties** (`SteamClient.Apps.SetAppLaunchOptions`), and **Launch Modded Directly** (`SteamClient.Apps.RunGame`).

### Phase Roadmap
- **Phase 1 (Implemented):** Multi-loader Thunderstore parity across `bepinex`, `bepinex-il2cpp`, `melonloader`, `recursive-melonloader`, `shimloader`, `lovely`, and `return-of-modding`.
- **Phase 2+ (Planned):** Specialty loaders (e.g., Godot/GDWeave, Northstar) and additional mod sources such as GameBanana.

---

## 2. Shared Data Contract with `r2modman`

### 2.1 Directory Layout
```text
<r2modman_data_dir>/
  <internalFolderName>/            # e.g. BombRushCyberfunk
    cache/
      <Namespace-Name>/
        <x.y.z>/                   # Unpacked Thunderstore package cache
          manifest.json
          icon.png
          BepInExPack/ or plugins/...
    profiles/
      Default/
        mods.yml                   # Canonical list of ManifestV2 entries
        BepInEx/
          core/
          plugins/
          patchers/
          monomod/
          config/
        _state/                    # r2modman state tracking
      <CustomProfile>/
        mods.yml
        BepInEx/...
  exports/                         # Optional exported .r2z archives
```

Detection priority for `<r2modman_data_dir>`:
1. User-configured path saved in Decky plugin settings (`settings.json`).
2. Existing `~/.config/r2modmanPlus-local` (AppImage / binary).
3. Existing `~/.var/app/io.github.ebkr.r2modmanPlus/config/r2modmanPlus-local` (Flatpak).
4. Default creation target: `~/.config/r2modmanPlus-local` if neither exists.

### 2.2 `mods.yml` Schema (`ManifestV2`)
`r2modman` serializes `mods.yml` as a YAML sequence of objects matching `ManifestV2`:
```yaml
- manifestVersion: 1
  name: BepInEx-BepInExPack
  authorName: BepInEx
  websiteUrl: https://github.com/BepInEx/BepInEx
  displayName: BepInExPack
  description: BepInEx pack for Mono Unity games...
  gameVersion: "0"
  networkMode: both
  packageType: other
  installMode: managed
  installedAtTime: 1797698000000
  loaders: []
  dependencies: []
  incompatibilities: []
  optionalDependencies: []
  versionNumber:
    major: 5
    minor: 4
    patch: 2305
  enabled: true
```
- **Crucial parity rule:** `r2modman` omits `icon` during YAML serialization and resolves `icon.png` dynamically from `BepInEx/plugins/<name>/icon.png` or `cache/<name>/<version>/icon.png`.
- **Enabling / Disabling mods:**
  1. Toggle `enabled: true | false` in `mods.yml`.
  2. Rename executable/managed artifacts inside the mod's deployed subdirectory by appending/removing `.old` (so BepInEx skips disabled DLLs without deleting config or mod data).

### 2.3 Profile Import / Export (`.r2z` & Share Codes)
- **Archive format (`.r2z`):** Standard ZIP archive containing:
  - `export.r2x`: YAML document:
    ```yaml
    profileName: MyProfile
    mods:
      - name: BepInEx-BepInExPack
        version:
          major: 5
          minor: 4
          patch: 2305
        enabled: true
    ```
  - `config/...`: Relative contents of `BepInEx/config/` (and supported profile config extensions `.cfg`, `.txt`, `.json`, `.yml`, `.yaml`, `.ini`, excluding `mods.yml`).
- **Share Code Wire Format:**
  - Prefix `'#r2modman\n'` followed by base64-encoded `.r2z` ZIP bytes.
  - **Export:** `POST https://thunderstore.io/api/experimental/legacyprofile/create/` with `Content-Type: application/octet-stream`, body `'#r2modman\n' + b64(zip_bytes)` -> JSON `{ "key": "<uuid>" }`. Maximum size enforced by Thunderstore / `r2modman`: `20,000,000` bytes.
  - **Import:** `GET https://thunderstore.io/api/experimental/legacyprofile/get/<code/>` -> strip `#r2modman\n`, decode base64 ZIP, parse `export.r2x`, resolve & install every listed mod version via the Thunderstore index, apply `enabled` state, and extract included configs cleanly.

---

## 3. Thunderstore API & Caching Architecture

| Purpose | Endpoint | Caching / Notes |
| --- | --- | --- |
| Ecosystem game definitions | `https://thunderstore.io/api/experimental/schema/dev/latest/` | Cached locally under `<plugin_runtime>/ecosystem.json` (TTL 24h, bundled minimal fallback + manual refresh). Provides Steam AppIDs, `internalFolderName`, `steamFolderName`, `packageLoader`, `installRules`. |
| Community package index | `https://thunderstore.io/c/<community>/api/v1/package/` | Cached on disk under `<plugin_runtime>/pkg_cache/<community>.json` (TTL 15m + manual refresh). Filtered/sorted/paged in Python so only ~25 items per page cross the Decky IPC bridge. |
| Package download | `version["download_url"]` from package index | Downloaded via stdlib `urllib.request` + system CA TLS, extracted safely into `<DataDir>/<Game>/cache/<Namespace-Name>/<version>/`. |
| Profile share code | `https://thunderstore.io/api/experimental/legacyprofile/{create,get/<code>}/` | Direct HTTP `octet-stream` POST / GET. |

---

## 4. Steam Integration & Modded Launching

### 4.1 Discovering Installed Games
1. Parse `~/.local/share/Steam/steamapps/libraryfolders.vdf` using a lightweight VDF recursive-descent parser in Python (no external dependency required).
2. Scan each library's `steamapps/appmanifest_*.acf` to obtain installed `(appid, name, installdir)`.
3. Cross-reference `appid` against `ecosystem.json` (`distributions[].platform == "steam"`). Only games supported by both Steam (currently installed) and Thunderstore appear in the default **Installed Games** list, with an option to browse all Thunderstore communities if desired.

### 4.2 Deploying BepInEx + Doorstop Shims
When installing `BepInExPack` (or preparing launch for a BepInEx game):
1. Copy `BepInEx/` contents into `<ProfileDir>/BepInEx/`.
2. Detect root shim files inside the package (`winhttp.dll`, `doorstop_config.ini`, `.doorstop_version`) and copy them into the Steam game install folder (`<steam_library>/steamapps/common/<steamFolderName>/`).
   - Because Wine/Proton ignores `winhttp.dll` in the game folder unless `WINEDLLOVERRIDES="winhttp=n,b"` is set, vanilla launches stay clean even while the shim sits alongside the executable.
3. Inspect `.doorstop_version`:
   - **Doorstop v4 (`4.x`):**
     ```text
     WINEDLLOVERRIDES="winhttp=n,b" %command% --doorstop-enabled true --doorstop-target-assembly "<ProfileDir>/BepInEx/core/BepInEx.Preloader.dll" --r2profile "<ProfileName>"
     ```
   - **Doorstop v3 (`3.x` or missing):**
     ```text
     WINEDLLOVERRIDES="winhttp=n,b" %command% --doorstop-enable true --doorstop-target "<ProfileDir>/BepInEx/core/BepInEx.Preloader.dll" --r2profile "<ProfileName>"
     ```
   *(Doorstop under Wine/Proton accepts standard Linux `/home/...` paths directly, matching `r2modman` behavior on Linux.)*

### 4.3 Decky Frontend & `localconfig.vdf` Steam Integration
- **Dual Persistence (`localconfig.vdf` + `SteamClient`):** The Python backend atomically backs up existing vanilla options and writes `LaunchOptions` into `userdata/*/config/localconfig.vdf` (`apply_steam_launch` / `restore_steam_launch`), while the frontend calls `ctx.SteamClient.Apps.SetAppLaunchOptions(Number(appid), launchOptions)` non-fatally as a bound method on `SteamClient.Apps` (so `CefV8` receives the proper `this` receiver) to sync Steam's live in-memory `AppDetails`.
- **Direct Launching:** Invokes bound `ctx.SteamClient.Apps.RunGame(String(appid), "", -1, 100)` with fallback to bound `ctx.SteamClient.URL.ExecuteSteamURL("steam://rungameid/" + appid)` and `/library/app/<appid>` navigation.

---

## 5. Privilege, Concurrency & Safety Model

- **Decky Process Permissions (`flags: ["root"]`):** Required so the Python backend can read/write inside `/home/<user>` (`0700` on Bazzite/SteamOS) across native, Flatpak, and SD card Steam libraries.
- **File Ownership Preservation:** Every directory/file written under the user's home or Steam library is `chown`'d to `(uid, gid)` resolved from `pwd.getpwnam(decky.DECKY_USER)`.
- **`LD_LIBRARY_PATH` Hygiene:** Reset `LD_LIBRARY_PATH` to `LD_LIBRARY_PATH_ORIG` on startup so PyInstaller's `_MEI` runtime never interferes with system shared libraries.
- **Safe ZIP Extraction & Path Sanitization:** All ZIP member paths and profile names are normalized and checked against target root boundaries to block path traversal (`../`).
- **Atomic File Writes:** Write `mods.yml` and `settings.json` to a temporary sibling file and `os.replace()` atomically so abrupt Steam/Gamescope crashes cannot corrupt profile state.

---

## 6. Plugin Module Breakdown

```text
decky-thunderstore/
  plugin.json                      # Decky manifest (api_version: 1, flags: ["root"])
  package.json                     # Metadata, build/test scripts & @decky/api declaration
  main.py                          # Async Decky Plugin class & RPC endpoints
  src/                             # Modular frontend sources (01_api.js .. 11_entry.js)
  scripts/
    build_frontend.py              # Zero-dependency bundler + JS balance/duplicate validator
  py_modules/
    __init__.py
    utils.py                       # VDF/YAML parsers, atomic writes, chown helper, safe zip extract, dir sizes
    ecosystem.py                   # Thunderstore ecosystem.json loader/cache, AppID & loader pack matcher
    steam_library.py               # libraryfolders.vdf, appmanifest_*.acf, CompatToolMapping & localconfig.vdf I/O
    r2_store.py                    # r2modman path discovery, profiles, mods.yml CRUD
    thunderstore.py                # Package index cache (plus cached-only), detail API, search/sort/page, .r2z codes
    installer.py                   # Parallel downloads, progress callbacks, partial failure, clone/rename, orphans, cache cleanup
    launcher.py                    # Multi-loader proxy shim sync, Proton check, profile arg detection & launch builder
    config_editor.py               # Loader-aware config listing & comment-preserving BepInEx .cfg parser/writer
    logs.py                        # Loader log discovery, tail reader & severity filtering
  tests/                           # Python unittest suite (utils, launcher, installer, thunderstore, config_editor, logs)
  dist/
    index.js                       # Built zero-bundler ES module targeting window.SP_REACT & window.DFL
  docs/
    TECHNICAL_OUTLINE.md
  README.md
```

---

## 7. UI Design (QAM + Full-Page Game Mode View)

### 7.1 Quick Access Menu (Sidebar)
Kept fast and controller-friendly for in-game/quick switching (uses cached package index so opens stay non-blocking):
- **Detected / Active Game selector** (lists installed Thunderstore-supported Steam games + currently running/last selected game)
- **Active Profile dropdown** (instant switch between `r2modman` profiles, optionally auto-syncing Steam launch args) + **New Profile**
- **One-click Loader Pack install** button when `!loaderReady`, plus **Proton warning** if a Linux native depot is detected
- **Steam Mode actions:**
  - **Apply Modded Args to Steam** / **Remove Modded Args**
  - **Launch Modded** button
  - **View / Copy Launch Args**
- **Quick Open Full Manager** button -> navigates to `/decky-thunder` full-screen view and closes side menu.

### 7.2 Full-Page Route (`/decky-thunder`)
Live **ProgressBanner** for long-running downloads/imports plus tabbed `DFL.Tabs` view (`Installed Mods`, `Browse Thunderstore`, `Profiles & Codes`, `Logs`, `Settings`):
1. **Installed Mods:** Loader pack setup & Proton warnings, **Check Updates** + **Update All** + per-mod update buttons, **Details** modal (README, deps, reverse deps, version picker), bulk enable/disable, reverse-dependency-aware uninstall with orphan cleanup, filters, List/Grid layout & thumbnails.
2. **Browse Thunderstore:** Debounced + button search, dynamic **Category** dropdown, package **Filter** (`All`, `Installed`, `Updates Available`, `Pinned`), sort selector, **Include Deprecated** & NSFW toggles, **Details** modal with version selector, List/Grid view + thumbnails, pagination, parallel-downloaded dependency installs.
3. **Profiles & Codes:** Create, switch, **clone**, **rename**, and delete profiles (cleans/updates stale Steam launch args), **Import/Export Share Code**, **Import/Export Local `.r2z` Archive**, launch diagnostics & Proton status.
4. **Logs:** Loader log viewer with log selector, tail size, `All`/`Warnings`/`Errors` filtering, counts & copy tail.
5. **Settings:** **DeckyThunder version**, List/Grid default layout, thumbnails toggle, **Auto-Sync Steam Launch Args on Profile Switch**, **Advanced: Show Mod Config Editor** (structured BepInEx `.cfg` editor preserving comments + raw editor fallback), **Disk Usage & Clean Unused Cache**, `r2modman` data folder picker (`Native`, `Flatpak`, `Custom via File Picker`), refresh ecosystem/package caches.
