"""Steam library discovery for Linux / SteamOS / Bazzite."""

import glob
import os
from typing import Dict, List

from .utils import atomic_write_text, dump_vdf, get_target_user_info, parse_vdf


def find_steam_roots() -> List[str]:
    """Locate possible Steam installation root directories for the target user."""
    _, _, _, home = get_target_user_info()
    candidates = [
        os.path.join(home, ".local", "share", "Steam"),
        os.path.join(home, ".steam", "steam"),
        os.path.join(home, ".steam", "debian-installation"),
        os.path.join(home, ".var", "app", "com.valvesoftware.Steam", ".local", "share", "Steam"),
    ]
    roots: List[str] = []
    seen = set()
    for path in candidates:
        if os.path.isdir(path):
            real = os.path.realpath(path)
            if real not in seen:
                seen.add(real)
                roots.append(real)
    return roots


def scan_installed_steam_games() -> Dict[str, dict]:
    """Return mapping of steam_appid -> {appid, name, install_dir, steamapps_dir}."""
    installed: Dict[str, dict] = {}
    library_dirs: List[str] = []
    seen_libs = set()

    for root in find_steam_roots():
        steamapps = os.path.join(root, "steamapps")
        if os.path.isdir(steamapps):
            real_sa = os.path.realpath(steamapps)
            if real_sa not in seen_libs:
                seen_libs.add(real_sa)
                library_dirs.append(real_sa)

        vdf_path = os.path.join(steamapps, "libraryfolders.vdf")
        if os.path.isfile(vdf_path):
            try:
                with open(vdf_path, "r", encoding="utf-8", errors="replace") as f:
                    parsed = parse_vdf(f.read())
                lf = parsed.get("libraryfolders") or parsed.get("LibraryFolders") or {}
                if isinstance(lf, dict):
                    for key, entry in lf.items():
                        if isinstance(entry, dict) and entry.get("path"):
                            sa = os.path.join(entry["path"], "steamapps")
                            if os.path.isdir(sa):
                                real_sa = os.path.realpath(sa)
                                if real_sa not in seen_libs:
                                    seen_libs.add(real_sa)
                                    library_dirs.append(real_sa)
            except OSError:
                pass

    for sa_dir in library_dirs:
        for acf in sorted(glob.glob(os.path.join(sa_dir, "appmanifest_*.acf"))):
            try:
                with open(acf, "r", encoding="utf-8", errors="replace") as f:
                    parsed = parse_vdf(f.read())
                state = parsed.get("AppState") or {}
                appid = str(state.get("appid") or "").strip()
                name = str(state.get("name") or "").strip()
                installdir = str(state.get("installdir") or "").strip()
                if not appid or not installdir:
                    continue
                install_path = os.path.join(sa_dir, "common", installdir)
                installed[appid] = {
                    "appid": appid,
                    "name": name or f"App {appid}",
                    "installdir": installdir,
                    "install_path": install_path,
                    "steamapps_dir": sa_dir,
                    "installed_on_disk": os.path.isdir(install_path),
                }
            except OSError:
                continue

    return installed


def find_localconfig_paths() -> List[str]:
    """Return all Steam userdata/<uid>/config/localconfig.vdf files."""
    paths: List[str] = []
    seen = set()
    for root in find_steam_roots():
        for lc in sorted(glob.glob(os.path.join(root, "userdata", "*", "config", "localconfig.vdf"))):
            real = os.path.realpath(lc)
            if real not in seen and os.path.isfile(real):
                seen.add(real)
                paths.append(real)
    return paths


def _load_vdf_file(path: str) -> Dict:
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()
    try:
        import vdf
        return vdf.loads(text)
    except ImportError:
        return parse_vdf(text)


def _dump_vdf_str(data: Dict) -> str:
    try:
        import vdf
        return vdf.dumps(data, pretty=True)
    except ImportError:
        return dump_vdf(data)


def read_steam_launch_options(appid: str) -> str:
    """Read current LaunchOptions for appid from the first matching localconfig.vdf."""
    aid = str(appid)
    for lc in find_localconfig_paths():
        try:
            data = _load_vdf_file(lc)
            apps = (
                data.get("UserLocalConfigStore", {})
                .get("Software", {})
                .get("Valve", {})
                .get("Steam", {})
                .get("apps", {})
            )
            if isinstance(apps, dict) and isinstance(apps.get(aid), dict):
                return str(apps[aid].get("LaunchOptions") or "")
        except Exception:
            continue
    return ""


def write_steam_launch_options(appid: str, launch_options: str) -> int:
    """Write LaunchOptions for appid into Steam localconfig.vdf files atomically."""
    aid = str(appid)
    _, uid, gid, _ = get_target_user_info()
    updated = 0
    for lc in find_localconfig_paths():
        try:
            data = _load_vdf_file(lc)
            apps = (
                data.setdefault("UserLocalConfigStore", {})
                .setdefault("Software", {})
                .setdefault("Valve", {})
                .setdefault("Steam", {})
                .setdefault("apps", {})
            )
            if aid not in apps or not isinstance(apps[aid], dict):
                apps[aid] = {}
            if launch_options:
                apps[aid]["LaunchOptions"] = launch_options
            else:
                apps[aid].pop("LaunchOptions", None)
            atomic_write_text(lc, _dump_vdf_str(data), uid=uid, gid=gid)
            updated += 1
        except Exception:
            continue
    return updated


def read_steam_compat_tool(appid: str) -> str:
    """Return configured Steam compatibility tool name (e.g. 'proton_9') for appid, if any."""
    aid = str(appid)
    for root in find_steam_roots():
        cfg = os.path.join(root, "config", "config.vdf")
        if not os.path.isfile(cfg):
            continue
        try:
            data = _load_vdf_file(cfg)
            mapping = (
                data.get("InstallConfigStore", {})
                .get("Software", {})
                .get("Valve", {})
                .get("Steam", {})
                .get("CompatToolMapping", {})
            )
            if isinstance(mapping, dict):
                entry = mapping.get(aid)
                if isinstance(entry, dict) and entry.get("name"):
                    return str(entry["name"])
        except Exception:
            continue
    return ""
