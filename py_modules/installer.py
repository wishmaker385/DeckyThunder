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
CONFIG_EXTENSIONS = (".cfg", ".txt", ".json", ".yml", ".yaml", ".ini")
TOGGLE_BINARY_EXTS = (".dll", ".mm.dll")


class ModInstaller:
    """Installs, toggles, removes, imports, and exports mods inside r2modman profiles."""

    def __init__(self, r2_store: R2Store, ts_client: ThunderstoreClient) -> None:
        self.r2_store = r2_store
        self.ts_client = ts_client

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

    def _deploy_from_cache(
        self,
        cache_dir: str,
        profile_dir: str,
        full_name: str,
        game_record: dict,
        enabled: bool = True,
    ) -> List[str]:
        """Deploy an extracted cache directory into profile_dir using r2modman-compatible rules."""
        _, uid, gid, _ = get_target_user_info()
        recorded: List[str] = []
        ensure_dir(profile_dir, uid, gid)

        # Case 1: BepInExPack (has nested BepInExPack/ or BepInEx/ directory)
        bep_pack_root = os.path.join(cache_dir, "BepInExPack")
        if os.path.isdir(os.path.join(bep_pack_root, "BepInEx")):
            src_bep = os.path.join(bep_pack_root, "BepInEx")
            dst_bep = safe_join(profile_dir, "BepInEx")
            recorded.extend(self._copy_tree_collect(src_bep, dst_bep, profile_dir, skip_if_exists=False))
            self._record_installed_files(profile_dir, full_name, recorded)
            return recorded

        # Build set of known relative routes from ecosystem installRules (default BepInEx/plugins)
        rules = game_record.get("installRules") or []
        known_routes = [r.get("route", "").replace("\\", "/").strip("/") for r in rules if r.get("route")]
        if not known_routes:
            known_routes = ["BepInEx/plugins", "BepInEx/core", "BepInEx/patchers", "BepInEx/monomod", "BepInEx/config"]

        # Map top-level shorthand folder names (e.g., "plugins" -> "BepInEx/plugins")
        shorthand_map: Dict[str, str] = {}
        for route in known_routes:
            parts = route.split("/")
            shorthand_map[parts[-1].lower()] = route
            shorthand_map[parts[0].lower()] = parts[0]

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
                        self._copy_tree_collect(sub_src, safe_join(profile_dir, "BepInEx", "config"), profile_dir, skip_if_exists=True)
                    )
                elif low in ("plugins", "patchers", "core", "monomod"):
                    # Keep tracked files isolated inside <route>/<full_name>/ when sub contains loose files,
                    # mirroring r2modman's subdir tracking.
                    dst_sub = safe_join(profile_dir, "BepInEx", sub, full_name)
                    recorded.extend(self._copy_tree_collect(sub_src, dst_sub, profile_dir))
                else:
                    dst_sub = safe_join(profile_dir, "BepInEx", sub)
                    recorded.extend(self._copy_tree_collect(sub_src, dst_sub, profile_dir))

        # Inspect remaining root entries in cache_dir
        for entry in os.listdir(cache_dir):
            src = os.path.join(cache_dir, entry)
            low = entry.lower()
            if entry == "BepInEx" or low in META_IGNORE_FILES:
                continue
            if os.path.isdir(src):
                if low == "config":
                    recorded.extend(
                        self._copy_tree_collect(src, safe_join(profile_dir, "BepInEx", "config"), profile_dir, skip_if_exists=True)
                    )
                elif low in ("plugins", "patchers", "core", "monomod"):
                    dst_sub = safe_join(profile_dir, "BepInEx", low, full_name)
                    recorded.extend(self._copy_tree_collect(src, dst_sub, profile_dir))
                else:
                    dst_sub = safe_join(plugin_subdir, entry)
                    recorded.extend(self._copy_tree_collect(src, dst_sub, profile_dir))
            else:
                # Root file (e.g. SomeMod.dll, readme, assetbundle) goes under BepInEx/plugins/<full_name>/
                ensure_dir(plugin_subdir, uid, gid)
                dst_f = safe_join(plugin_subdir, entry)
                shutil.copy2(src, dst_f)
                chown_path(dst_f, uid, gid)
                recorded.append(os.path.relpath(dst_f, profile_dir))

        if not enabled:
            self._apply_dll_toggle_state(profile_dir, full_name, recorded, enabled=False)

        self._record_installed_files(profile_dir, full_name, recorded)
        return recorded

    def _apply_dll_toggle_state(
        self, profile_dir: str, full_name: str, recorded_files: List[str], enabled: bool
    ) -> List[str]:
        """Rename plugin DLLs with/without .old just like r2modman."""
        candidates = set()
        for rel in recorded_files:
            candidates.add(safe_join(profile_dir, rel))

        # Also check r2modman's canonical plugin/patcher subdirectories for bidirectional toggle support.
        for base_sub in ("BepInEx/plugins", "BepInEx/patchers", "BepInEx/monomod"):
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
            if enabled and low.endswith(".dll.old"):
                new_path = fpath[:-4]
                os.replace(fpath, new_path)
            elif not enabled and any(low.endswith(ext) for ext in TOGGLE_BINARY_EXTS):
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
                self._remove_mod_files(profile_dir, full_name)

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

    def _remove_mod_files(self, profile_dir: str, full_name: str) -> None:
        recorded = self._read_recorded_files(profile_dir, full_name)
        for rel in recorded:
            if "BepInEx/config/" in rel.replace("\\", "/") or rel.replace("\\", "/").startswith("BepInEx/config/"):
                continue  # Preserve user configs on uninstall/upgrade just like r2modman
            fpath = safe_join(profile_dir, rel)
            for candidate in (fpath, fpath + ".old"):
                if os.path.isfile(candidate):
                    try:
                        os.unlink(candidate)
                    except OSError:
                        pass

        # Remove r2modman plugin/patcher/monomod/core subdirs named after the package
        for sub in ("BepInEx/plugins", "BepInEx/patchers", "BepInEx/monomod"):
            mod_dir = safe_join(profile_dir, sub, full_name)
            if os.path.isdir(mod_dir):
                shutil.rmtree(mod_dir, ignore_errors=True)

        # If uninstalling BepInExPack itself, remove BepInEx/core
        if "bepinexpack" in full_name.lower():
            core_dir = safe_join(profile_dir, "BepInEx", "core")
            if os.path.isdir(core_dir):
                shutil.rmtree(core_dir, ignore_errors=True)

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

        recorded = self._read_recorded_files(profile_dir, full_name)
        updated = self._apply_dll_toggle_state(profile_dir, full_name, recorded, enabled=bool(enabled))
        if recorded:
            self._record_installed_files(profile_dir, full_name, updated)
        self.r2_store.write_mods(internal_name, profile_name, mods)
        return {"ok": True, "name": full_name, "enabled": bool(enabled)}

    def uninstall_mod(self, game_record: dict, profile_name: str, full_name: str) -> Dict[str, Any]:
        internal_name = game_record["internalFolderName"]
        profile_dir = self.r2_store.ensure_profile(internal_name, profile_name)
        mods = self.r2_store.read_mods(internal_name, profile_name)
        new_mods = [m for m in mods if m.get("name") != full_name]
        self._remove_mod_files(profile_dir, full_name)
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

            # Include other top-level/profile config files outside excluded dirs
            for root, dirs, files in os.walk(profile_dir):
                rel_root = os.path.relpath(root, profile_dir).replace("\\", "/")
                # Prune excluded folders matching r2modman ProfileModList.ts
                dirs[:] = [
                    d for d in dirs
                    if d not in ("dotnet", "_state", "MelonLoader")
                    and not (rel_root == "BepInEx" and d == "config")
                ]
                for fn in files:
                    low = fn.lower()
                    if low == "mods.yml" or (rel_root.startswith("BepInEx/plugins/") and low == "manifest.json"):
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
