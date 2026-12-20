"""Mod package downloader, deployer, toggler, uninstaller, and .r2z profile importer/exporter."""

import io
import json
import os
import shutil
import zipfile
from typing import Any, Dict, List, Optional, Tuple

from .r2_store import R2Store
from .thunderstore import ThunderstoreClient
from .utils import (
    atomic_write_text,
    chown_path,
    chown_tree,
    ensure_dir,
    get_target_user_info,
    http_get_bytes,
    parse_package_string,
    parse_semver,
    safe_extract_zip,
    safe_join,
    sanitize_profile_name,
    yaml_dump,
    yaml_load,
)

META_IGNORE_FILES = {"manifest.json", "readme.md", "icon.png", "changelog.md", "license", "license.txt"}
CONFIG_EXTENSIONS = (".cfg", ".txt", ".json", ".yml", ".yaml", ".ini", ".toml")
TOGGLE_EXTS_BY_LOADER = {
    "bepinex": (".dll", ".mm.dll"),
    "bepinex-il2cpp": (".dll", ".mm.dll"),
    "melonloader": (".dll", ".mm.dll"),
    "recursive-melonloader": (".dll", ".mm.dll"),
    "shimloader": (".dll", ".pak", ".lua"),
    "return-of-modding": (".dll", ".lua"),
}
PROXY_DLL_NAMES = ("winhttp.dll", "version.dll", "dwmapi.dll", "winmm.dll", "d3d12.dll", "dobby.dll")


