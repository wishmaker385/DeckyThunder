"""r2modman-compatible local storage for profiles, cache, and mods.yml."""

import os
from typing import Any, Dict, List, Optional

from .utils import (
    atomic_write_text,
    ensure_dir,
    get_target_user_info,
    parse_package_string,
    parse_semver,
    safe_join,
    sanitize_profile_name,
    yaml_dump,
    yaml_load,
)


def detect_r2modman_candidates() -> List[Dict[str, Any]]:
    """Return known r2modmanPlus-local paths and whether they already exist."""
    _, _, _, home = get_target_user_info()
    native_path = os.path.join(home, ".config", "r2modmanPlus-local")
    flatpak_path = os.path.join(
        home,
        ".var",
        "app",
        "io.github.ebkr.r2modmanPlus",
        "config",
        "r2modmanPlus-local",
    )
    return [
        {"kind": "native", "label": "AppImage / Native (~/.config/r2modmanPlus-local)", "path": native_path, "exists": os.path.isdir(native_path)},
        {"kind": "flatpak", "label": "Flatpak (~/.var/app/.../r2modmanPlus-local)", "path": flatpak_path, "exists": os.path.isdir(flatpak_path)},
    ]


def resolve_default_data_dir(configured_path: Optional[str] = None) -> str:
    """Resolve the active r2modman root data directory."""
    if configured_path and configured_path.strip():
        return os.path.abspath(os.path.expanduser(configured_path.strip()))
    candidates = detect_r2modman_candidates()
    for c in candidates:
        if c["exists"]:
            return c["path"]
    return candidates[0]["path"]


