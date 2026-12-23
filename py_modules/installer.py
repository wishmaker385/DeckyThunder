"""Mod package downloader, deployer, toggler, uninstaller, and .r2z profile importer/exporter."""

from concurrent.futures import ThreadPoolExecutor, as_completed
import io
import json
import os
import shutil
import threading
import zipfile
from typing import Any, Callable, Dict, List, Optional, Tuple

from .gb_rules import GameBananaRuleRegistry
from .r2_store import R2Store
from .thunderstore import ThunderstoreClient
from .utils import (
    atomic_write_bytes,
    atomic_write_text,
    chown_path,
    chown_tree,
    dir_size_bytes,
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

ProgressCallback = Callable[[str, int, int, str, str], None]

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

    def __init__(
        self,
        r2_store: R2Store,
        ts_client: ThunderstoreClient,
        ecosystem: Optional[Any] = None,
        gb_rules: Optional[GameBananaRuleRegistry] = None,
    ) -> None:
        self.r2_store = r2_store
        self.ts_client = ts_client
        self.ecosystem = ecosystem
        self.gb_rules = gb_rules or GameBananaRuleRegistry()
        self._gb_lock = threading.Lock()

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

    def _mod_search_dirs(self, profile_dir: str, full_name: str, loader: str) -> List[str]:
        ldr = (loader or "bepinex").lower()
        if ldr in ("melonloader", "recursive-melonloader"):
            subs = ("Mods", "Plugins")
        elif ldr == "shimloader":
            subs = ("shimloader/mod", "shimloader/pak")
        elif ldr == "lovely":
            subs = ("mods",)
        elif ldr == "return-of-modding":
            subs = ("ReturnOfModding/plugins",)
        else:
            subs = ("BepInEx/plugins", "BepInEx/patchers", "BepInEx/monomod")
        return [safe_join(profile_dir, sub, full_name) for sub in subs]

    def resolve_mod_icon_path(
        self, internal_name: str, profile_name: str, full_name: str, version: str, loader: str = "bepinex"
    ) -> Optional[str]:
        """Locate local cached icon.png across all supported loaders."""
        profile_dir = self.r2_store.profile_dir(internal_name, profile_name)
        candidates = [
            os.path.join(d, "icon.png") for d in self._mod_search_dirs(profile_dir, full_name, loader)
        ]
        candidates.append(os.path.join(self.r2_store.package_cache_dir(internal_name, full_name, version), "icon.png"))
        for path in candidates:
            if os.path.isfile(path):
                return path
        return None

    def read_mod_readme(
        self, internal_name: str, profile_name: str, full_name: str, version: str, loader: str = "bepinex"
    ) -> str:
        """Read README.md from the mod's deployed folder or cache directory if available."""
        profile_dir = self.r2_store.profile_dir(internal_name, profile_name)
        search_dirs = [
            self.r2_store.package_cache_dir(internal_name, full_name, version),
            *self._mod_search_dirs(profile_dir, full_name, loader),
        ]
        for sdir in search_dirs:
            if not os.path.isdir(sdir):
                continue
            try:
                for entry in os.listdir(sdir):
                    if entry.lower() in ("readme.md", "readme.txt"):
                        fpath = os.path.join(sdir, entry)
                        if os.path.isfile(fpath) and os.path.getsize(fpath) <= 262144:
                            with open(fpath, "r", encoding="utf-8", errors="replace") as f:
                                return f.read()
            except OSError:
                continue
        return ""

    def _prefetch_packages_parallel(
        self,
        internal_name: str,
        items: List[Tuple[dict, dict]],
        progress_cb: Optional[ProgressCallback] = None,
        max_workers: int = 4,
    ) -> Tuple[Dict[Tuple[str, str], str], Dict[Tuple[str, str], str]]:
        """Download and extract uncached packages concurrently. Returns (cache_dirs, errors)."""
        cache_dirs: Dict[Tuple[str, str], str] = {}
        errors: Dict[Tuple[str, str], str] = {}
        to_download: List[Tuple[Tuple[str, str], dict, dict]] = []

        for pkg, ver in items:
            full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
            ver_str = ver.get("version_number") or "0.0.0"
            key = (full_name, ver_str)
            cdir = self.r2_store.package_cache_dir(internal_name, full_name, ver_str)
            if os.path.isdir(cdir) and os.path.isfile(os.path.join(cdir, "manifest.json")):
                cache_dirs[key] = cdir
            else:
                to_download.append((key, pkg, ver))

        if not to_download:
            return cache_dirs, errors

        total = len(to_download)
        done = 0

        def _worker(entry: Tuple[Tuple[str, str], dict, dict]) -> Tuple[Tuple[str, str], str]:
            key, pkg, ver = entry
            return key, self._ensure_cached_package(internal_name, pkg, ver)

        workers = max(1, min(max_workers, total))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = {pool.submit(_worker, entry): entry[0] for entry in to_download}
            for fut in as_completed(futs):
                key = futs[fut]
                done += 1
                try:
                    k, cdir = fut.result()
                    cache_dirs[k] = cdir
                    if progress_cb:
                        progress_cb("download", done, total, k[0], f"Downloaded {k[0]} v{k[1]} ({done}/{total})")
                except Exception as exc:
                    errors[key] = str(exc)
                    if progress_cb:
                        progress_cb("download", done, total, key[0], f"Failed {key[0]} v{key[1]}: {exc}")

        return cache_dirs, errors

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
        continue_on_error: bool = False,
        progress_cb: Optional[ProgressCallback] = None,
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

        if progress_cb:
            progress_cb("resolve", 0, max(1, len(specs)), "", "Resolving dependencies...")

        resolved, missing = self.ts_client.resolve_dependencies(
            community,
            specs,
            exact_versions=exact_versions,
            installed_versions=installed_versions,
        )
        explicit_names = {s[0] for s in specs}

        to_install: List[Tuple[dict, dict]] = []
        for pkg, ver in resolved:
            full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
            ver_str = ver.get("version_number") or "0.0.0"
            explicit_req = full_name in explicit_names
            if full_name in by_name and not explicit_req:
                existing_ver = installed_versions.get(full_name, "0.0.0")
                if parse_semver(existing_ver) >= parse_semver(ver_str):
                    continue
            to_install.append((pkg, ver))

        cache_dirs, dl_errors = self._prefetch_packages_parallel(
            internal_name, to_install, progress_cb=progress_cb
        )

        installed_now: List[str] = []
        failed: List[Dict[str, str]] = []
        total = len(to_install)

        for idx, (pkg, ver) in enumerate(to_install, start=1):
            full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
            ver_str = ver.get("version_number") or "0.0.0"
            key = (full_name, ver_str)

            if key in dl_errors:
                err_msg = dl_errors[key]
                if not continue_on_error:
                    raise RuntimeError(f"Failed downloading {full_name}-{ver_str}: {err_msg}")
                failed.append({"name": f"{full_name}-{ver_str}", "error": err_msg})
                continue

            cache_dir = cache_dirs.get(key)
            if not cache_dir:
                err_msg = "Package cache directory missing after download"
                if not continue_on_error:
                    raise RuntimeError(f"{full_name}-{ver_str}: {err_msg}")
                failed.append({"name": f"{full_name}-{ver_str}", "error": err_msg})
                continue

            if progress_cb:
                progress_cb("deploy", idx, total, full_name, f"Installing {full_name} v{ver_str} ({idx}/{total})")

            try:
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
            except Exception as exc:
                if not continue_on_error:
                    raise
                failed.append({"name": f"{full_name}-{ver_str}", "error": str(exc)})

        self.r2_store.write_mods(internal_name, profile_name, current_mods)
        if progress_cb:
            progress_cb("done", total, total, "", f"Installed {len(installed_now)} package(s)")
        return {
            "installed": installed_now,
            "missing": missing,
            "failed": failed,
            "totalMods": len(current_mods),
        }

    def update_all_mods(
        self,
        game_record: dict,
        profile_name: str,
        force_refresh: bool = False,
        progress_cb: Optional[ProgressCallback] = None,
    ) -> Dict[str, Any]:
        """Update all installed mods in profile_name that have newer active versions on Thunderstore."""
        community = game_record["label"]
        internal_name = game_record["internalFolderName"]
        current_mods = self.r2_store.read_mods(internal_name, profile_name)
        packages = self.ts_client.get_packages(community, force_refresh=force_refresh)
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
            return {"installed": [], "missing": [], "failed": [], "totalMods": len(current_mods), "updatedCount": 0}

        res = self.install_mods(
            game_record,
            profile_name,
            to_update,
            enabled_overrides=enabled_overrides,
            exact_versions=False,
            continue_on_error=True,
            progress_cb=progress_cb,
        )
        res["updatedCount"] = len(res["installed"])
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

    def get_uninstall_impact(self, game_record: dict, profile_name: str, full_name: str) -> Dict[str, Any]:
        """Compute reverse dependents and removable orphan dependencies if full_name is uninstalled."""
        internal_name = game_record["internalFolderName"]
        loader = self._get_loader(game_record)
        mods = self.r2_store.read_mods(internal_name, profile_name)
        by_name = {m.get("name"): m for m in mods if m.get("name")}
        if full_name not in by_name:
            return {"dependents": [], "removableOrphans": []}

        # Build dependency map (pkg -> set of direct dependency package names)
        deps_of: Dict[str, set] = {}
        for name, m in by_name.items():
            dset = set()
            for dep in m.get("dependencies") or []:
                dn, _ = parse_package_string(dep)
                if dn:
                    dset.add(dn)
            deps_of[name] = dset

        dependents = sorted(
            name for name, dset in deps_of.items() if name != full_name and full_name in dset
        )

        # Iteratively find installed dependencies of full_name that no remaining mod depends on
        remaining = {n for n in by_name if n != full_name}
        orphans: List[str] = []
        candidate_queue = list(deps_of.get(full_name) or [])
        checked = set()
        while candidate_queue:
            cand = candidate_queue.pop(0)
            if cand in checked or cand not in remaining:
                continue
            checked.add(cand)
            if self._is_loader_pack_name(cand, loader):
                continue
            still_needed = any(cand in deps_of.get(other, set()) for other in remaining if other != cand)
            if not still_needed:
                orphans.append(cand)
                remaining.remove(cand)
                for sub_dep in deps_of.get(cand) or []:
                    if sub_dep in remaining:
                        candidate_queue.append(sub_dep)

        return {
            "dependents": dependents,
            "removableOrphans": orphans,
        }

    def uninstall_mod(
        self,
        game_record: dict,
        profile_name: str,
        full_name: str,
        remove_orphans: bool = False,
    ) -> Dict[str, Any]:
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        to_remove = [full_name]
        if remove_orphans:
            impact = self.get_uninstall_impact(game_record, profile_name, full_name)
            to_remove.extend(impact["removableOrphans"])

        remove_set = set(to_remove)
        mods = self.r2_store.read_mods(internal_name, profile_name)
        new_mods = [m for m in mods if m.get("name") not in remove_set]
        for name in to_remove:
            self._remove_mod_files(profile_dir, name, game_record=game_record)
        self.r2_store.write_mods(internal_name, profile_name, new_mods)
        return {
            "ok": True,
            "removed": full_name,
            "removedAll": to_remove,
            "totalMods": len(new_mods),
        }

    def clone_profile(self, game_record: dict, source_profile: str, new_profile: str) -> Dict[str, Any]:
        """Duplicate an existing profile directory into a new profile name."""
        internal_name = game_record["internalFolderName"]
        src_name = sanitize_profile_name(source_profile)
        dst_name = sanitize_profile_name(new_profile)
        src_dir = self.r2_store.profile_dir(internal_name, src_name)
        dst_dir = self.r2_store.profile_dir(internal_name, dst_name)
        if not os.path.isdir(src_dir):
            raise ValueError(f"Source profile not found: {src_name}")
        if os.path.exists(dst_dir):
            raise ValueError(f"Profile already exists: {dst_name}")
        shutil.copytree(src_dir, dst_dir)
        chown_tree(dst_dir)
        return {"ok": True, "profileName": dst_name}

    def rename_profile(self, game_record: dict, old_profile: str, new_profile: str) -> Dict[str, Any]:
        """Rename a non-Default profile directory."""
        internal_name = game_record["internalFolderName"]
        old_name = sanitize_profile_name(old_profile)
        new_name = sanitize_profile_name(new_profile)
        if old_name == "Default":
            raise ValueError("Cannot rename the Default profile")
        old_dir = self.r2_store.profile_dir(internal_name, old_name)
        new_dir = self.r2_store.profile_dir(internal_name, new_name)
        if not os.path.isdir(old_dir):
            raise ValueError(f"Profile not found: {old_name}")
        if os.path.exists(new_dir):
            raise ValueError(f"Profile already exists: {new_name}")
        os.rename(old_dir, new_dir)
        return {"ok": True, "oldName": old_name, "profileName": new_name}

    def _apply_r2z_bytes(
        self,
        game_record: dict,
        zip_bytes: bytes,
        target_profile_name: Optional[str] = None,
        progress_cb: Optional[ProgressCallback] = None,
    ) -> Dict[str, Any]:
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
                continue_on_error=True,
                progress_cb=progress_cb,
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
                    atomic_write_bytes(dest, src.read(), uid=uid, gid=gid)
                configs_written += 1

        return {
            "profileName": chosen_name,
            "installed": install_res["installed"],
            "missing": install_res["missing"],
            "failed": install_res["failed"],
            "configsWritten": configs_written,
        }

    def _build_r2z_bytes(self, game_record: dict, profile_name: str) -> Tuple[bytes, int, int]:
        """Build an r2modman-compatible .r2z archive. Returns (zip_bytes, mod_count, config_count)."""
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

            # Include BepInEx/config under config/ (r2modman convention), skipping rule-excluded binary assets
            bep_cfg = os.path.join(profile_dir, "BepInEx", "config")
            excluded_exts = self.gb_rules.get_export_excluded_extensions()
            if os.path.isdir(bep_cfg):
                for root, _, files in os.walk(bep_cfg):
                    for fn in files:
                        if excluded_exts and fn.lower().endswith(excluded_exts):
                            continue
                        fpath = os.path.join(root, fn)
                        arcname = os.path.join("config", os.path.relpath(fpath, bep_cfg)).replace("\\", "/")
                        zf.write(fpath, arcname)
                        files_included += 1

            # Include other loader config dirs while strictly pruning mod/runtime asset directories
            for root, dirs, files in os.walk(profile_dir):
                rel_root = os.path.relpath(root, profile_dir).replace("\\", "/")
                pruned = []
                for d in dirs:
                    if d in ("dotnet", "_state", "MelonLoader", "UE4SS", "unhollowed"):
                        continue
                    if rel_root == "." and d in ("Mods", "Plugins", "UserLibs"):
                        continue
                    if rel_root == "BepInEx" and d in ("config", "core", "cache", "plugins", "patchers", "monomod"):
                        continue
                    if rel_root == "shimloader" and d in ("mod", "pak", "overlay"):
                        continue
                    if rel_root == "ReturnOfModding" and d in ("plugins", "ReturnOfModding", "plugins_data"):
                        continue
                    if rel_root == "mods" and d.lower() == "lovely":
                        continue
                    pruned.append(d)
                dirs[:] = pruned

                for fn in files:
                    low = fn.lower()
                    if low in ("mods.yml", "manifest.json", "readme.md", "changelog.md", "license.txt", ".lovelyignore"):
                        continue
                    if low.endswith(CONFIG_EXTENSIONS):
                        fpath = os.path.join(root, fn)
                        arcname = os.path.relpath(fpath, profile_dir).replace("\\", "/")
                        zf.write(fpath, arcname)
                        files_included += 1

        return buf.getvalue(), len(export_mods), files_included

    def import_profile_code(
        self,
        game_record: dict,
        code: str,
        target_profile_name: Optional[str] = None,
        progress_cb: Optional[ProgressCallback] = None,
    ) -> Dict[str, Any]:
        """Download an r2modman share code, create/update profile, install mods, and apply configs."""
        zip_bytes = self.ts_client.download_profile_code(code)
        return self._apply_r2z_bytes(
            game_record, zip_bytes, target_profile_name=target_profile_name, progress_cb=progress_cb
        )

    def import_profile_from_file(
        self,
        game_record: dict,
        file_path: str,
        target_profile_name: Optional[str] = None,
        progress_cb: Optional[ProgressCallback] = None,
    ) -> Dict[str, Any]:
        """Import a local .r2z profile archive from disk."""
        path = os.path.abspath(os.path.expanduser(file_path or ""))
        if not os.path.isfile(path):
            raise ValueError(f"Profile archive not found: {path}")
        with open(path, "rb") as f:
            zip_bytes = f.read()
        return self._apply_r2z_bytes(
            game_record, zip_bytes, target_profile_name=target_profile_name, progress_cb=progress_cb
        )

    def export_profile_code(self, game_record: dict, profile_name: str) -> Dict[str, Any]:
        """Build an r2modman-compatible .r2z payload and upload it to Thunderstore."""
        zip_bytes, mod_count, config_count = self._build_r2z_bytes(game_record, profile_name)
        skipped_gb = len(self.read_gb_mods(game_record["internalFolderName"], profile_name))
        key = self.ts_client.upload_profile_code(zip_bytes)
        return {
            "code": key,
            "modCount": mod_count,
            "configCount": config_count,
            "sizeBytes": len(zip_bytes),
            "skippedGameBanana": skipped_gb,
        }

    def export_profile_to_file(
        self, game_record: dict, profile_name: str, dest_dir: Optional[str] = None
    ) -> Dict[str, Any]:
        """Write an r2modman-compatible .r2z archive locally to disk."""
        zip_bytes, mod_count, config_count = self._build_r2z_bytes(game_record, profile_name)
        skipped_gb = len(self.read_gb_mods(game_record["internalFolderName"], profile_name))
        out_dir = os.path.abspath(os.path.expanduser(dest_dir)) if dest_dir else os.path.join(self.r2_store.data_dir, "exports")
        ensure_dir(out_dir)
        safe_game = sanitize_profile_name(game_record["internalFolderName"])
        safe_prof = sanitize_profile_name(profile_name)
        filename = f"{safe_game}-{safe_prof}.r2z"
        dest_path = safe_join(out_dir, filename)
        atomic_write_bytes(dest_path, zip_bytes)
        return {
            "filePath": dest_path,
            "modCount": mod_count,
            "configCount": config_count,
            "sizeBytes": len(zip_bytes),
            "skippedGameBanana": skipped_gb,
        }

    def _referenced_cache_keys(self, internal_name: str) -> set:
        """Return set of (full_name, version_str) referenced across all profiles for internal_name."""
        used = set()
        for prof in self.r2_store.list_profiles(internal_name):
            for m in self.r2_store.read_mods(internal_name, prof):
                name = m.get("name")
                ver = m.get("versionNumber") or {}
                if name:
                    ver_str = f"{ver.get('major', 0)}.{ver.get('minor', 0)}.{ver.get('patch', 0)}"
                    used.add((str(name), ver_str))
        return used

    def get_storage_stats(self, game_record: dict) -> Dict[str, Any]:
        """Compute disk usage across profiles and package cache, including unused cached versions."""
        internal_name = game_record["internalFolderName"]
        cache_root = self.r2_store.cache_dir(internal_name)
        used_keys = self._referenced_cache_keys(internal_name)

        profiles_info: List[Dict[str, Any]] = []
        total_profile_bytes = 0
        for prof in self.r2_store.list_profiles(internal_name):
            pdir = self.r2_store.profile_dir(internal_name, prof)
            sz = dir_size_bytes(pdir)
            total_profile_bytes += sz
            profiles_info.append({"name": prof, "sizeBytes": sz})

        total_cache_bytes = 0
        unused_bytes = 0
        unused_count = 0
        if os.path.isdir(cache_root):
            for pkg_name in os.listdir(cache_root):
                if pkg_name.startswith("."):
                    continue
                pkg_dir = os.path.join(cache_root, pkg_name)
                if not os.path.isdir(pkg_dir):
                    continue
                for ver_name in os.listdir(pkg_dir):
                    ver_dir = os.path.join(pkg_dir, ver_name)
                    if not os.path.isdir(ver_dir):
                        continue
                    sz = dir_size_bytes(ver_dir)
                    total_cache_bytes += sz
                    if (pkg_name, ver_name) not in used_keys:
                        unused_bytes += sz
                        unused_count += 1

        return {
            "internalFolderName": internal_name,
            "cacheDir": cache_root,
            "totalCacheBytes": total_cache_bytes,
            "unusedCacheBytes": unused_bytes,
            "unusedCacheCount": unused_count,
            "totalProfileBytes": total_profile_bytes,
            "profiles": profiles_info,
        }

    def clean_unused_cache(self, game_record: dict) -> Dict[str, Any]:
        """Delete cached package versions not referenced by any profile's mods.yml."""
        internal_name = game_record["internalFolderName"]
        cache_root = self.r2_store.cache_dir(internal_name)
        used_keys = self._referenced_cache_keys(internal_name)

        removed_count = 0
        reclaimed_bytes = 0
        if os.path.isdir(cache_root):
            for pkg_name in os.listdir(cache_root):
                if pkg_name.startswith("."):
                    continue
                pkg_dir = os.path.join(cache_root, pkg_name)
                if not os.path.isdir(pkg_dir):
                    continue
                for ver_name in os.listdir(pkg_dir):
                    ver_dir = os.path.join(pkg_dir, ver_name)
                    if not os.path.isdir(ver_dir):
                        continue
                    if (pkg_name, ver_name) not in used_keys:
                        reclaimed_bytes += dir_size_bytes(ver_dir)
                        shutil.rmtree(ver_dir, ignore_errors=True)
                        removed_count += 1
                try:
                    if not os.listdir(pkg_dir):
                        os.rmdir(pkg_dir)
                except OSError:
                    pass

        return {
            "ok": True,
            "removedCount": removed_count,
            "reclaimedBytes": reclaimed_bytes,
        }

    # ==================== GameBanana Mod Support (kept separate from mods.yml) ====================

    @staticmethod
    def _gb_state_file(profile_dir: str) -> str:
        return safe_join(profile_dir, "_state", "decky_thunder", "gamebanana.json")

    def read_gb_mods(self, internal_name: str, profile_name: str) -> List[Dict[str, Any]]:
        profile_dir = self.r2_store.profile_dir(internal_name, profile_name)
        sfile = self._gb_state_file(profile_dir)
        if not os.path.isfile(sfile):
            return []
        try:
            with open(sfile, "r", encoding="utf-8") as f:
                data = json.load(f)
            return [m for m in data if isinstance(m, dict)] if isinstance(data, list) else []
        except Exception:
            return []

    def write_gb_mods(self, internal_name: str, profile_name: str, mods: List[Dict[str, Any]]) -> None:
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        sfile = self._gb_state_file(profile_dir)
        atomic_write_text(sfile, json.dumps(mods, indent=2))

    def get_gb_installed_map(self, internal_name: str, profile_name: str) -> Dict[str, Dict[str, Any]]:
        return {str(m.get("modId")): m for m in self.read_gb_mods(internal_name, profile_name) if m.get("modId")}

    @staticmethod
    def _unwrap_single_top_dir(extract_dir: str, loader: str) -> str:
        """Unwrap a single non-loader top-level directory inside an extracted GameBanana archive."""
        known_roots = {
            "bepinex", "mods", "mod", "plugins", "patchers", "monomod", "config", "core",
            "userdata", "userlibs", "shimloader", "pak", "paks", "cfg", "overlay",
            "returnofmodding", "plugins_data", "lovely",
        }
        cur = extract_dir
        for _ in range(3):
            entries = [e for e in os.listdir(cur) if e.lower() not in ("__macosx", ".ds_store")]
            if len(entries) != 1:
                break
            only = entries[0]
            only_path = os.path.join(cur, only)
            if not os.path.isdir(only_path) or only.lower() in known_roots:
                break
            cur = only_path
        return cur

    def _deploy_by_gb_rule(self, src_root: str, profile_dir: str, rule: Dict[str, Any]) -> List[str]:
        """Deploy files selected by a GameBanana JSON routing rule into profile_dir/<targetDir>."""
        _, uid, gid, _ = get_target_user_info()
        dst_dir = safe_join(profile_dir, rule["targetDir"])
        ensure_dir(dst_dir, uid, gid)

        selected = self.gb_rules.select_rule_files(src_root, rule)
        recorded: List[str] = []
        for src_path in selected:
            dst = safe_join(dst_dir, os.path.basename(src_path))
            shutil.copy2(src_path, dst)
            chown_path(dst, uid, gid)
            recorded.append(os.path.relpath(dst, profile_dir))
        return recorded

    @staticmethod
    def _read_readme_in_dir(root_dir: str, max_chars: int = 4000) -> str:
        for dp, _, files in os.walk(root_dir):
            for fn in files:
                if fn.lower() in ("readme.md", "readme.txt"):
                    fpath = os.path.join(dp, fn)
                    try:
                        if os.path.getsize(fpath) <= 262144:
                            with open(fpath, "r", encoding="utf-8", errors="replace") as f:
                                return f.read(max_chars)
                    except OSError:
                        continue
        return ""

    def _build_manual_extract_presets(
        self, profile_dir: str, loader: str, game_dir: Optional[str], matched_rule: Optional[Dict[str, Any]]
    ) -> List[Dict[str, str]]:
        """Build smart destination presets inside the active profile (and optional game dir)."""
        presets: List[Dict[str, str]] = []
        seen = set()

        def _add(label: str, mode: str, rel: str) -> None:
            key = (mode, rel.replace("\\", "/").strip("/"))
            if key in seen:
                return
            seen.add(key)
            presets.append({"label": label, "targetMode": mode, "targetRelPath": key[1]})

        if matched_rule:
            _add(f"Rule: {matched_rule['label']} ({matched_rule['targetDir']})", "profile", matched_rule["targetDir"])

        ldr = (loader or "bepinex").lower()
        if ldr in ("bepinex", "bepinex-il2cpp"):
            _add("BepInEx/plugins (Standard Mods)", "profile", "BepInEx/plugins")
            _add("BepInEx/patchers", "profile", "BepInEx/patchers")
            _add("BepInEx/config", "profile", "BepInEx/config")
            cfg_root = os.path.join(profile_dir, "BepInEx", "config")
            if os.path.isdir(cfg_root):
                for entry in sorted(os.listdir(cfg_root)):
                    if os.path.isdir(os.path.join(cfg_root, entry)):
                        _add(f"BepInEx/config/{entry}", "profile", f"BepInEx/config/{entry}")
        elif ldr in ("melonloader", "recursive-melonloader"):
            _add("Mods (Standard Mods)", "profile", "Mods")
            _add("Plugins", "profile", "Plugins")
            _add("UserData", "profile", "UserData")
            _add("UserLibs", "profile", "UserLibs")
        elif ldr == "shimloader":
            _add("shimloader/mod", "profile", "shimloader/mod")
            _add("shimloader/pak", "profile", "shimloader/pak")
            _add("shimloader/cfg", "profile", "shimloader/cfg")
            _add("shimloader/overlay", "profile", "shimloader/overlay")
        elif ldr == "lovely":
            _add("mods", "profile", "mods")
        elif ldr == "return-of-modding":
            _add("ReturnOfModding/plugins", "profile", "ReturnOfModding/plugins")
            _add("ReturnOfModding/plugins_data", "profile", "ReturnOfModding/plugins_data")
            _add("ReturnOfModding/config", "profile", "ReturnOfModding/config")

        _add("Profile Root", "profile", "")
        if game_dir and os.path.isdir(game_dir):
            _add("Game Install Directory", "game", "")
        return presets

    def inspect_gamebanana_zip(
        self,
        game_record: dict,
        profile_name: str,
        zip_path: str,
        game_dir: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Inspect a staged GameBanana .zip without deploying it, returning preview, readme & presets."""
        internal_name = game_record["internalFolderName"]
        community = game_record["label"]
        loader = self._get_loader(game_record)
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)

        rel_files: List[str] = []
        total_bytes = 0
        readme = ""
        with zipfile.ZipFile(zip_path, "r") as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                rel = info.filename.replace("\\", "/").lstrip("/")
                if not rel or rel.lower().startswith("__macosx/"):
                    continue
                rel_files.append(rel)
                total_bytes += int(info.file_size or 0)
                if not readme and os.path.basename(rel).lower() in ("readme.md", "readme.txt"):
                    if int(info.file_size or 0) <= 262144:
                        try:
                            readme = zf.read(info).decode("utf-8", errors="replace")[:4000]
                        except Exception:
                            pass

        matched_rule = self.gb_rules.match_archive_files(rel_files, community, loader)
        presets = self._build_manual_extract_presets(profile_dir, loader, game_dir, matched_rule)
        return {
            "entries": rel_files[:80],
            "totalFiles": len(rel_files),
            "totalBytes": total_bytes,
            "readme": readme,
            "matchedRule": matched_rule,
            "presets": presets,
        }

    def install_gamebanana_manual(
        self,
        game_record: dict,
        profile_name: str,
        mod_detail: dict,
        file_entry: dict,
        zip_path: str,
        target_mode: str = "profile",
        target_rel_path: str = "",
        unwrap_top_dir: bool = True,
        game_dir: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Extract a staged GameBanana .zip into a user-chosen destination inside profile or game_dir."""
        import tempfile
        import time

        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        loader = self._get_loader(game_record)
        mod_id = int(mod_detail["modId"])
        folder_key = f"GB-{mod_id}"

        mode = "game" if target_mode == "game" else "profile"
        if mode == "game":
            if not game_dir or not os.path.isdir(game_dir):
                raise ValueError("Game install directory is not available")
            base_root = os.path.abspath(game_dir)
        else:
            base_root = profile_dir

        clean_rel = (target_rel_path or "").replace("\\", "/").strip("/")
        dest_dir = safe_join(base_root, clean_rel) if clean_rel else base_root

        # Clean previous install of this GameBanana mod first
        self.uninstall_gamebanana_mod(game_record, profile_name, mod_id, game_dir=game_dir)

        _, uid, gid, _ = get_target_user_info()
        cache_tmp = ensure_dir(os.path.join(self.r2_store.cache_dir(internal_name), ".gb_tmp"))
        recorded: List[str] = []
        with tempfile.TemporaryDirectory(prefix="exm_", dir=cache_tmp) as tmp_dir:
            with zipfile.ZipFile(zip_path, "r") as zf:
                safe_extract_zip(zf, tmp_dir)
            src_root = self._unwrap_single_top_dir(tmp_dir, loader) if unwrap_top_dir else tmp_dir
            ensure_dir(dest_dir, uid, gid)
            for root, _, files in os.walk(src_root):
                rel_sub = os.path.relpath(root, src_root)
                target_sub = dest_dir if rel_sub == "." else safe_join(dest_dir, rel_sub)
                ensure_dir(target_sub, uid, gid)
                for fn in files:
                    src_f = os.path.join(root, fn)
                    dst_f = safe_join(target_sub, fn)
                    shutil.copy2(src_f, dst_f)
                    chown_path(dst_f, uid, gid)
                    recorded.append(os.path.relpath(dst_f, base_root).replace("\\", "/"))

        sfile = self._state_file(profile_dir, folder_key)
        atomic_write_text(sfile, json.dumps({"files": sorted(set(recorded)), "targetMode": mode}, indent=2))

        entry = {
            "modId": mod_id,
            "folderKey": folder_key,
            "fileId": int(file_entry["fileId"]),
            "filename": str(file_entry.get("filename") or ""),
            "name": str(mod_detail.get("name") or f"Mod {mod_id}"),
            "authorName": str(mod_detail.get("owner") or "Unknown"),
            "version": str(file_entry.get("version") or mod_detail.get("version") or ""),
            "description": str(mod_detail.get("description") or ""),
            "icon": str(mod_detail.get("icon") or ""),
            "websiteUrl": str(mod_detail.get("profileUrl") or f"https://gamebanana.com/mods/{mod_id}"),
            "dateModified": int(mod_detail.get("dateModified") or 0),
            "installedAtTime": int(time.time() * 1000),
            "enabled": True,
            "fileCount": len(recorded),
            "targetMode": mode,
            "targetDir": clean_rel,
            "preserveConfig": False,
        }
        with self._gb_lock:
            gb_mods = [m for m in self.read_gb_mods(internal_name, profile_name) if int(m.get("modId") or 0) != mod_id]
            gb_mods.append(entry)
            self.write_gb_mods(internal_name, profile_name, gb_mods)
        return {"ok": True, "mod": entry, "filesInstalled": len(recorded)}

    def install_gamebanana_zip(
        self,
        game_record: dict,
        profile_name: str,
        mod_detail: dict,
        file_entry: dict,
        zip_bytes: Optional[bytes] = None,
        zip_path: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Extract a GameBanana .zip using JSON rules first, then standard loader layout heuristics."""
        import tempfile
        import time

        filename = str(file_entry.get("filename") or "")
        if not filename.lower().endswith(".zip"):
            raise ValueError(
                f"Unsupported archive format '{filename}'. GameBanana MVP currently supports .zip files only."
            )
        if zip_path is None and zip_bytes is None:
            raise ValueError("No zip_path or zip_bytes provided")

        internal_name = game_record["internalFolderName"]
        community = game_record["label"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        loader = self._get_loader(game_record)
        mod_id = int(mod_detail["modId"])
        folder_key = f"GB-{mod_id}"

        # Clean previous install of this GameBanana mod first
        self.uninstall_gamebanana_mod(game_record, profile_name, mod_id)

        matched_rule: Optional[Dict[str, Any]] = None
        cache_tmp = ensure_dir(os.path.join(self.r2_store.cache_dir(internal_name), ".gb_tmp"))
        with tempfile.TemporaryDirectory(prefix="ex_", dir=cache_tmp) as tmp_dir:
            if zip_path is not None:
                with zipfile.ZipFile(zip_path, "r") as zf:
                    safe_extract_zip(zf, tmp_dir)
            else:
                with zipfile.ZipFile(io.BytesIO(zip_bytes or b"")) as zf:
                    safe_extract_zip(zf, tmp_dir)

            src_root = self._unwrap_single_top_dir(tmp_dir, loader)
            rel_files = [
                os.path.relpath(os.path.join(dp, fn), src_root).replace("\\", "/")
                for dp, _, fns in os.walk(src_root)
                for fn in fns
            ]
            matched_rule = self.gb_rules.match_archive_files(rel_files, community, loader)
            if matched_rule:
                recorded = self._deploy_by_gb_rule(src_root, profile_dir, matched_rule)
                self._record_installed_files(profile_dir, folder_key, recorded)
            else:
                recorded = self._deploy_from_cache(src_root, profile_dir, folder_key, game_record, enabled=True)

        entry = {
            "modId": mod_id,
            "folderKey": folder_key,
            "fileId": int(file_entry["fileId"]),
            "filename": filename,
            "name": str(mod_detail.get("name") or f"Mod {mod_id}"),
            "authorName": str(mod_detail.get("owner") or "Unknown"),
            "version": str(file_entry.get("version") or mod_detail.get("version") or ""),
            "description": str(mod_detail.get("description") or ""),
            "icon": str(mod_detail.get("icon") or ""),
            "websiteUrl": str(mod_detail.get("profileUrl") or f"https://gamebanana.com/mods/{mod_id}"),
            "dateModified": int(mod_detail.get("dateModified") or 0),
            "installedAtTime": int(time.time() * 1000),
            "enabled": True,
            "fileCount": len(recorded),
            "targetMode": "profile",
            "targetDir": matched_rule["targetDir"] if matched_rule else "",
            "matchedRuleId": matched_rule["id"] if matched_rule else "",
            "toggleExtensions": list(matched_rule.get("matchExtensions") or []) if matched_rule else [],
            "preserveConfig": bool(matched_rule.get("preserveConfig", True)) if matched_rule else True,
        }

        with self._gb_lock:
            gb_mods = [m for m in self.read_gb_mods(internal_name, profile_name) if int(m.get("modId") or 0) != mod_id]
            gb_mods.append(entry)
            self.write_gb_mods(internal_name, profile_name, gb_mods)
        return {"ok": True, "mod": entry, "filesInstalled": len(recorded), "matchedRule": matched_rule}

    def toggle_gamebanana_mod(
        self,
        game_record: dict,
        profile_name: str,
        mod_id: int,
        enabled: bool,
        game_dir: Optional[str] = None,
    ) -> Dict[str, Any]:
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        loader = self._get_loader(game_record)
        mid = int(mod_id)
        with self._gb_lock:
            gb_mods = self.read_gb_mods(internal_name, profile_name)
            target = None
            for m in gb_mods:
                if int(m.get("modId") or 0) == mid:
                    m["enabled"] = bool(enabled)
                    target = m
                    break
            if not target:
                raise ValueError(f"GameBanana mod {mid} not installed in profile {profile_name}")
            folder_key = target.get("folderKey") or f"GB-{mid}"
            base_root = game_dir if (target.get("targetMode") == "game" and game_dir and os.path.isdir(game_dir)) else profile_dir
            recorded = self._read_recorded_files(profile_dir, folder_key)
            extra_exts = tuple(str(e).lower() for e in (target.get("toggleExtensions") or []))

            if target.get("targetMode") == "game":
                updated = list(recorded)
                all_exts = extra_exts or TOGGLE_EXTS_BY_LOADER.get(loader, (".dll", ".mm.dll"))
            else:
                updated = self._apply_toggle_state(profile_dir, folder_key, recorded, enabled=bool(enabled), loader=loader)
                all_exts = extra_exts

            if all_exts:
                for idx, rel in enumerate(list(updated)):
                    fpath = safe_join(base_root, rel)
                    low = fpath.lower()
                    if not enabled and any(low.endswith(ext) for ext in all_exts) and os.path.isfile(fpath):
                        new_path = fpath + ".old"
                        os.replace(fpath, new_path)
                        updated[idx] = os.path.relpath(new_path, base_root).replace("\\", "/")
                    elif enabled and any(low.endswith(ext + ".old") for ext in all_exts) and os.path.isfile(fpath):
                        new_path = fpath[:-4]
                        os.replace(fpath, new_path)
                        updated[idx] = os.path.relpath(new_path, base_root).replace("\\", "/")

            if recorded:
                sfile = self._state_file(profile_dir, folder_key)
                atomic_write_text(
                    sfile,
                    json.dumps({"files": sorted(set(updated)), "targetMode": target.get("targetMode") or "profile"}, indent=2),
                )
            self.write_gb_mods(internal_name, profile_name, gb_mods)
        return {"ok": True, "modId": mid, "enabled": bool(enabled)}

    def uninstall_gamebanana_mod(
        self,
        game_record: dict,
        profile_name: str,
        mod_id: int,
        game_dir: Optional[str] = None,
    ) -> Dict[str, Any]:
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        mid = int(mod_id)
        folder_key = f"GB-{mid}"
        with self._gb_lock:
            gb_mods = self.read_gb_mods(internal_name, profile_name)
            existing = next((m for m in gb_mods if int(m.get("modId") or 0) == mid), None)
            preserve_cfg = bool(existing.get("preserveConfig", True)) if existing else True
            target_mode = (existing.get("targetMode") or "profile") if existing else "profile"

            recorded = self._read_recorded_files(profile_dir, folder_key)
            if not preserve_cfg or target_mode == "game":
                base_root = game_dir if (target_mode == "game" and game_dir and os.path.isdir(game_dir)) else profile_dir
                if base_root and os.path.isdir(base_root):
                    for rel in recorded:
                        fpath = safe_join(base_root, rel)
                        for cand in (fpath, fpath + ".old"):
                            if os.path.isfile(cand):
                                try:
                                    os.unlink(cand)
                                except OSError:
                                    pass
            self._remove_mod_files(profile_dir, folder_key, game_record=game_record)
            new_mods = [m for m in gb_mods if int(m.get("modId") or 0) != mid]
            self.write_gb_mods(internal_name, profile_name, new_mods)
        return {"ok": True, "removed": mid, "totalGbMods": len(new_mods)}
