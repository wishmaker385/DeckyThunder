"""Doorstop shim synchronization and Steam launch option generation."""

import os
import shlex
import shutil
from typing import Any, Dict, Optional

from .r2_store import R2Store
from .utils import chown_path, parse_semver


def _find_bepinex_pack_cache(r2_store: R2Store, game_record: dict, profile_name: str) -> Optional[str]:
    """Find the cached BepInExPack directory for the active profile's installed BepInExPack."""
    internal_name = game_record["internalFolderName"]
    installed = r2_store.get_installed_map(internal_name, profile_name)

    # Prefer the exact installed BepInEx* package version in the profile.
    for full_name, mod in installed.items():
        if "bepinex" in full_name.lower():
            cdir = r2_store.package_cache_dir(internal_name, full_name, mod["version"])
            if os.path.isdir(cdir):
                return cdir

    # Fallback: check cache for any BepInEx* package.
    cache_root = r2_store.cache_dir(internal_name)
    if os.path.isdir(cache_root):
        for pkg_name in sorted(os.listdir(cache_root)):
            if "bepinex" in pkg_name.lower():
                pkg_dir = os.path.join(cache_root, pkg_name)
                if os.path.isdir(pkg_dir):
                    versions = sorted(os.listdir(pkg_dir), key=parse_semver, reverse=True)
                    if versions:
                        return os.path.join(pkg_dir, versions[0])
    return None


def _resolve_bepinex_root_source(pack_dir: str) -> str:
    """BepInExPack zips may nest root files inside BepInExPack/."""
    nested = os.path.join(pack_dir, "BepInExPack")
    return nested if os.path.isdir(nested) else pack_dir


def resolve_game_install_dir(game_record: dict, installed_game: Optional[dict]) -> Optional[str]:
    """Resolve the Steam game directory where winhttp.dll / doorstop_config.ini live."""
    if not installed_game:
        return None
    base = installed_game.get("install_path")
    if not base or not os.path.isdir(base):
        return None

    # Ecosystem steamFolderName can include a subpath like "Hades II/Ship"
    steam_folder = (game_record.get("steamFolderName") or "").replace("\\", "/").strip("/")
    installdir = (installed_game.get("installdir") or "").strip("/")
    if "/" in steam_folder:
        suffix = steam_folder.split("/", 1)[1]
        sub = os.path.join(base, suffix)
        if os.path.isdir(sub):
            return sub
    return base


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


def sync_doorstop_shims(
    game_record: dict,
    installed_game: Optional[dict],
    r2_store: R2Store,
    profile_name: str,
) -> Dict[str, Any]:
    """Copy winhttp.dll, doorstop_config.ini, and .doorstop_version into the game folder if available."""
    game_dir = resolve_game_install_dir(game_record, installed_game)
    pack_dir = _find_bepinex_pack_cache(r2_store, game_record, profile_name)
    pack_src = _resolve_bepinex_root_source(pack_dir) if pack_dir else None

    synced: list[str] = []
    if game_dir and pack_src:
        from .utils import get_target_user_info

        _, uid, gid, _ = get_target_user_info()
        for fname in ("winhttp.dll", "doorstop_config.ini", ".doorstop_version"):
            src = os.path.join(pack_src, fname)
            dst = os.path.join(game_dir, fname)
            if os.path.isfile(src):
                shutil.copy2(src, dst)
                chown_path(dst, uid, gid)
                try:
                    os.chmod(dst, 0o755 if fname.endswith(".dll") else 0o644)
                except OSError:
                    pass
                synced.append(fname)

    return {
        "gameDir": game_dir,
        "packSource": pack_src,
        "doorstopMajor": detect_doorstop_major(pack_src, game_dir),
        "syncedFiles": synced,
    }


def build_launch_info(
    game_record: dict,
    installed_game: Optional[dict],
    r2_store: R2Store,
    profile_name: str,
    sync_shims: bool = False,
) -> Dict[str, Any]:
    """Build Steam Launch Options string and diagnostics for the active game/profile."""
    internal_name = game_record["internalFolderName"]
    profile_dir = r2_store.profile_dir(internal_name, profile_name)
    preloader = os.path.join(profile_dir, "BepInEx", "core", "BepInEx.Preloader.dll")
    preloader_exists = os.path.isfile(preloader)

    wrapper_path = os.path.join(r2_store.game_dir(internal_name), "linux_wrapper.sh")
    has_linux_wrapper = os.path.isfile(wrapper_path)

    if sync_shims:
        shim_info = sync_doorstop_shims(game_record, installed_game, r2_store, profile_name)
    else:
        game_dir = resolve_game_install_dir(game_record, installed_game)
        pack_dir = _find_bepinex_pack_cache(r2_store, game_record, profile_name)
        pack_src = _resolve_bepinex_root_source(pack_dir) if pack_dir else None
        shim_info = {
            "gameDir": game_dir,
            "packSource": pack_src,
            "doorstopMajor": detect_doorstop_major(pack_src, game_dir),
            "syncedFiles": [],
        }

    game_dir = shim_info["gameDir"]
    winhttp_ready = bool(game_dir and os.path.isfile(os.path.join(game_dir, "winhttp.dll")))

    if has_linux_wrapper:
        launch_options = f"{shlex.quote(wrapper_path)} %command%"
        mode = "linux_wrapper"
    elif shim_info["doorstopMajor"] >= 4:
        launch_options = (
            'WINEDLLOVERRIDES="winhttp=n,b" %command% '
            f'--doorstop-enabled true --doorstop-target-assembly "{preloader}" '
            f'--r2profile "{profile_name}"'
        )
        mode = "doorstop_v4"
    else:
        launch_options = (
            'WINEDLLOVERRIDES="winhttp=n,b" %command% '
            f'--doorstop-enable true --doorstop-target "{preloader}" '
            f'--r2profile "{profile_name}"'
        )
        mode = "doorstop_v3"

    warnings = []
    if game_record.get("packageLoader") not in ("bepinex", "bepinex-il2cpp"):
        warnings.append(
            f"Game uses '{game_record.get('packageLoader')}' loader; launch args assume BepInEx/Doorstop unless using a custom script."
        )
    if not preloader_exists and not has_linux_wrapper:
        warnings.append("BepInEx.Preloader.dll not installed in this profile yet. Install BepInExPack first.")
    if not winhttp_ready and not has_linux_wrapper:
        warnings.append("winhttp.dll not yet in game directory (will be synced automatically on Prepare/Launch if BepInExPack is cached).")

    return {
        "launchOptions": launch_options,
        "mode": mode,
        "doorstopMajor": shim_info["doorstopMajor"],
        "preloaderPath": preloader,
        "preloaderExists": preloader_exists,
        "winhttpReady": winhttp_ready,
        "gameDir": game_dir,
        "syncedFiles": shim_info["syncedFiles"],
        "warnings": warnings,
    }