class ModInstaller:
    """Installs, toggles, removes, imports, and exports mods inside r2modman profiles."""

    def __init__(self, r2_store: R2Store, ts_client: ThunderstoreClient, ecosystem: Optional[Any] = None) -> None:
        self.r2_store = r2_store
        self.ts_client = ts_client
        self.ecosystem = ecosystem

    @staticmethod
    def _state_file(profile_dir: str, full_name: str) -> str:
        safe = full_name.replace("/", "_").replace("\\", "_")
        return safe_join(profile_dir, "_state", "decky_thunder", f"{safe}.json")

    def _record_installed_files(self, profile_dir: str, full_name: str, rel_paths: List[str]) -> None:
        sfile = self._state_file(profile_dir, full_name)
        atomic_write_text(sfile, json.dumps({"files": sorted(set(rel_paths))}, indent=2))

    def _read_recorded_files(self, profile_dir: str, full_name: str) -> List[str]:
        sfile = self._state_file(profile_dir, full_name)
        if not os.path.isfile(sfile):
            return []
        try:
            with open(sfile, "r", encoding="utf-8") as f:
                data = json.load(f)
            return [p for p in (data.get("files") or []) if isinstance(p, str)]
        except Exception:
            return []

    def _ensure_cached_package(self, internal_name: str, pkg: dict, ver: dict) -> str:
        full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
        ver_str = ver.get("version_number") or "0.0.0"
        cdir = self.r2_store.package_cache_dir(internal_name, full_name, ver_str)
        manifest_file = os.path.join(cdir, "manifest.json")
        if os.path.isdir(cdir) and os.path.isfile(manifest_file):
            return cdir

        url = ver.get("download_url")
        if not url:
            raise ValueError(f"No download URL for {full_name}-{ver_str}")
        content = http_get_bytes(url, timeout=60)
        with zipfile.ZipFile(io.BytesIO(content)) as zf:
            safe_extract_zip(zf, cdir)
        chown_tree(cdir)
        return cdir

    @staticmethod
    def _copy_tree_collect(src_dir: str, dst_dir: str, profile_dir: str, skip_if_exists: bool = False) -> List[str]:
        """Copy src_dir contents into dst_dir, returning profile-relative file paths."""
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        ensure_dir(dst_dir, uid, gid)
        for root, _, files in os.walk(src_dir):
            rel_sub = os.path.relpath(root, src_dir)
            target_root = dst_dir if rel_sub == "." else safe_join(dst_dir, rel_sub)
            ensure_dir(target_root, uid, gid)
            for fname in files:
                src_f = os.path.join(root, fname)
                dst_f = safe_join(target_root, fname)
                if skip_if_exists and os.path.exists(dst_f):
                    continue
                shutil.copy2(src_f, dst_f)
                chown_path(dst_f, uid, gid)
                recorded.append(os.path.relpath(dst_f, profile_dir))
        return recorded

    def _get_loader(self, game_record: dict) -> str:
        return (game_record.get("packageLoader") or "bepinex").lower()

    def _is_loader_pack_name(self, full_name: str, loader: str) -> bool:
        fn_low = (full_name or "").lower()
        if self.ecosystem is not None and self.ecosystem.get_modloader_mapping(full_name, loader):
            return True
        return any(
            k in fn_low
            for k in ("bepinexpack", "melonloader", "shimloader", "lovely", "returnofmodding", "hell2modding")
        )

    def _detect_modloader_pack(
        self, full_name: str, cache_dir: str, loader: str
    ) -> Optional[Dict[str, str]]:
        """Identify whether full_name/cache_dir is a modloader pack and resolve its loader + rootFolder."""
        if self.ecosystem is not None:
            mapping = self.ecosystem.get_modloader_mapping(full_name, loader)
            if mapping:
                return {
                    "loader": str(mapping.get("loader") or loader).lower(),
                    "rootFolder": str(mapping.get("rootFolder") or ""),
                }

        fn_low = (full_name or "").lower()
        if "bepinexpack" in fn_low or os.path.isdir(os.path.join(cache_dir, "BepInExPack", "BepInEx")):
            return {"loader": loader if "bepinex" in loader else "bepinex", "rootFolder": "BepInExPack"}
        if fn_low in ("lavagang-melonloader", "thunderstore-melonloader_signalis") or (
            os.path.isdir(os.path.join(cache_dir, "MelonLoader"))
            and any(os.path.isfile(os.path.join(cache_dir, d)) for d in ("winhttp.dll", "version.dll"))
        ):
            return {"loader": "melonloader", "rootFolder": ""}
        if fn_low in ("thunderstore-unreal_shimloader", "0xfff7-votv_shimloader") or (
            os.path.isdir(os.path.join(cache_dir, "UE4SS"))
            and os.path.isfile(os.path.join(cache_dir, "dwmapi.dll"))
        ):
            return {"loader": "shimloader", "rootFolder": ""}
        if fn_low == "thunderstore-lovely" or (
            os.path.isdir(os.path.join(cache_dir, "lovely"))
            and any(os.path.isfile(os.path.join(cache_dir, d)) for d in ("winmm.dll", "version.dll"))
        ):
            return {"loader": "lovely", "rootFolder": ""}
        if fn_low in ("returnofmodding-returnofmodding", "hell2modding-hell2modding") or os.path.isdir(
            os.path.join(cache_dir, "ReturnOfModdingPack")
        ):
            return {"loader": "return-of-modding", "rootFolder": "ReturnOfModdingPack"}
        return None

    def _deploy_modloader_pack(
        self,
        cache_dir: str,
        profile_dir: str,
        pack_meta: Dict[str, str],
        loader: str,
    ) -> List[str]:
        """Extract a modloader base package into profile_dir per r2modman installer rules."""
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        root_folder = pack_meta.get("rootFolder") or ""
        src_root = os.path.join(cache_dir, root_folder) if root_folder else cache_dir
        if not os.path.isdir(src_root):
            src_root = cache_dir

        if loader in ("bepinex", "bepinex-il2cpp"):
            bep_src = os.path.join(src_root, "BepInEx")
            if os.path.isdir(bep_src):
                recorded.extend(
                    self._copy_tree_collect(bep_src, safe_join(profile_dir, "BepInEx"), profile_dir, skip_if_exists=False)
                )
            for extra in ("dotnet", "unhollowed"):
                ex_src = os.path.join(src_root, extra)
                if os.path.isdir(ex_src):
                    recorded.extend(
                        self._copy_tree_collect(ex_src, safe_join(profile_dir, extra), profile_dir, skip_if_exists=False)
                    )
            return recorded

        if loader in ("melonloader", "recursive-melonloader"):
            for entry in os.listdir(src_root):
                low = entry.lower()
                if low in META_IGNORE_FILES:
                    continue
                src = os.path.join(src_root, entry)
                if os.path.isdir(src):
                    recorded.extend(
                        self._copy_tree_collect(src, safe_join(profile_dir, entry), profile_dir, skip_if_exists=False)
                    )
                else:
                    dst = safe_join(profile_dir, entry)
                    shutil.copy2(src, dst)
                    chown_path(dst, uid, gid)
                    recorded.append(os.path.relpath(dst, profile_dir))
            for dname in ("Mods", "Plugins", "UserData", "UserLibs"):
                ensure_dir(safe_join(profile_dir, dname), uid, gid)
            return recorded

        if loader == "shimloader":
            ue4ss_src = os.path.join(src_root, "UE4SS")
            if os.path.isdir(ue4ss_src):
                recorded.extend(
                    self._copy_tree_collect(ue4ss_src, safe_join(profile_dir, "UE4SS"), profile_dir, skip_if_exists=False)
                )
                ue4ss_mods = os.path.join(ue4ss_src, "Mods")
                if os.path.isdir(ue4ss_mods):
                    recorded.extend(
                        self._copy_tree_collect(
                            ue4ss_mods, safe_join(profile_dir, "shimloader", "mod"), profile_dir, skip_if_exists=False
                        )
                    )
            for entry in os.listdir(src_root):
                low = entry.lower()
                if low in META_IGNORE_FILES or entry == "UE4SS":
                    continue
                src = os.path.join(src_root, entry)
                if os.path.isdir(src):
                    recorded.extend(
                        self._copy_tree_collect(src, safe_join(profile_dir, entry), profile_dir, skip_if_exists=False)
                    )
                else:
                    dst = safe_join(profile_dir, entry)
                    shutil.copy2(src, dst)
                    chown_path(dst, uid, gid)
                    recorded.append(os.path.relpath(dst, profile_dir))
            for sub in ("mod", "pak", "cfg", "overlay"):
                ensure_dir(safe_join(profile_dir, "shimloader", sub), uid, gid)
            return recorded

        if loader == "lovely":
            lovely_src = os.path.join(src_root, "lovely")
            if os.path.isdir(lovely_src):
                recorded.extend(
                    self._copy_tree_collect(
                        lovely_src, safe_join(profile_dir, "mods", "lovely"), profile_dir, skip_if_exists=False
                    )
                )
            for entry in os.listdir(src_root):
                low = entry.lower()
                if low in META_IGNORE_FILES or low == "lovely":
                    continue
                src = os.path.join(src_root, entry)
                if not os.path.isdir(src):
                    dst = safe_join(profile_dir, entry)
                    shutil.copy2(src, dst)
                    chown_path(dst, uid, gid)
                    recorded.append(os.path.relpath(dst, profile_dir))
            ensure_dir(safe_join(profile_dir, "mods"), uid, gid)
            return recorded

        if loader == "return-of-modding":
            for entry in os.listdir(src_root):
                low = entry.lower()
                if low in META_IGNORE_FILES:
                    continue
                src = os.path.join(src_root, entry)
                if os.path.isdir(src):
                    recorded.extend(
                        self._copy_tree_collect(src, safe_join(profile_dir, entry), profile_dir, skip_if_exists=False)
                    )
                else:
                    dst = safe_join(profile_dir, entry)
                    shutil.copy2(src, dst)
                    chown_path(dst, uid, gid)
                    recorded.append(os.path.relpath(dst, profile_dir))
            for sub in ("plugins", "plugins_data", "config"):
                ensure_dir(safe_join(profile_dir, "ReturnOfModding", sub), uid, gid)
            return recorded

        return recorded

    def _deploy_from_cache(
        self,
        cache_dir: str,
        profile_dir: str,
        full_name: str,
        game_record: dict,
        enabled: bool = True,
    ) -> List[str]:
        """Deploy an extracted cache directory into profile_dir using loader-specific r2modman rules."""
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        ensure_dir(profile_dir, uid, gid)
        loader = self._get_loader(game_record)

        pack_meta = self._detect_modloader_pack(full_name, cache_dir, loader)
        if pack_meta:
            recorded = self._deploy_modloader_pack(cache_dir, profile_dir, pack_meta, loader)
            self._record_installed_files(profile_dir, full_name, recorded)
            return recorded

        if loader in ("melonloader", "recursive-melonloader"):
            recorded = self._deploy_melonloader_mod(cache_dir, profile_dir, full_name, loader=loader)
        elif loader == "shimloader":
            recorded = self._deploy_shimloader_mod(cache_dir, profile_dir, full_name)
        elif loader == "lovely":
            recorded = self._deploy_lovely_mod(cache_dir, profile_dir, full_name)
        elif loader == "return-of-modding":
            recorded = self._deploy_rom_mod(cache_dir, profile_dir, full_name)
        else:
            recorded = self._deploy_bepinex_mod(cache_dir, profile_dir, full_name, game_record)

        if not enabled:
            recorded = self._apply_toggle_state(profile_dir, full_name, recorded, enabled=False, loader=loader)

        self._record_installed_files(profile_dir, full_name, recorded)
        return recorded

    def _deploy_bepinex_mod(
        self,
        cache_dir: str,
        profile_dir: str,
        full_name: str,
        game_record: dict,
    ) -> List[str]:
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        has_bepinex_dir = os.path.isdir(os.path.join(cache_dir, "BepInEx"))
        plugin_subdir = safe_join(profile_dir, "BepInEx", "plugins", full_name)

        if has_bepinex_dir:
            bep_src = os.path.join(cache_dir, "BepInEx")
            for sub in os.listdir(bep_src):
                sub_src = os.path.join(bep_src, sub)
                if not os.path.isdir(sub_src):
                    continue
                low = sub.lower()
                if low == "config":
                    recorded.extend(
                        self._copy_tree_collect(
                            sub_src, safe_join(profile_dir, "BepInEx", "config"), profile_dir, skip_if_exists=True
                        )
                    )
                elif low in ("plugins", "patchers", "core", "monomod"):
                    dst_sub = safe_join(profile_dir, "BepInEx", sub, full_name)
                    recorded.extend(self._copy_tree_collect(sub_src, dst_sub, profile_dir))
                else:
                    dst_sub = safe_join(profile_dir, "BepInEx", sub)
                    recorded.extend(self._copy_tree_collect(sub_src, dst_sub, profile_dir))

        for entry in os.listdir(cache_dir):
            src = os.path.join(cache_dir, entry)
            low = entry.lower()
            if entry == "BepInEx" or low in META_IGNORE_FILES:
                continue
            if os.path.isdir(src):
                if low == "config":
                    recorded.extend(
                        self._copy_tree_collect(
                            src, safe_join(profile_dir, "BepInEx", "config"), profile_dir, skip_if_exists=True
                        )
                    )
                elif low in ("plugins", "patchers", "core", "monomod"):
                    dst_sub = safe_join(profile_dir, "BepInEx", low, full_name)
                    recorded.extend(self._copy_tree_collect(src, dst_sub, profile_dir))
                else:
                    dst_sub = safe_join(plugin_subdir, entry)
                    recorded.extend(self._copy_tree_collect(src, dst_sub, profile_dir))
            else:
                ensure_dir(plugin_subdir, uid, gid)
                dst_f = safe_join(plugin_subdir, entry)
                shutil.copy2(src, dst_f)
                chown_path(dst_f, uid, gid)
                recorded.append(os.path.relpath(dst_f, profile_dir))
        return recorded

    def _deploy_melonloader_mod(
        self,
        cache_dir: str,
        profile_dir: str,
        full_name: str,
        loader: str = "recursive-melonloader",
    ) -> List[str]:
        """Deploy MelonLoader / RecursiveMelonLoader plugin files per r2modman rules.

        recursive-melonloader (MelonLoader >= 0.7): copies UserData/* -> UserData/<full_name>/
        and everything else INCLUDING manifest.json -> Mods/<full_name>/ so MelonFolderHandler
        discovers subfolders, nested Mods/, Plugins/, and UserLibs/.
        Legacy melonloader: copies Mods/Plugins/UserLibs/UserData directly into profile root.
        """
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        recursive = (loader or "").lower() == "recursive-melonloader"

        if recursive:
            mods_subdir = safe_join(profile_dir, "Mods", full_name)
            ensure_dir(mods_subdir, uid, gid)
            for entry in os.listdir(cache_dir):
                src = os.path.join(cache_dir, entry)
                low = entry.lower()
                # Preserve manifest.json because MelonLoader >= 0.7 requires it inside Mods/<pkg>/
                if low != "manifest.json" and low in META_IGNORE_FILES:
                    continue
                if os.path.isdir(src):
                    if low == "userdata":
                        recorded.extend(
                            self._copy_tree_collect(src, safe_join(profile_dir, "UserData", full_name), profile_dir)
                        )
                    else:
                        recorded.extend(
                            self._copy_tree_collect(src, safe_join(mods_subdir, entry), profile_dir)
                        )
                else:
                    dst_f = safe_join(mods_subdir, entry)
                    shutil.copy2(src, dst_f)
                    chown_path(dst_f, uid, gid)
                    recorded.append(os.path.relpath(dst_f, profile_dir))
            return recorded

        # Legacy non-recursive melonloader: flat into Mods/, Plugins/, UserLibs/, UserData/
        for entry in os.listdir(cache_dir):
            src = os.path.join(cache_dir, entry)
            low = entry.lower()
            if low in META_IGNORE_FILES:
                continue
            if os.path.isdir(src):
                if low in ("mods", "mod"):
                    recorded.extend(self._copy_tree_collect(src, safe_join(profile_dir, "Mods"), profile_dir))
                elif low == "plugins":
                    recorded.extend(self._copy_tree_collect(src, safe_join(profile_dir, "Plugins"), profile_dir))
                elif low == "userdata":
                    recorded.extend(self._copy_tree_collect(src, safe_join(profile_dir, "UserData"), profile_dir))
                elif low == "userlibs":
                    recorded.extend(self._copy_tree_collect(src, safe_join(profile_dir, "UserLibs"), profile_dir))
                else:
                    recorded.extend(self._copy_tree_collect(src, safe_join(profile_dir, "Mods", entry), profile_dir))
            else:
                dst_dir = safe_join(profile_dir, "Mods")
                ensure_dir(dst_dir, uid, gid)
                dst_f = safe_join(dst_dir, entry)
                shutil.copy2(src, dst_f)
                chown_path(dst_f, uid, gid)
                recorded.append(os.path.relpath(dst_f, profile_dir))
        return recorded

    def _deploy_shimloader_mod(self, cache_dir: str, profile_dir: str, full_name: str) -> List[str]:
        """Deploy Shimloader (UE4SS) plugin/pak/cfg/overlay files per r2modman rules."""
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []

        shim_root = os.path.join(cache_dir, "shimloader")
        if os.path.isdir(shim_root):
            for sub in os.listdir(shim_root):
                sub_src = os.path.join(shim_root, sub)
                if not os.path.isdir(sub_src):
                    continue
                low = sub.lower()
                if low in ("mod", "pak", "cfg", "overlay"):
                    recorded.extend(
                        self._copy_tree_collect(
                            sub_src,
                            safe_join(profile_dir, "shimloader", low, full_name),
                            profile_dir,
                            skip_if_exists=(low == "cfg"),
                        )
                    )
                else:
                    recorded.extend(
                        self._copy_tree_collect(
                            sub_src, safe_join(profile_dir, "shimloader", "mod", full_name, sub), profile_dir
                        )
                    )

        for entry in os.listdir(cache_dir):
            src = os.path.join(cache_dir, entry)
            low = entry.lower()
            if entry == "shimloader" or low in META_IGNORE_FILES:
                continue
            if os.path.isdir(src):
                if low == "mod":
                    recorded.extend(
                        self._copy_tree_collect(src, safe_join(profile_dir, "shimloader", "mod", full_name), profile_dir)
                    )
                elif low in ("pak", "paks"):
                    recorded.extend(
                        self._copy_tree_collect(src, safe_join(profile_dir, "shimloader", "pak", full_name), profile_dir)
                    )
                elif low in ("cfg", "config"):
                    recorded.extend(
                        self._copy_tree_collect(
                            src, safe_join(profile_dir, "shimloader", "cfg", full_name), profile_dir, skip_if_exists=True
                        )
                    )
                elif low == "overlay":
                    recorded.extend(
                        self._copy_tree_collect(src, safe_join(profile_dir, "shimloader", "overlay", full_name), profile_dir)
                    )
                else:
                    recorded.extend(
                        self._copy_tree_collect(
                            src, safe_join(profile_dir, "shimloader", "mod", full_name, entry), profile_dir
                        )
                    )
            else:
                route = "pak" if low.endswith(".pak") else "mod"
                dst_dir = safe_join(profile_dir, "shimloader", route, full_name)
                ensure_dir(dst_dir, uid, gid)
                dst_f = safe_join(dst_dir, entry)
                shutil.copy2(src, dst_f)
                chown_path(dst_f, uid, gid)
                recorded.append(os.path.relpath(dst_f, profile_dir))
        return recorded

    def _deploy_lovely_mod(self, cache_dir: str, profile_dir: str, full_name: str) -> List[str]:
        """Deploy Lovely (Balatro) plugin files flat into mods/<full_name>/."""
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        mod_dir = safe_join(profile_dir, "mods", full_name)
        ensure_dir(mod_dir, uid, gid)

        for entry in os.listdir(cache_dir):
            src = os.path.join(cache_dir, entry)
            low = entry.lower()
            if low in META_IGNORE_FILES:
                continue
            if os.path.isdir(src):
                recorded.extend(self._copy_tree_collect(src, safe_join(mod_dir, entry), profile_dir))
            else:
                dst_f = safe_join(mod_dir, entry)
                shutil.copy2(src, dst_f)
                chown_path(dst_f, uid, gid)
                recorded.append(os.path.relpath(dst_f, profile_dir))
        return recorded

    def _deploy_rom_mod(self, cache_dir: str, profile_dir: str, full_name: str) -> List[str]:
        """Deploy ReturnOfModding (Hades II / RoRR) files into ReturnOfModding/{plugins,plugins_data,config}/<full_name>."""
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        plugins_dir = safe_join(profile_dir, "ReturnOfModding", "plugins", full_name)

        rom_src = os.path.join(cache_dir, "ReturnOfModding")
        if os.path.isdir(rom_src):
            for sub in os.listdir(rom_src):
                sub_src = os.path.join(rom_src, sub)
                if not os.path.isdir(sub_src):
                    continue
                low = sub.lower()
                if low in ("plugins", "plugins_data", "config"):
                    recorded.extend(
                        self._copy_tree_collect(
                            sub_src,
                            safe_join(profile_dir, "ReturnOfModding", low, full_name),
                            profile_dir,
                            skip_if_exists=(low == "config"),
                        )
                    )
                else:
                    recorded.extend(
                        self._copy_tree_collect(sub_src, safe_join(plugins_dir, sub), profile_dir)
                    )

        for entry in os.listdir(cache_dir):
            src = os.path.join(cache_dir, entry)
            low = entry.lower()
            if entry == "ReturnOfModding" or low in META_IGNORE_FILES:
                continue
            if os.path.isdir(src):
                if low in ("plugins", "plugins_data", "config"):
                    recorded.extend(
                        self._copy_tree_collect(
                            src,
                            safe_join(profile_dir, "ReturnOfModding", low, full_name),
                            profile_dir,
                            skip_if_exists=(low == "config"),
                        )
                    )
                else:
                    recorded.extend(self._copy_tree_collect(src, safe_join(plugins_dir, entry), profile_dir))
            else:
                ensure_dir(plugins_dir, uid, gid)
                dst_f = safe_join(plugins_dir, entry)
                shutil.copy2(src, dst_f)
                chown_path(dst_f, uid, gid)
                recorded.append(os.path.relpath(dst_f, profile_dir))
        return recorded

    def _apply_toggle_state(
        self,
        profile_dir: str,
        full_name: str,
        recorded_files: List[str],
        enabled: bool,
        loader: str = "bepinex",
    ) -> List[str]:
        """Toggle a mod enabled/disabled using each loader's native mechanism (.old or .lovelyignore)."""
        loader = (loader or "bepinex").lower()

        if loader == "lovely":
            mod_dir = safe_join(profile_dir, "mods", full_name)
            if os.path.isdir(mod_dir):
                ignore_file = safe_join(mod_dir, ".lovelyignore")
                if enabled:
                    if os.path.isfile(ignore_file):
                        try:
                            os.unlink(ignore_file)
                        except OSError:
                            pass
                else:
                    atomic_write_text(ignore_file, "")
            return list(recorded_files)

        toggle_exts = TOGGLE_EXTS_BY_LOADER.get(loader, (".dll", ".mm.dll"))
        candidates = set()
        for rel in recorded_files:
            candidates.add(safe_join(profile_dir, rel))

        search_bases = {
            "melonloader": ("Mods", "Plugins"),
            "recursive-melonloader": ("Mods", "Plugins"),
            "shimloader": ("shimloader/mod", "shimloader/pak"),
            "return-of-modding": ("ReturnOfModding/plugins",),
        }.get(loader, ("BepInEx/plugins", "BepInEx/patchers", "BepInEx/monomod"))

        for base_sub in search_bases:
            mod_dir = safe_join(profile_dir, base_sub, full_name)
            if os.path.isdir(mod_dir):
                for root, _, files in os.walk(mod_dir):
                    for fn in files:
                        candidates.add(os.path.join(root, fn))

        updated_recorded = list(recorded_files)
        for fpath in sorted(candidates):
            if not os.path.isfile(fpath):
                continue
            low = fpath.lower()
            if os.path.basename(low) in PROXY_DLL_NAMES:
                continue
            if enabled and any(low.endswith(ext + ".old") for ext in toggle_exts):
                new_path = fpath[:-4]
                os.replace(fpath, new_path)
            elif not enabled and any(low.endswith(ext) for ext in toggle_exts):
                new_path = fpath + ".old"
                os.replace(fpath, new_path)
            else:
                continue

            old_rel = os.path.relpath(fpath, profile_dir)
            new_rel = os.path.relpath(new_path, profile_dir)
            if old_rel in updated_recorded:
                updated_recorded = [new_rel if p == old_rel else p for p in updated_recorded]

        return updated_recorded

    def install_mods(
        self,
        game_record: dict,
        profile_name: str,
        specs: List[Tuple[str, Optional[str]]],
        enabled_overrides: Optional[Dict[str, bool]] = None,
        exact_versions: bool = False,
    ) -> Dict[str, Any]:
        """Install one or more Thunderstore packages + dependencies into profile_name."""
        community = game_record["label"]
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        enabled_overrides = enabled_overrides or {}

        current_mods = self.r2_store.read_mods(internal_name, profile_name)
        by_name = {m.get("name"): i for i, m in enumerate(current_mods) if m.get("name")}
        installed_versions: Dict[str, str] = {}
        for m in current_mods:
            mname = m.get("name")
            if mname:
                mv = m.get("versionNumber") or {}
                installed_versions[mname] = f"{mv.get('major', 0)}.{mv.get('minor', 0)}.{mv.get('patch', 0)}"

        resolved, missing = self.ts_client.resolve_dependencies(
            community,
            specs,
            exact_versions=exact_versions,
            installed_versions=installed_versions,
        )
        explicit_names = {s[0] for s in specs}

        installed_now: List[str] = []
        for pkg, ver in resolved:
            full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
            ver_str = ver.get("version_number") or "0.0.0"

            explicit_req = full_name in explicit_names
            if full_name in by_name and not explicit_req:
                existing_ver = installed_versions.get(full_name, "0.0.0")
                # Never downgrade or redundantly reinstall an already-present dependency.
                if parse_semver(existing_ver) >= parse_semver(ver_str):
                    continue

            cache_dir = self._ensure_cached_package(internal_name, pkg, ver)
            if full_name in enabled_overrides:
                want_enabled = enabled_overrides[full_name]
            elif full_name in by_name:
                want_enabled = bool(current_mods[by_name[full_name]].get("enabled", True))
            else:
                want_enabled = True

            # Remove previous version files cleanly before upgrading/reinstalling
            if full_name in by_name:
                self._remove_mod_files(profile_dir, full_name, game_record=game_record)

            self._deploy_from_cache(cache_dir, profile_dir, full_name, game_record, enabled=want_enabled)
            new_entry = self.r2_store.build_manifest_v2(pkg, ver, enabled=want_enabled)

            if full_name in by_name:
                current_mods[by_name[full_name]] = new_entry
            else:
                by_name[full_name] = len(current_mods)
                current_mods.append(new_entry)
            installed_versions[full_name] = ver_str
            installed_now.append(f"{full_name}-{ver_str}")

        self.r2_store.write_mods(internal_name, profile_name, current_mods)
        return {
            "installed": installed_now,
            "missing": missing,
            "totalMods": len(current_mods),
        }

    def update_all_mods(self, game_record: dict, profile_name: str) -> Dict[str, Any]:
        """Update all installed mods in profile_name that have newer active versions on Thunderstore."""
        community = game_record["label"]
        internal_name = game_record["internalFolderName"]
        current_mods = self.r2_store.read_mods(internal_name, profile_name)
        packages = self.ts_client.get_packages(community, force_refresh=True)
        lookup = self.ts_client.build_lookup(packages)

        to_update: List[Tuple[str, Optional[str]]] = []
        enabled_overrides: Dict[str, bool] = {}
        for m in current_mods:
            name = m.get("name")
            if not name or name not in lookup:
                continue
            mv = m.get("versionNumber") or {}
            cur_ver = f"{mv.get('major', 0)}.{mv.get('minor', 0)}.{mv.get('patch', 0)}"
            latest = self.ts_client.pick_version(lookup[name], None)
            if not latest:
                continue
            latest_ver = latest.get("version_number") or "0.0.0"
            if parse_semver(latest_ver) > parse_semver(cur_ver):
                to_update.append((name, latest_ver))
                enabled_overrides[name] = bool(m.get("enabled", True))

        if not to_update:
            return {"installed": [], "missing": [], "totalMods": len(current_mods), "updatedCount": 0}

        res = self.install_mods(
            game_record,
            profile_name,
            to_update,
            enabled_overrides=enabled_overrides,
            exact_versions=False,
        )
        res["updatedCount"] = len(to_update)
        return res

    def _remove_mod_files(self, profile_dir: str, full_name: str, game_record: Optional[dict] = None) -> None:
        loader = self._get_loader(game_record or {})
        is_pack = self._is_loader_pack_name(full_name, loader)

        recorded = self._read_recorded_files(profile_dir, full_name)
        for rel in recorded:
            norm = rel.replace("\\", "/")
            if (
                norm.startswith("BepInEx/config/")
                or "/config/" in norm
                or norm.startswith("shimloader/cfg/")
                or (norm.startswith("ReturnOfModding/plugins_data/") and "/cache/" in norm)
            ):
                continue  # Preserve user configs and RoM cache on uninstall/upgrade
            fpath = safe_join(profile_dir, rel)
            for candidate in (
                fpath,
                fpath + ".old",
            ):
                if os.path.isfile(candidate):
                    try:
                        os.unlink(candidate)
                    except OSError:
                        pass

        # Remove canonical loader mod subdirs named after the package (never touching configs or RoM cache)
        rm_subdirs = {
            "melonloader": ("Mods", "Plugins", "UserLibs"),
            "recursive-melonloader": ("Mods", "Plugins", "UserLibs"),
            "shimloader": ("shimloader/mod", "shimloader/pak", "shimloader/overlay"),
            "lovely": ("mods",),
            "return-of-modding": ("ReturnOfModding/plugins",),
        }.get(loader, ("BepInEx/plugins", "BepInEx/patchers", "BepInEx/monomod"))

        if not is_pack:
            for sub in rm_subdirs:
                mod_dir = safe_join(profile_dir, sub, full_name)
                if os.path.isdir(mod_dir):
                    shutil.rmtree(mod_dir, ignore_errors=True)
            if loader == "return-of-modding":
                pdata_dir = safe_join(profile_dir, "ReturnOfModding", "plugins_data", full_name)
                if os.path.isdir(pdata_dir):
                    for entry in os.listdir(pdata_dir):
                        if entry == "cache":
                            continue
                        p = os.path.join(pdata_dir, entry)
                        if os.path.isdir(p):
                            shutil.rmtree(p, ignore_errors=True)
                        else:
                            try:
                                os.unlink(p)
                            except OSError:
                                pass
        else:
            # Clean loader pack runtime directories
            if "bepinex" in loader:
                core_dir = safe_join(profile_dir, "BepInEx", "core")
                if os.path.isdir(core_dir):
                    shutil.rmtree(core_dir, ignore_errors=True)
            elif "melonloader" in loader:
                ml_dir = safe_join(profile_dir, "MelonLoader")
                if os.path.isdir(ml_dir):
                    shutil.rmtree(ml_dir, ignore_errors=True)
            elif loader == "shimloader":
                ue_dir = safe_join(profile_dir, "UE4SS")
                if os.path.isdir(ue_dir):
                    shutil.rmtree(ue_dir, ignore_errors=True)
            elif loader == "lovely":
                lv_dir = safe_join(profile_dir, "mods", "lovely")
                if os.path.isdir(lv_dir):
                    shutil.rmtree(lv_dir, ignore_errors=True)
            elif loader == "return-of-modding":
                rom_rt = safe_join(profile_dir, "ReturnOfModding", "ReturnOfModding")
                if os.path.isdir(rom_rt):
                    shutil.rmtree(rom_rt, ignore_errors=True)

        sfile = self._state_file(profile_dir, full_name)
        if os.path.isfile(sfile):
            try:
                os.unlink(sfile)
            except OSError:
                pass

    def toggle_mod(self, game_record: dict, profile_name: str, full_name: str, enabled: bool) -> Dict[str, Any]:
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        mods = self.r2_store.read_mods(internal_name, profile_name)

        found = False
        for mod in mods:
            if mod.get("name") == full_name:
                mod["enabled"] = bool(enabled)
                found = True
        if not found:
            raise ValueError(f"Mod {full_name} not found in profile {profile_name}")

        loader = self._get_loader(game_record)
        recorded = self._read_recorded_files(profile_dir, full_name)
        updated = self._apply_toggle_state(profile_dir, full_name, recorded, enabled=bool(enabled), loader=loader)
        if recorded:
            self._record_installed_files(profile_dir, full_name, updated)
        self.r2_store.write_mods(internal_name, profile_name, mods)
        return {"ok": True, "name": full_name, "enabled": bool(enabled)}

    def set_all_mods_enabled(
        self,
        game_record: dict,
        profile_name: str,
        enabled: bool,
        include_loader: bool = False,
    ) -> Dict[str, Any]:
        """Enable or disable all installed mods in profile_name in a single pass."""
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        mods = self.r2_store.read_mods(internal_name, profile_name)
        loader = self._get_loader(game_record)
        want = bool(enabled)

        changed = 0
        skipped_loader = 0
        for mod in mods:
            name = mod.get("name")
            if not name:
                continue
            if not include_loader and self._is_loader_pack_name(name, loader):
                skipped_loader += 1
                continue
            if bool(mod.get("enabled", True)) == want:
                continue
            mod["enabled"] = want
            recorded = self._read_recorded_files(profile_dir, name)
            updated = self._apply_toggle_state(profile_dir, name, recorded, enabled=want, loader=loader)
            if recorded:
                self._record_installed_files(profile_dir, name, updated)
            changed += 1

        if changed > 0:
            self.r2_store.write_mods(internal_name, profile_name, mods)
        return {
            "ok": True,
            "enabled": want,
            "changedCount": changed,
            "skippedLoader": skipped_loader,
            "totalMods": len(mods),
        }

    def uninstall_mod(self, game_record: dict, profile_name: str, full_name: str) -> Dict[str, Any]:
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        mods = self.r2_store.read_mods(internal_name, profile_name)
        new_mods = [m for m in mods if m.get("name") != full_name]
        self._remove_mod_files(profile_dir, full_name, game_record=game_record)
        self.r2_store.write_mods(internal_name, profile_name, new_mods)
        return {"ok": True, "removed": full_name, "totalMods": len(new_mods)}

    def import_profile_code(
        self,
        game_record: dict,
        code: str,
        target_profile_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Download an r2modman share code, create/update profile, install mods, and apply configs."""
        zip_bytes = self.ts_client.download_profile_code(code)
        internal_name = game_record["internalFolderName"]

        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            names = zf.namelist()
            if "export.r2x" not in names:
                raise ValueError("Invalid .r2z archive: export.r2x missing")
            export_data = yaml_load(zf.read("export.r2x").decode("utf-8")) or {}

            chosen_name = target_profile_name or export_data.get("profileName") or "Imported"
            chosen_name = sanitize_profile_name(str(chosen_name))
            profile_dir = self.r2_store.ensure_profile(internal_name, chosen_name)

            specs: List[Tuple[str, Optional[str]]] = []
            enabled_overrides: Dict[str, bool] = {}
            for entry in export_data.get("mods") or []:
                m_name = str(entry.get("name") or "").strip()
                if not m_name:
                    continue
                v = entry.get("version") or {}
                ver_str = f"{v.get('major', 0)}.{v.get('minor', 0)}.{v.get('patch', 0)}"
                specs.append((m_name, ver_str))
                enabled_overrides[m_name] = bool(entry.get("enabled", True))

            install_res = self.install_mods(
                game_record,
                chosen_name,
                specs,
                enabled_overrides=enabled_overrides,
                exact_versions=True,
            )

            # Extract exported configs cleanly without clobbering mods.yml / export.r2x
            _, uid, gid, _ = get_target_user_info()
            configs_written = 0
            for info in zf.infolist():
                rel = info.filename.replace("\\", "/").lstrip("/")
                if not rel or rel.endswith("/") or rel in ("export.r2x", "mods.yml"):
                    continue
                if rel.startswith("config/"):
                    dest = safe_join(profile_dir, "BepInEx", rel)
                else:
                    dest = safe_join(profile_dir, rel)
                ensure_dir(os.path.dirname(dest), uid, gid)
                with zf.open(info, "r") as src:
                    from .utils import atomic_write_bytes

                    atomic_write_bytes(dest, src.read(), uid=uid, gid=gid)
                configs_written += 1

        return {
            "profileName": chosen_name,
            "installed": install_res["installed"],
            "missing": install_res["missing"],
            "configsWritten": configs_written,
        }

    def export_profile_code(self, game_record: dict, profile_name: str) -> Dict[str, Any]:
        """Build an r2modman-compatible .r2z payload and upload it to Thunderstore."""
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        mods = self.r2_store.read_mods(internal_name, profile_name)

        export_mods = []
        for m in mods:
            name = m.get("name")
            if not name:
                continue
            ver = m.get("versionNumber") or {}
            export_mods.append({
                "name": name,
                "version": {
                    "major": int(ver.get("major", 0)),
                    "minor": int(ver.get("minor", 0)),
                    "patch": int(ver.get("patch", 0)),
                },
                "enabled": bool(m.get("enabled", True)),
            })

        export_yaml = yaml_dump({"profileName": profile_name, "mods": export_mods})

        buf = io.BytesIO()
        files_included = 0
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("export.r2x", export_yaml.encode("utf-8"))

            # Include BepInEx/config under config/ (r2modman convention)
            bep_cfg = os.path.join(profile_dir, "BepInEx", "config")
            if os.path.isdir(bep_cfg):
                for root, _, files in os.walk(bep_cfg):
                    for fn in files:
                        fpath = os.path.join(root, fn)
                        arcname = os.path.join("config", os.path.relpath(fpath, bep_cfg)).replace("\\", "/")
                        zf.write(fpath, arcname)
                        files_included += 1

            # Include other top-level/profile config files outside loader runtime folders
            for root, dirs, files in os.walk(profile_dir):
                rel_root = os.path.relpath(root, profile_dir).replace("\\", "/")
                # Prune loader binary/runtime folders while preserving config dirs
                pruned = []
                for d in dirs:
                    if d in ("dotnet", "_state", "MelonLoader", "UE4SS"):
                        continue
                    if rel_root == "." and d in ("Mods", "Plugins", "UserLibs"):
                        continue
                    if rel_root == "BepInEx" and d in ("config", "core"):
                        continue
                    if rel_root == "shimloader" and d in ("mod", "pak", "overlay"):
                        continue
                    if rel_root == "ReturnOfModding" and d in ("plugins", "ReturnOfModding"):
                        continue
                    pruned.append(d)
                dirs[:] = pruned

                for fn in files:
                    low = fn.lower()
                    if low == "mods.yml" or (
                        low == "manifest.json"
                        and (rel_root.startswith("BepInEx/plugins/") or rel_root.startswith("mods/"))
                    ):
                        continue
                    if low.endswith(CONFIG_EXTENSIONS):
                        fpath = os.path.join(root, fn)
                        arcname = os.path.relpath(fpath, profile_dir).replace("\\", "/")
                        zf.write(fpath, arcname)
                        files_included += 1

        zip_bytes = buf.getvalue()
        key = self.ts_client.upload_profile_code(zip_bytes)
        return {
            "code": key,
            "modCount": len(export_mods),
            "configCount": files_included,
            "sizeBytes": len(zip_bytes),
        }
