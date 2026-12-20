"""Loader proxy/shim synchronization and Steam launch option generation."""

import os
import shlex
import shutil
from typing import Any, Dict, List, Optional, Tuple

from .r2_store import R2Store
from .utils import chown_path, get_target_user_info, parse_semver

PROXY_CANDIDATES_BY_LOADER: Dict[str, Tuple[str, ...]] = {
    "bepinex": ("winhttp.dll", "version.dll"),
    "bepinex-il2cpp": ("winhttp.dll", "version.dll"),
    "melonloader": ("winhttp.dll", "version.dll"),
    "recursive-melonloader": ("winhttp.dll", "version.dll"),
    "shimloader": ("dwmapi.dll",),
    "lovely": ("winmm.dll", "version.dll"),
    "return-of-modding": ("d3d12.dll", "version.dll"),
}

PACK_NAME_HINTS_BY_LOADER: Dict[str, Tuple[str, ...]] = {
    "bepinex": ("bepinex",),
    "bepinex-il2cpp": ("bepinex",),
    "melonloader": ("melonloader",),
    "recursive-melonloader": ("melonloader",),
    "shimloader": ("shimloader",),
    "lovely": ("lovely",),
    "return-of-modding": ("returnofmodding", "hell2modding"),
}


def _find_case_insensitive_file(directory: Optional[str], filename: str) -> Optional[str]:
    if not directory or not os.path.isdir(directory):
        return None
    direct = os.path.join(directory, filename)
    if os.path.isfile(direct):
        return direct
    target_low = filename.lower()
    try:
        for entry in os.listdir(directory):
            if entry.lower() == target_low:
                full = os.path.join(directory, entry)
                if os.path.isfile(full):
                    return full
    except OSError:
        pass
    return None


def _copy_game_file(src: str, dst_dir: str, dst_name: Optional[str] = None) -> str:
    _, uid, gid, _ = get_target_user_info()
    fname = dst_name or os.path.basename(src)
    dst = os.path.join(dst_dir, fname)
    shutil.copy2(src, dst)
    chown_path(dst, uid, gid)
    try:
        os.chmod(dst, 0o755 if fname.lower().endswith(".dll") else 0o644)
    except OSError:
        pass
    return fname


def _find_loader_pack_cache(
    r2_store: R2Store,
    game_record: dict,
    profile_name: str,
    ecosystem: Optional[Any] = None,
) -> Tuple[Optional[str], Optional[dict]]:
    """Find the cached loader pack directory + schema mapping for the active game/profile."""
    internal_name = game_record["internalFolderName"]
    loader = (game_record.get("packageLoader") or "bepinex").lower()
    installed = r2_store.get_installed_map(internal_name, profile_name)
    hints = PACK_NAME_HINTS_BY_LOADER.get(loader, (loader,))

    # 1. Match exact installed modloader package via ecosystem schema
    if ecosystem is not None:
        for full_name, mod in installed.items():
            mapping = ecosystem.get_modloader_mapping(full_name, loader)
            if mapping:
                cdir = r2_store.package_cache_dir(internal_name, full_name, mod["version"])
                if os.path.isdir(cdir):
                    return cdir, mapping

    # 2. Match exact installed package by loader hint
    for full_name, mod in installed.items():
        fn_low = full_name.lower()
        if any(h in fn_low for h in hints):
            cdir = r2_store.package_cache_dir(internal_name, full_name, mod["version"])
            if os.path.isdir(cdir):
                mapping = ecosystem.get_modloader_mapping(full_name, loader) if ecosystem else None
                return cdir, mapping

    # 3. Fallback: check package cache directory for the newest cached pack matching loader
    cache_root = r2_store.cache_dir(internal_name)
    if os.path.isdir(cache_root):
        for pkg_name in sorted(os.listdir(cache_root)):
            mapping = ecosystem.get_modloader_mapping(pkg_name, loader) if ecosystem else None
            if mapping or any(h in pkg_name.lower() for h in hints):
                pkg_dir = os.path.join(cache_root, pkg_name)
                if os.path.isdir(pkg_dir):
                    versions = sorted(os.listdir(pkg_dir), key=parse_semver, reverse=True)
                    if versions:
                        return os.path.join(pkg_dir, versions[0]), mapping
    return None, None


def _resolve_pack_root_source(
    pack_dir: str,
    mapping: Optional[dict] = None,
    loader: str = "bepinex",
) -> str:
    """Resolve nested pack subfolder (BepInExPack/, ReturnOfModdingPack/, etc.) when present."""
    if mapping:
        rf = (mapping.get("rootFolder") or "").strip("/")
        if rf:
            sub = os.path.join(pack_dir, rf)
            if os.path.isdir(sub):
                return sub

    for candidate in ("BepInExPack", "ReturnOfModdingPack"):
        sub = os.path.join(pack_dir, candidate)
        if os.path.isdir(sub):
            return sub
    return pack_dir