class R2Store:
    """Manages r2modmanPlus-local game directories, profiles, and mods.yml."""

    def __init__(self, data_dir: str) -> None:
        self.data_dir = os.path.abspath(data_dir)

    def set_data_dir(self, data_dir: str) -> None:
        self.data_dir = os.path.abspath(data_dir)

    def game_dir(self, internal_folder_name: str) -> str:
        return safe_join(self.data_dir, internal_folder_name)

    def cache_dir(self, internal_folder_name: str) -> str:
        return safe_join(self.game_dir(internal_folder_name), "cache")

    def package_cache_dir(self, internal_folder_name: str, full_pkg_name: str, version: str) -> str:
        return safe_join(self.cache_dir(internal_folder_name), full_pkg_name, version)

    def profiles_dir(self, internal_folder_name: str) -> str:
        return safe_join(self.game_dir(internal_folder_name), "profiles")

    def profile_dir(self, internal_folder_name: str, profile_name: str) -> str:
        clean = sanitize_profile_name(profile_name)
        return safe_join(self.profiles_dir(internal_folder_name), clean)

    def list_profiles(self, internal_folder_name: str) -> List[str]:
        pdir = self.profiles_dir(internal_folder_name)
        if not os.path.isdir(pdir):
            return ["Default"]
        names = [
            entry
            for entry in os.listdir(pdir)
            if os.path.isdir(os.path.join(pdir, entry)) and not entry.startswith(".")
        ]
        if "Default" not in names:
            names.insert(0, "Default")
        else:
            names = ["Default"] + sorted(n for n in names if n != "Default")
        return names

    def ensure_profile(self, internal_folder_name: str, profile_name: str) -> str:
        pdir = self.profile_dir(internal_folder_name, profile_name)
        ensure_dir(pdir)
        mods_yml = safe_join(pdir, "mods.yml")
        if not os.path.isfile(mods_yml):
            atomic_write_text(mods_yml, "[]\n")
        return pdir

    def read_mods(self, internal_folder_name: str, profile_name: str) -> List[Dict[str, Any]]:
        pdir = self.profile_dir(internal_folder_name, profile_name)
        mods_yml = safe_join(pdir, "mods.yml")
        if not os.path.isfile(mods_yml):
            return []
        try:
            with open(mods_yml, "r", encoding="utf-8") as f:
                data = yaml_load(f.read()) or []
            if not isinstance(data, list):
                return []
            return [m for m in data if isinstance(m, dict)]
        except Exception:
            return []

    def write_mods(self, internal_folder_name: str, profile_name: str, mods: List[Dict[str, Any]]) -> None:
        pdir = self.ensure_profile(internal_folder_name, profile_name)
        mods_yml = safe_join(pdir, "mods.yml")
        cleaned = []
        for mod in mods:
            entry = dict(mod)
            entry.pop("icon", None)  # r2modman excludes icon when dumping YAML
            cleaned.append(entry)
        dumped = yaml_dump(cleaned)
        atomic_write_text(mods_yml, dumped)

    def get_installed_map(self, internal_folder_name: str, profile_name: str) -> Dict[str, Dict[str, Any]]:
        """Map canonical Namespace-Name -> normalized summary dict."""
        result: Dict[str, Dict[str, Any]] = {}
        for m in self.read_mods(internal_folder_name, profile_name):
            name = str(m.get("name") or "")
            if not name:
                continue
            ver_obj = m.get("versionNumber") or {}
            ver_str = f"{ver_obj.get('major', 0)}.{ver_obj.get('minor', 0)}.{ver_obj.get('patch', 0)}"
            result[name] = {
                "name": name,
                "displayName": m.get("displayName") or name,
                "authorName": m.get("authorName") or "",
                "description": m.get("description") or "",
                "websiteUrl": m.get("websiteUrl") or "",
                "version": ver_str,
                "enabled": bool(m.get("enabled", True)),
                "dependencies": m.get("dependencies") or [],
            }
        return result

    @staticmethod
    def build_manifest_v2(pkg: dict, ver: dict, enabled: bool = True) -> Dict[str, Any]:
        """Build an r2modman ManifestV2 YAML-compatible dict from Thunderstore API records."""
        import time

        full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
        major, minor, patch = parse_semver(ver.get("version_number", "0.0.0"))
        deps = [d for d in (ver.get("dependencies") or []) if d]
        return {
            "manifestVersion": 1,
            "name": full_name,
            "authorName": pkg.get("owner") or "",
            "websiteUrl": ver.get("website_url") or pkg.get("package_url") or "",
            "displayName": pkg.get("name") or full_name,
            "description": ver.get("description") or "",
            "gameVersion": "0",
            "networkMode": "both",
            "packageType": "other",
            "installMode": "managed",
            "installedAtTime": int(time.time() * 1000),
            "loaders": [],
            "dependencies": deps,
            "incompatibilities": [],
            "optionalDependencies": [],
            "versionNumber": {
                "major": major,
                "minor": minor,
                "patch": patch,
            },
            "enabled": enabled,
        }

    @staticmethod
    def build_manifest_v2_from_cached(
        full_name: str, version: str, manifest_json: Dict[str, Any], enabled: bool = True
    ) -> Dict[str, Any]:
        """Fallback ManifestV2 builder using cached package manifest.json."""
        import time

        name_only, _ = parse_package_string(full_name)
        owner = name_only.split("-", 1)[0] if "-" in name_only else ""
        short = name_only.split("-", 1)[1] if "-" in name_only else name_only
        major, minor, patch = parse_semver(version)
        return {
            "manifestVersion": 1,
            "name": name_only,
            "authorName": owner,
            "websiteUrl": manifest_json.get("website_url") or "",
            "displayName": manifest_json.get("name") or short,
            "description": manifest_json.get("description") or "",
            "gameVersion": "0",
            "networkMode": "both",
            "packageType": "other",
            "installMode": "managed",
            "installedAtTime": int(time.time() * 1000),
            "loaders": [],
            "dependencies": manifest_json.get("dependencies") or [],
            "incompatibilities": [],
            "optionalDependencies": [],
            "versionNumber": {"major": major, "minor": minor, "patch": patch},
            "enabled": enabled,
        }