def resolve_game_install_dir(game_record: dict, installed_game: Optional[dict]) -> Optional[str]:
    """Resolve the Steam executable directory where loader proxy DLLs belong."""
    if not installed_game:
        return None
    base = installed_game.get("install_path")
    if not base or not os.path.isdir(base):
        return None

    # Ecosystem steamFolderName can include a subpath like "Hades II/Ship"
    steam_folder = (game_record.get("steamFolderName") or "").replace("\\", "/").strip("/")
    resolved = base
    if "/" in steam_folder:
        suffix = steam_folder.split("/", 1)[1]
        sub = os.path.join(base, suffix)
        if os.path.isdir(sub):
            resolved = sub

    # Shimloader / UE4SS proxy DLLs (dwmapi.dll, ue4ss.dll) must sit next to the
    # *-Win64-Shipping.exe binary in <dataFolderName>/Binaries/Win64 (per r2modman ModLinker).
    loader = (game_record.get("packageLoader") or "bepinex").lower()
    if loader == "shimloader":
        data_folder = (game_record.get("dataFolderName") or "").replace("\\", "/").strip("/")
        if data_folder:
            win64 = os.path.join(resolved, data_folder, "Binaries", "Win64")
            if os.path.isdir(win64):
                return win64
        try:
            for entry in os.listdir(resolved):
                win64 = os.path.join(resolved, entry, "Binaries", "Win64")
                if os.path.isdir(win64) and any(f.lower().endswith(".exe") for f in os.listdir(win64)):
                    return win64
        except OSError:
            pass

    return resolved


def detect_doorstop_major(pack_source: Optional[str], game_dir: Optional[str]) -> int:
    """Return Doorstop major version (4 or 3) from .doorstop_version."""
    candidates = []
    if pack_source:
        candidates.append(os.path.join(pack_source, ".doorstop_version"))
    if game_dir:
        candidates.append(os.path.join(game_dir, ".doorstop_version"))
    for path in candidates:
        if os.path.isfile(path):
            try:
                with open(path, "r", encoding="utf-8", errors="replace") as f:
                    ver = f.read().strip()
                major = parse_semver(ver)[0]
                if major >= 4:
                    return 4
                if major > 0:
                    return major
            except OSError:
                pass
    return 4


def _detect_proxy_dll(
    loader: str,
    pack_source: Optional[str] = None,
    profile_dir: Optional[str] = None,
    game_dir: Optional[str] = None,
) -> str:
    """Detect which proxy DLL filename (e.g. winhttp.dll, winmm.dll, dwmapi.dll, d3d12.dll, version.dll) is active."""
    candidates = PROXY_CANDIDATES_BY_LOADER.get(loader, ("winhttp.dll", "version.dll"))
    for search_dir in (pack_source, profile_dir, game_dir):
        for dll in candidates:
            hit = _find_case_insensitive_file(search_dir, dll)
            if hit:
                return os.path.basename(hit)
    return candidates[0]


def sync_loader_shims(
    game_record: dict,
    installed_game: Optional[dict],
    r2_store: R2Store,
    profile_name: str,
    ecosystem: Optional[Any] = None,
) -> Dict[str, Any]:
    """Copy loader proxy DLLs and companion root files into the Steam game folder if available."""
    loader = (game_record.get("packageLoader") or "bepinex").lower()
    internal_name = game_record["internalFolderName"]
    profile_dir = r2_store.profile_dir(internal_name, profile_name)
    game_dir = resolve_game_install_dir(game_record, installed_game)
    pack_dir, mapping = _find_loader_pack_cache(r2_store, game_record, profile_name, ecosystem=ecosystem)
    pack_src = _resolve_pack_root_source(pack_dir, mapping=mapping, loader=loader) if pack_dir else None

    synced: List[str] = []
    if game_dir:
        if loader in ("bepinex", "bepinex-il2cpp"):
            for fname in ("winhttp.dll", "version.dll", "doorstop_config.ini", ".doorstop_version"):
                src = _find_case_insensitive_file(pack_src, fname)
                if src:
                    synced.append(_copy_game_file(src, game_dir, dst_name=fname))
        elif loader in ("melonloader", "recursive-melonloader"):
            for fname in ("winhttp.dll", "version.dll", "dobby.dll"):
                src = _find_case_insensitive_file(pack_src, fname) or _find_case_insensitive_file(profile_dir, fname)
                if src:
                    synced.append(_copy_game_file(src, game_dir, dst_name=os.path.basename(src)))
        elif loader == "shimloader":
            src = _find_case_insensitive_file(pack_src, "dwmapi.dll") or _find_case_insensitive_file(profile_dir, "dwmapi.dll")
            if src:
                synced.append(_copy_game_file(src, game_dir, dst_name="dwmapi.dll"))
            ue4ss_dirs = []
            if pack_src:
                ue4ss_dirs.append(os.path.join(pack_src, "UE4SS"))
            ue4ss_dirs.append(os.path.join(profile_dir, "UE4SS"))
            for target_file, dst_name in (("ue4ss.dll", "ue4ss.dll"), ("ue4ss-settings.ini", "UE4SS-settings.ini")):
                for udir in ue4ss_dirs:
                    hit = _find_case_insensitive_file(udir, target_file)
                    if hit:
                        synced.append(_copy_game_file(hit, game_dir, dst_name=dst_name))
                        break
        elif loader == "lovely":
            for fname in ("winmm.dll", "version.dll"):
                src = _find_case_insensitive_file(pack_src, fname) or _find_case_insensitive_file(profile_dir, fname)
                if src:
                    synced.append(_copy_game_file(src, game_dir, dst_name=os.path.basename(src)))
                    break
        elif loader == "return-of-modding":
            for fname in ("d3d12.dll", "version.dll"):
                src = _find_case_insensitive_file(pack_src, fname) or _find_case_insensitive_file(profile_dir, fname)
                if src:
                    synced.append(_copy_game_file(src, game_dir, dst_name=os.path.basename(src)))
                    break

    proxy_dll = _detect_proxy_dll(loader, pack_source=pack_src, profile_dir=profile_dir, game_dir=game_dir)
    return {
        "gameDir": game_dir,
        "packSource": pack_src,
        "doorstopMajor": detect_doorstop_major(pack_src, game_dir),
        "proxyDll": proxy_dll,
        "syncedFiles": synced,
    }


def sync_doorstop_shims(
    game_record: dict,
    installed_game: Optional[dict],
    r2_store: R2Store,
    profile_name: str,
    ecosystem: Optional[Any] = None,
) -> Dict[str, Any]:
    """Backwards-compatible alias for sync_loader_shims."""
    return sync_loader_shims(game_record, installed_game, r2_store, profile_name, ecosystem=ecosystem)


def build_launch_info(
    game_record: dict,
    installed_game: Optional[dict],
    r2_store: R2Store,
    profile_name: str,
    sync_shims: bool = False,
    ecosystem: Optional[Any] = None,
) -> Dict[str, Any]:
    """Build Steam Launch Options string and diagnostics for the active game/profile."""
    loader = (game_record.get("packageLoader") or "bepinex").lower()
    internal_name = game_record["internalFolderName"]
    profile_dir = r2_store.profile_dir(internal_name, profile_name)
    preloader = os.path.join(profile_dir, "BepInEx", "core", "BepInEx.Preloader.dll")
    preloader_exists = os.path.isfile(preloader)

    wrapper_path = os.path.join(r2_store.game_dir(internal_name), "linux_wrapper.sh")
    has_linux_wrapper = os.path.isfile(wrapper_path)

    if sync_shims:
        shim_info = sync_loader_shims(
            game_record, installed_game, r2_store, profile_name, ecosystem=ecosystem
        )
    else:
        game_dir = resolve_game_install_dir(game_record, installed_game)
        pack_dir, mapping = _find_loader_pack_cache(
            r2_store, game_record, profile_name, ecosystem=ecosystem
        )
        pack_src = _resolve_pack_root_source(pack_dir, mapping=mapping, loader=loader) if pack_dir else None
        shim_info = {
            "gameDir": game_dir,
            "packSource": pack_src,
            "doorstopMajor": detect_doorstop_major(pack_src, game_dir),
            "proxyDll": _detect_proxy_dll(loader, pack_source=pack_src, profile_dir=profile_dir, game_dir=game_dir),
            "syncedFiles": [],
        }

    game_dir = shim_info["gameDir"]
    proxy_dll = shim_info["proxyDll"]
    proxy_stem = os.path.splitext(proxy_dll)[0].lower()
    proxy_ready = bool(_find_case_insensitive_file(game_dir, proxy_dll))
    override_prefix = f'WINEDLLOVERRIDES="{proxy_stem}=n,b" %command%'

    warnings: List[str] = []

    if has_linux_wrapper:
        launch_options = f"{shlex.quote(wrapper_path)} %command%"
        mode = "linux_wrapper"
        loader_ready = True
    elif loader in ("bepinex", "bepinex-il2cpp"):
        if shim_info["doorstopMajor"] >= 4:
            launch_options = (
                f"{override_prefix} "
                f'--doorstop-enabled true --doorstop-target-assembly "{preloader}" '
                f'--r2profile "{profile_name}"'
            )
            mode = "doorstop_v4"
        else:
            launch_options = (
                f"{override_prefix} "
                f'--doorstop-enable true --doorstop-target "{preloader}" '
                f'--r2profile "{profile_name}"'
            )
            mode = "doorstop_v3"
        loader_ready = bool(preloader_exists and proxy_ready)
        if not preloader_exists:
            warnings.append("BepInEx.Preloader.dll not installed in this profile yet. Install BepInExPack first.")
        if not proxy_ready:
            warnings.append(
                f"{proxy_dll} not yet in game directory (will be synced automatically on Prepare/Launch if BepInExPack is cached)."
            )
    elif loader in ("melonloader", "recursive-melonloader"):
        launch_options = f'{override_prefix} --melonloader.basedir "{profile_dir}"'
        mode = "melonloader"
        ml_dir_exists = os.path.isdir(os.path.join(profile_dir, "MelonLoader"))
        loader_ready = bool(ml_dir_exists and proxy_ready)
        if not ml_dir_exists:
            warnings.append("MelonLoader runtime is not installed in this profile yet. Install LavaGang-MelonLoader first.")
        if not proxy_ready:
            warnings.append(
                f"{proxy_dll} not yet in game directory (will be synced automatically on Prepare/Launch if MelonLoader is cached)."
            )
    elif loader == "shimloader":
        def _wine_dir(sub: str) -> str:
            p = os.path.join(profile_dir, "shimloader", sub).replace("\\", "/")
            return p if (len(p) >= 2 and p[1] == ":") else f"Z:{p}"

        launch_options = (
            f"{override_prefix} "
            f'--mod-dir "{_wine_dir("mod")}" '
            f'--pak-dir "{_wine_dir("pak")}" '
            f'--cfg-dir "{_wine_dir("cfg")}" '
            f'--overlay-dir "{_wine_dir("overlay")}"'
        )
        mode = "shimloader"
        ue4ss_in_game = bool(_find_case_insensitive_file(game_dir, "ue4ss.dll"))
        ue4ss_in_profile = bool(
            _find_case_insensitive_file(os.path.join(profile_dir, "UE4SS"), "ue4ss.dll")
            or shim_info.get("packSource")
        )
        loader_ready = bool(proxy_ready and ue4ss_in_game)
        if not ue4ss_in_profile:
            warnings.append("unreal_shimloader / UE4SS not installed in this profile yet. Install shimloader first.")
        if not proxy_ready or not ue4ss_in_game:
            warnings.append(
                "dwmapi.dll / UE4SS.dll not yet in game directory (will be synced automatically on Prepare/Launch if shimloader is cached)."
            )
    elif loader == "lovely":
        launch_options = f'{override_prefix} --mod-dir "{os.path.join(profile_dir, "mods")}"'
        mode = "lovely"
        lovely_dir_exists = os.path.isdir(os.path.join(profile_dir, "mods", "lovely"))
        loader_ready = bool(lovely_dir_exists and proxy_ready)
        if not lovely_dir_exists:
            warnings.append("Lovely is not installed in this profile yet. Install Thunderstore-lovely first.")
        if not proxy_ready:
            warnings.append(
                f"{proxy_dll} not yet in game directory (will be synced automatically on Prepare/Launch if Lovely is cached)."
            )
    elif loader == "return-of-modding":
        launch_options = f'{override_prefix} --rom_modding_root_folder "{profile_dir}"'
        mode = "return_of_modding"
        rom_installed = bool(
            os.path.isdir(os.path.join(profile_dir, "ReturnOfModding"))
            or shim_info.get("packSource")
        )
        loader_ready = bool(rom_installed and proxy_ready)
        if not rom_installed:
            warnings.append("ReturnOfModding pack is not installed in this profile yet. Install Hell2Modding / ReturnOfModding first.")
        if not proxy_ready:
            warnings.append(
                f"{proxy_dll} not yet in game directory (will be synced automatically on Prepare/Launch if ReturnOfModding is cached)."
            )
    else:
        launch_options = (
            f"{override_prefix} "
            f'--doorstop-enabled true --doorstop-target-assembly "{preloader}" '
            f'--r2profile "{profile_name}"'
        )
        mode = f"unsupported_{loader}"
        loader_ready = False
        warnings.append(
            f"Game uses '{loader}' loader, which is not yet supported for automated shim/launch injection."
        )

    return {
        "launchOptions": launch_options,
        "mode": mode,
        "packageLoader": loader,
        "doorstopMajor": shim_info["doorstopMajor"],
        "preloaderPath": preloader,
        "preloaderExists": loader_ready if loader not in ("bepinex", "bepinex-il2cpp") else preloader_exists,
        "loaderReady": loader_ready,
        "proxyDll": proxy_dll,
        "proxyReady": proxy_ready,
        "winhttpReady": proxy_ready,
        "gameDir": game_dir,
        "syncedFiles": shim_info["syncedFiles"],
        "warnings": warnings,
    }
