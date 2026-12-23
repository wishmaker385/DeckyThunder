"""DeckyThunder Decky Loader plugin entrypoint."""

import asyncio
import base64
import json
import os
import shutil
import sys
from typing import Any, Dict, List, Optional

import decky

_PLUGIN_DIR = os.path.dirname(os.path.abspath(__file__))
if _PLUGIN_DIR not in sys.path:
    sys.path.insert(0, _PLUGIN_DIR)

# Clean up PyInstaller's LD_LIBRARY_PATH so system libraries/TLS work reliably.
_orig_ld = os.environ.pop("LD_LIBRARY_PATH_ORIG", None)
if _orig_ld:
    os.environ["LD_LIBRARY_PATH"] = _orig_ld
else:
    os.environ.pop("LD_LIBRARY_PATH", None)

from py_modules.config_editor import list_config_files, read_config_file, save_config_file
from py_modules.download_queue import DownloadJob, DownloadQueueManager
from py_modules.ecosystem import EcosystemRegistry
from py_modules.gamebanana import GameBananaClient
from py_modules.gb_rules import GameBananaRuleRegistry
from py_modules.installer import ModInstaller
from py_modules.launcher import (
    build_launch_info,
    get_loader_proxy_stems,
    merge_launch_options,
    profile_referenced_in_launch_options,
    resolve_game_install_dir,
    strip_mod_launch_options,
)
from py_modules.logs import list_loader_logs, read_loader_log
from py_modules.r2_store import R2Store, detect_r2modman_candidates, resolve_default_data_dir
from py_modules.steam_library import (
    read_steam_compat_tool,
    read_steam_launch_options,
    scan_installed_steam_games,
    write_steam_launch_options,
)
from py_modules.thunderstore import ThunderstoreClient
from py_modules.utils import (
    atomic_write_text,
    ensure_dir,
    get_plugin_version,
    parse_package_string,
    parse_semver,
    sanitize_profile_name,
)


class Plugin:
    """Async Decky backend for DeckyThunder."""

    ecosystem: EcosystemRegistry
    ts_client: ThunderstoreClient
    gb_client: GameBananaClient
    gb_rules: GameBananaRuleRegistry
    download_queue: DownloadQueueManager
    _staged_gb: Dict[str, Dict[str, Any]]
    r2_store: R2Store
    installer: ModInstaller
    settings: Dict[str, Any]
    settings_path: str
    _progress: Dict[str, Any]

    def _set_progress(self, active: bool, phase: str = "", current: int = 0, total: int = 0, item: str = "", message: str = "") -> None:
        self._progress = {
            "active": active,
            "phase": phase,
            "current": current,
            "total": total,
            "item": item,
            "message": message,
        }

    def _progress_cb(self, phase: str, current: int, total: int, item: str, message: str) -> None:
        self._set_progress(active=(phase != "done"), phase=phase, current=current, total=total, item=item, message=message)

    async def get_operation_progress(self) -> Dict[str, Any]:
        return {"ok": True, **getattr(self, "_progress", {"active": False, "phase": "", "current": 0, "total": 0, "item": "", "message": ""})}

    def _load_ui_prefs(self) -> Dict[str, Any]:
        prefs = self.settings.get("ui_prefs") or {}
        view_mode = prefs.get("viewMode") if prefs.get("viewMode") in ("list", "grid") else "list"
        return {
            "showThumbnails": bool(prefs.get("showThumbnails", True)),
            "viewMode": view_mode,
            "autoSyncOnProfileSwitch": bool(prefs.get("autoSyncOnProfileSwitch", False)),
            "includeDeprecated": bool(prefs.get("includeDeprecated", False)),
            "showConfigEditor": bool(prefs.get("showConfigEditor", False)),
            "gbMaxConcurrentDownloads": max(1, min(int(prefs.get("gbMaxConcurrentDownloads", 2) or 2), 3)),
        }

    def _resolve_mod_icon(
        self, internal_name: str, profile_name: str, full_name: str, version: str, loader: str = "bepinex"
    ) -> str:
        """Resolve local cached icon.png across all loaders as a data URI or fall back to Thunderstore CDN URL."""
        path = self.installer.resolve_mod_icon_path(internal_name, profile_name, full_name, version, loader=loader)
        if path and os.path.getsize(path) <= 262144:
            try:
                with open(path, "rb") as f:
                    b64 = base64.b64encode(f.read()).decode("ascii")
                return f"data:image/png;base64,{b64}"
            except OSError:
                pass
        return f"https://ccdn.thunderstore.io/live/repository/icons/{full_name}-{version}.png"

    async def set_ui_prefs(
        self,
        show_thumbnails: Optional[bool] = None,
        view_mode: Optional[str] = None,
        auto_sync_on_profile_switch: Optional[bool] = None,
        include_deprecated: Optional[bool] = None,
        show_config_editor: Optional[bool] = None,
        gb_max_concurrent_downloads: Optional[int] = None,
    ) -> Dict[str, Any]:
        prefs = self._load_ui_prefs()
        if show_thumbnails is not None:
            prefs["showThumbnails"] = bool(show_thumbnails)
        if view_mode in ("list", "grid"):
            prefs["viewMode"] = view_mode
        if auto_sync_on_profile_switch is not None:
            prefs["autoSyncOnProfileSwitch"] = bool(auto_sync_on_profile_switch)
        if include_deprecated is not None:
            prefs["includeDeprecated"] = bool(include_deprecated)
        if show_config_editor is not None:
            prefs["showConfigEditor"] = bool(show_config_editor)
        if gb_max_concurrent_downloads is not None:
            clamped = max(1, min(int(gb_max_concurrent_downloads), 3))
            prefs["gbMaxConcurrentDownloads"] = clamped
            if hasattr(self, "download_queue") and self.download_queue is not None:
                self.download_queue.set_max_workers(clamped)
        self.settings["ui_prefs"] = prefs
        self._save_settings()
        return {"ok": True, "uiPrefs": prefs}
    def _load_settings(self) -> Dict[str, Any]:
        if os.path.isfile(self.settings_path):
            try:
                with open(self.settings_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    return data
            except Exception:
                pass
        return {}

    def _save_settings(self) -> None:
        atomic_write_text(self.settings_path, json.dumps(self.settings, indent=2))

    def _get_selected_profile(self, community: str, internal_name: str) -> str:
        profiles = self.r2_store.list_profiles(internal_name)
        saved = (self.settings.get("selected_profiles") or {}).get(community)
        if saved and saved in profiles:
            return saved
        return profiles[0]

    def _set_selected_profile(self, community: str, profile_name: str) -> None:
        sp = self.settings.setdefault("selected_profiles", {})
        sp[community] = profile_name
        self._save_settings()

    def _resolve_game_and_steam(self, community: str) -> tuple[dict, Optional[dict]]:
        game_rec = self.ecosystem.get_by_label(community)
        if not game_rec:
            raise ValueError(f"Unknown Thunderstore community: {community}")
        steam_games = scan_installed_steam_games()
        matched_steam = None
        for sid in game_rec.get("steamAppIds") or []:
            if sid in steam_games:
                matched_steam = steam_games[sid]
                break
        return game_rec, matched_steam

    async def _main(self) -> None:
        settings_dir = ensure_dir(decky.DECKY_PLUGIN_SETTINGS_DIR)
        runtime_dir = ensure_dir(decky.DECKY_PLUGIN_RUNTIME_DIR)
        self.settings_path = os.path.join(settings_dir, "settings.json")
        self.settings = self._load_settings()

        data_dir = resolve_default_data_dir(self.settings.get("r2_data_dir"))
        self._progress = {"active": False, "phase": "", "current": 0, "total": 0, "item": "", "message": ""}
        self.ecosystem = EcosystemRegistry(runtime_dir)
        self.ts_client = ThunderstoreClient(runtime_dir)
        self.gb_client = GameBananaClient()
        self.gb_rules = GameBananaRuleRegistry(
            local_override_path=os.path.join(settings_dir, "gamebanana_rules.local.json")
        )
        self._staged_gb = {}
        self.download_queue = DownloadQueueManager(
            max_workers=self._load_ui_prefs().get("gbMaxConcurrentDownloads", 2)
        )
        self.r2_store = R2Store(data_dir)
        self.installer = ModInstaller(self.r2_store, self.ts_client, self.ecosystem, gb_rules=self.gb_rules)
        decky.logger.info(f"DeckyThunder initialized (r2_data_dir={data_dir})")

    async def _unload(self) -> None:
        if hasattr(self, "download_queue") and self.download_queue is not None:
            self.download_queue.shutdown()
        decky.logger.info("DeckyThunder unloaded")

    async def get_bootstrap(self) -> Dict[str, Any]:
        """Return settings, r2modman path candidates, and installed Thunderstore-supported Steam games."""
        def _work() -> Dict[str, Any]:
            self.ecosystem.load()
            steam_games = scan_installed_steam_games()
            matched: List[Dict[str, Any]] = []
            seen_labels = set()

            for appid, sgame in steam_games.items():
                eco = self.ecosystem.get_by_appid(appid)
                if not eco or eco["label"] in seen_labels:
                    continue
                seen_labels.add(eco["label"])
                internal = eco["internalFolderName"]
                profiles = self.r2_store.list_profiles(internal)
                active_profile = self._get_selected_profile(eco["label"], internal)
                mods = self.r2_store.read_mods(internal, active_profile)
                matched.append({
                    "community": eco["label"],
                    "displayName": eco["displayName"],
                    "appid": appid,
                    "steamName": sgame["name"],
                    "installPath": sgame["install_path"],
                    "internalFolderName": internal,
                    "packageLoader": eco["packageLoader"],
                    "iconUrl": eco["iconUrl"],
                    "profiles": profiles,
                    "activeProfile": active_profile,
                    "modCount": len(mods),
                    "enabledModCount": sum(1 for m in mods if m.get("enabled", True)),
                })

            matched.sort(key=lambda x: x["displayName"].lower())
            last_game = self.settings.get("last_community")
            if last_game not in seen_labels and matched:
                last_game = matched[0]["community"]

            return {
                "ok": True,
                "pluginVersion": get_plugin_version(),
                "dataDir": self.r2_store.data_dir,
                "dataDirCandidates": detect_r2modman_candidates(),
                "games": matched,
                "activeCommunity": last_game,
                "vanillaLaunchBackups": self.settings.get("vanilla_launch_backups") or {},
                "uiPrefs": self._load_ui_prefs(),
            }

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("get_bootstrap failed")
            return {"ok": False, "error": str(e)}

    async def set_last_community(self, community: str) -> Dict[str, Any]:
        self.settings["last_community"] = community
        self._save_settings()
        return {"ok": True}

    def _compute_updates_lookup(self, community: str, cached_only: bool = True, force_refresh: bool = False) -> tuple[Dict[str, str], Optional[Dict[str, dict]], bool]:
        """Return (latest_version_by_name, pkg_lookup, from_cache)."""
        try:
            if cached_only and not force_refresh:
                pkgs = self.ts_client.get_packages_cached_only(community)
                if pkgs is None:
                    return {}, None, False
                lookup = self.ts_client.build_lookup(pkgs)
            else:
                pkgs = self.ts_client.get_packages(community, force_refresh=force_refresh)
                lookup = self.ts_client.build_lookup(pkgs)
            latest_lookup: Dict[str, str] = {}
            for pkg_name, pkg in lookup.items():
                lv = self.ts_client.pick_version(pkg, None)
                if lv:
                    latest_lookup[pkg_name] = lv.get("version_number") or "0.0.0"
            return latest_lookup, lookup, True
        except Exception:
            return {}, None, False

    async def get_game_state(self, community: str, check_updates: bool = False) -> Dict[str, Any]:
        """Return profiles, installed mods, and launch diagnostics for a Thunderstore community.

        Uses cached Thunderstore index by default so QAM opens stay instant without network blocking.
        """
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            internal = game_rec["internalFolderName"]
            loader = game_rec.get("packageLoader") or "bepinex"
            profiles = self.r2_store.list_profiles(internal)
            active_profile = self._get_selected_profile(community, internal)
            mods_raw = self.r2_store.read_mods(internal, active_profile)
            latest_lookup, pkg_lookup, checked = self._compute_updates_lookup(
                community, cached_only=not check_updates, force_refresh=False
            )

            mods = []
            updates_count = 0
            for m in mods_raw:
                ver = m.get("versionNumber") or {}
                name = m.get("name") or ""
                ver_str = f"{ver.get('major', 0)}.{ver.get('minor', 0)}.{ver.get('patch', 0)}"
                latest_ver = latest_lookup.get(name)
                has_update = bool(latest_ver and parse_semver(latest_ver) > parse_semver(ver_str))
                if has_update:
                    updates_count += 1
                mods.append({
                    "name": name,
                    "displayName": m.get("displayName") or name,
                    "authorName": m.get("authorName") or "",
                    "description": m.get("description") or "",
                    "version": ver_str,
                    "latestVersion": latest_ver or ver_str,
                    "hasUpdate": has_update,
                    "enabled": bool(m.get("enabled", True)),
                    "dependencies": m.get("dependencies") or [],
                    "icon": self._resolve_mod_icon(internal, active_profile, name, ver_str, loader=loader) if name else "",
                })
            appid = steam_game["appid"] if steam_game else (game_rec["steamAppIds"][0] if game_rec.get("steamAppIds") else "")
            compat_tool = read_steam_compat_tool(appid) if appid else ""
            launch_info = build_launch_info(
                game_rec,
                steam_game,
                self.r2_store,
                active_profile,
                sync_shims=False,
                ecosystem=self.ecosystem,
                compat_tool=compat_tool,
            )
            rec_pack = self.ecosystem.find_recommended_loader_pack(game_rec, packages_lookup=pkg_lookup)
            gb_game = (self.settings.get("gamebanana_mappings") or {}).get(community)
            gb_mods = self.installer.read_gb_mods(internal, active_profile)
            return {
                "ok": True,
                "community": community,
                "displayName": game_rec["displayName"],
                "appid": appid,
                "internalFolderName": internal,
                "packageLoader": loader,
                "profiles": profiles,
                "activeProfile": active_profile,
                "mods": mods,
                "gbGame": gb_game,
                "gbMods": gb_mods,
                "updatesCount": updates_count,
                "updatesChecked": checked,
                "recommendedLoaderPack": rec_pack,
                "launch": launch_info,
                "protonStatus": launch_info.get("protonStatus"),
                "currentLaunchOptions": read_steam_launch_options(appid) if appid else "",
                "vanillaBackup": (self.settings.get("vanilla_launch_backups") or {}).get(str(appid)),
            }

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def check_game_updates(self, community: str, force_refresh: bool = False) -> Dict[str, Any]:
        """Refresh package index and return latest version map & update counts for active profile."""
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            internal = game_rec["internalFolderName"]
            active_profile = self._get_selected_profile(community, internal)
            mods_raw = self.r2_store.read_mods(internal, active_profile)
            latest_lookup, pkg_lookup, checked = self._compute_updates_lookup(
                community, cached_only=False, force_refresh=force_refresh
            )
            updates: Dict[str, str] = {}
            for m in mods_raw:
                name = m.get("name") or ""
                ver = m.get("versionNumber") or {}
                ver_str = f"{ver.get('major', 0)}.{ver.get('minor', 0)}.{ver.get('patch', 0)}"
                lv = latest_lookup.get(name)
                if lv and parse_semver(lv) > parse_semver(ver_str):
                    updates[name] = lv
            rec_pack = self.ecosystem.find_recommended_loader_pack(game_rec, packages_lookup=pkg_lookup)
            return {
                "ok": True,
                "checked": checked,
                "updates": updates,
                "updatesCount": len(updates),
                "recommendedLoaderPack": rec_pack,
            }

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def _sync_steam_args_sync(self, game_rec: dict, steam_game: Optional[dict], profile_name: str) -> Optional[Dict[str, Any]]:
        """Sync shims & merge Steam LaunchOptions for profile_name into localconfig.vdf."""
        appid = steam_game["appid"] if steam_game else (game_rec["steamAppIds"][0] if game_rec.get("steamAppIds") else "")
        if not appid:
            return None
        compat_tool = read_steam_compat_tool(appid)
        info = build_launch_info(
            game_rec,
            steam_game,
            self.r2_store,
            profile_name,
            sync_shims=True,
            ecosystem=self.ecosystem,
            compat_tool=compat_tool,
        )
        stems = list(get_loader_proxy_stems(info["packageLoader"]))
        if info.get("proxyStem") and info["proxyStem"] not in stems:
            stems.append(info["proxyStem"])
        current_existing = read_steam_launch_options(appid)
        merged = merge_launch_options(current_existing, info["launchOptions"], proxy_stems=stems)
        managed = self.settings.setdefault("managed_proxy_stems", {})
        managed[str(appid)] = info.get("proxyStem") or (stems[0] if stems else "")
        self._save_settings()
        write_steam_launch_options(appid, merged)
        info["launchOptions"] = merged
        info["appid"] = appid
        return info

    async def select_profile(self, community: str, profile_name: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            clean = sanitize_profile_name(profile_name)
            self.r2_store.ensure_profile(game_rec["internalFolderName"], clean)
            self._set_selected_profile(community, clean)
            synced_launch = None
            if self._load_ui_prefs().get("autoSyncOnProfileSwitch"):
                synced_launch = self._sync_steam_args_sync(game_rec, steam_game, clean)
            return {
                "ok": True,
                "activeProfile": clean,
                "syncedLaunchOptions": synced_launch["launchOptions"] if synced_launch else None,
                "appid": synced_launch["appid"] if synced_launch else None,
            }

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def create_profile(self, community: str, profile_name: str) -> Dict[str, Any]:
        return await self.select_profile(community, profile_name)

    async def clone_profile(self, community: str, source_profile: str, new_profile: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            res = self.installer.clone_profile(game_rec, source_profile, new_profile)
            self._set_selected_profile(community, res["profileName"])
            return res

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def rename_profile(self, community: str, old_profile: str, new_profile: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            internal = game_rec["internalFolderName"]
            old_pdir = self.r2_store.profile_dir(internal, old_profile)
            res = self.installer.rename_profile(game_rec, old_profile, new_profile)
            new_name = res["profileName"]
            if self._get_selected_profile(community, internal) == old_profile:
                self._set_selected_profile(community, new_name)
            appid = steam_game["appid"] if steam_game else (game_rec["steamAppIds"][0] if game_rec.get("steamAppIds") else "")
            updated_launch = None
            if appid:
                current_opts = read_steam_launch_options(appid)
                if profile_referenced_in_launch_options(current_opts, old_profile, old_pdir):
                    synced = self._sync_steam_args_sync(game_rec, steam_game, new_name)
                    if synced:
                        updated_launch = synced["launchOptions"]
            return {**res, "appid": appid, "updatedLaunchOptions": updated_launch}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def delete_profile(self, community: str, profile_name: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            clean = sanitize_profile_name(profile_name)
            if clean == "Default":
                raise ValueError("Cannot delete Default profile")
            game_rec, steam_game = self._resolve_game_and_steam(community)
            internal = game_rec["internalFolderName"]
            pdir = self.r2_store.profile_dir(internal, clean)
            if os.path.isdir(pdir):
                shutil.rmtree(pdir)
            if self._get_selected_profile(community, internal) == clean:
                self._set_selected_profile(community, "Default")

            # Clean stale Steam launch options if they still reference the deleted profile
            cleaned_steam = False
            restored_opts = None
            appid = steam_game["appid"] if steam_game else (game_rec["steamAppIds"][0] if game_rec.get("steamAppIds") else "")
            if appid:
                current_opts = read_steam_launch_options(appid)
                if profile_referenced_in_launch_options(current_opts, clean, pdir):
                    stems = list(get_loader_proxy_stems(game_rec.get("packageLoader") or "bepinex"))
                    restored_opts = strip_mod_launch_options(current_opts, proxy_stems=stems)
                    write_steam_launch_options(appid, restored_opts)
                    (self.settings.get("vanilla_launch_backups") or {}).pop(str(appid), None)
                    (self.settings.get("managed_proxy_stems") or {}).pop(str(appid), None)
                    self._save_settings()
                    cleaned_steam = True
            return {
                "ok": True,
                "cleanedSteamArgs": cleaned_steam,
                "appid": appid,
                "restoredLaunchOptions": restored_opts,
            }

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def browse_mods(
        self,
        community: str,
        profile_name: str,
        query: str = "",
        sort_by: str = "downloads",
        category: str = "",
        filter_mode: str = "all",
        page: int = 1,
        page_size: int = 20,
        show_nsfw: bool = False,
        force_refresh: bool = False,
        include_deprecated: bool = False,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            inst_map = self.r2_store.get_installed_map(game_rec["internalFolderName"], profile_name)
            res = self.ts_client.search_packages(
                community=community,
                query=query,
                sort_by=sort_by,
                category=category,
                filter_mode=filter_mode,
                page=page,
                page_size=page_size,
                show_nsfw=show_nsfw,
                include_deprecated=include_deprecated,
                installed_map=inst_map,
                force_refresh=force_refresh,
            )
            return {"ok": True, **res}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def get_mod_details(
        self,
        community: str,
        profile_name: str,
        full_name: str,
        version: Optional[str] = None,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            internal = game_rec["internalFolderName"]
            loader = game_rec.get("packageLoader") or "bepinex"
            inst_map = self.r2_store.get_installed_map(internal, profile_name)
            inst = inst_map.get(full_name)
            inst_ver = inst.get("version") if inst else None
            detail = self.ts_client.get_package_detail(
                community, full_name, requested_version=version, installed_version=inst_ver
            )
            readme = self.installer.read_mod_readme(
                internal, profile_name, full_name, version or inst_ver or detail["selectedVersion"], loader=loader
            )
            impact = self.installer.get_uninstall_impact(game_rec, profile_name, full_name) if inst else {"dependents": [], "removableOrphans": []}
            return {
                "ok": True,
                **detail,
                "readme": readme,
                "dependents": impact["dependents"],
                "removableOrphans": impact["removableOrphans"],
                "installed": bool(inst),
                "installedEnabled": inst.get("enabled") if inst else None,
            }

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def _has_installed_loader_pack(self, installed_items: List[str], loader: str) -> bool:
        for item in installed_items:
            pkg_name, _ = parse_package_string(item)
            if self.ecosystem.get_modloader_mapping(pkg_name, loader):
                return True
            low = pkg_name.lower()
            if any(k in low for k in ("bepinex", "melonloader", "shimloader", "lovely", "returnofmodding", "hell2modding")):
                return True
        return False

    async def install_mod(
        self,
        community: str,
        profile_name: str,
        full_name: str,
        version: Optional[str] = None,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            pkg_name, parsed_ver = parse_package_string(full_name)
            self._set_progress(True, "resolve", 0, 1, pkg_name, f"Preparing {pkg_name}...")
            try:
                res = self.installer.install_mods(
                    game_rec,
                    profile_name,
                    [(pkg_name, version or parsed_ver)],
                    exact_versions=bool(version or parsed_ver),
                    continue_on_error=True,
                    progress_cb=self._progress_cb,
                )
                if self._has_installed_loader_pack(res.get("installed") or [], game_rec.get("packageLoader") or ""):
                    build_launch_info(
                        game_rec, steam_game, self.r2_store, profile_name, sync_shims=True, ecosystem=self.ecosystem
                    )
                return {"ok": True, **res}
            finally:
                self._set_progress(False, "done", 0, 0, "", "")

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("install_mod failed")
            return {"ok": False, "error": str(e)}

    async def update_all_mods(self, community: str, profile_name: str, force_refresh: bool = False) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            self._set_progress(True, "resolve", 0, 1, "", "Checking for updates...")
            try:
                res = self.installer.update_all_mods(
                    game_rec, profile_name, force_refresh=force_refresh, progress_cb=self._progress_cb
                )
                if self._has_installed_loader_pack(res.get("installed") or [], game_rec.get("packageLoader") or ""):
                    build_launch_info(
                        game_rec, steam_game, self.r2_store, profile_name, sync_shims=True, ecosystem=self.ecosystem
                    )
                return {"ok": True, **res}
            finally:
                self._set_progress(False, "done", 0, 0, "", "")

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("update_all_mods failed")
            return {"ok": False, "error": str(e)}

    async def toggle_mod(self, community: str, profile_name: str, full_name: str, enabled: bool) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            return self.installer.toggle_mod(game_rec, profile_name, full_name, enabled)

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def set_all_mods_enabled(
        self, community: str, profile_name: str, enabled: bool
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            return self.installer.set_all_mods_enabled(game_rec, profile_name, enabled)

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def get_uninstall_impact(self, community: str, profile_name: str, full_name: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            return {"ok": True, **self.installer.get_uninstall_impact(game_rec, profile_name, full_name)}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def uninstall_mod(
        self, community: str, profile_name: str, full_name: str, remove_orphans: bool = False
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            return self.installer.uninstall_mod(game_rec, profile_name, full_name, remove_orphans=remove_orphans)

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def import_profile_code(
        self,
        community: str,
        code: str,
        target_profile_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            self._set_progress(True, "download", 0, 1, "", "Fetching profile share code...")
            try:
                res = self.installer.import_profile_code(
                    game_rec, code, target_profile_name=target_profile_name, progress_cb=self._progress_cb
                )
                self._set_selected_profile(community, res["profileName"])
                return {"ok": True, **res}
            finally:
                self._set_progress(False, "done", 0, 0, "", "")

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("import_profile_code failed")
            return {"ok": False, "error": str(e)}

    async def import_profile_file(
        self,
        community: str,
        file_path: str,
        target_profile_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            self._set_progress(True, "resolve", 0, 1, "", "Reading local .r2z archive...")
            try:
                res = self.installer.import_profile_from_file(
                    game_rec, file_path, target_profile_name=target_profile_name, progress_cb=self._progress_cb
                )
                self._set_selected_profile(community, res["profileName"])
                return {"ok": True, **res}
            finally:
                self._set_progress(False, "done", 0, 0, "", "")

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("import_profile_file failed")
            return {"ok": False, "error": str(e)}

    async def export_profile_code(self, community: str, profile_name: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            res = self.installer.export_profile_code(game_rec, profile_name)
            return {"ok": True, **res}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("export_profile_code failed")
            return {"ok": False, "error": str(e)}

    async def export_profile_file(
        self, community: str, profile_name: str, dest_dir: Optional[str] = None
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            res = self.installer.export_profile_to_file(game_rec, profile_name, dest_dir=dest_dir)
            return {"ok": True, **res}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def list_config_files(self, community: str, profile_name: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            pdir = self.r2_store.ensure_profile(game_rec["internalFolderName"], profile_name)
            items = list_config_files(pdir, game_rec.get("packageLoader") or "bepinex")
            return {"ok": True, "files": items}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def read_config_file(self, community: str, profile_name: str, rel_path: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            pdir = self.r2_store.ensure_profile(game_rec["internalFolderName"], profile_name)
            return {"ok": True, **read_config_file(pdir, rel_path)}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def save_config_file(
        self,
        community: str,
        profile_name: str,
        rel_path: str,
        content: Optional[str] = None,
        cfg_updates: Optional[List[Dict[str, str]]] = None,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            pdir = self.r2_store.ensure_profile(game_rec["internalFolderName"], profile_name)
            return save_config_file(pdir, rel_path, content=content, cfg_updates=cfg_updates)

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def list_loader_logs(self, community: str, profile_name: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            pdir = self.r2_store.profile_dir(game_rec["internalFolderName"], profile_name)
            gdir = resolve_game_install_dir(game_rec, steam_game)
            items = list_loader_logs(pdir, gdir, game_rec.get("packageLoader") or "bepinex")
            return {"ok": True, "logs": items}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def read_loader_log(
        self,
        community: str,
        profile_name: str,
        log_path: str,
        max_lines: int = 300,
        level_filter: str = "all",
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            pdir = self.r2_store.profile_dir(game_rec["internalFolderName"], profile_name)
            gdir = resolve_game_install_dir(game_rec, steam_game)
            base_dir = steam_game.get("install_path") if steam_game else None
            allowed = [d for d in (pdir, gdir, base_dir) if d]
            return {"ok": True, **read_loader_log(log_path, allowed, max_lines=max_lines, level_filter=level_filter)}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def get_storage_stats(self, community: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            return {"ok": True, **self.installer.get_storage_stats(game_rec)}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def clean_unused_cache(self, community: str) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            return self.installer.clean_unused_cache(game_rec)

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ==================== GameBanana RPCs ====================

    async def gb_match_game(self, community: str, query: Optional[str] = None) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            search_name = (query or "").strip() or game_rec["displayName"]
            matches = self.gb_client.match_games(search_name)
            auto_linked = None
            mappings = self.settings.setdefault("gamebanana_mappings", {})
            if not query and matches:
                low_target = game_rec["displayName"].strip().lower()
                exact = next((m for m in matches if m["name"].strip().lower() == low_target), None)
                if exact or len(matches) == 1:
                    chosen = exact or matches[0]
                    mappings[community] = chosen
                    self._save_settings()
                    auto_linked = chosen
            return {
                "ok": True,
                "matches": matches,
                "selected": auto_linked or mappings.get(community),
                "autoLinked": bool(auto_linked),
            }

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def gb_set_game_mapping(
        self, community: str, game_id: Optional[int], game_name: str = "", icon_url: str = ""
    ) -> Dict[str, Any]:
        mappings = self.settings.setdefault("gamebanana_mappings", {})
        if not game_id:
            mappings.pop(community, None)
            self._save_settings()
            return {"ok": True, "selected": None}
        entry = {"gameId": int(game_id), "name": str(game_name or f"Game {game_id}"), "iconUrl": str(icon_url or "")}
        mappings[community] = entry
        self._save_settings()
        return {"ok": True, "selected": entry}

    async def gb_browse_mods(
        self,
        community: str,
        profile_name: str,
        query: str = "",
        sort_by: str = "downloads",
        category_id: str = "",
        page: int = 1,
        page_size: int = 18,
        show_nsfw: bool = False,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            mapping = (self.settings.get("gamebanana_mappings") or {}).get(community)
            if not mapping or not mapping.get("gameId"):
                return {"ok": True, "needsLink": True, "items": [], "categories": [], "total": 0, "page": 1, "totalPages": 1}
            gid = int(mapping["gameId"])
            inst_map = self.installer.get_gb_installed_map(game_rec["internalFolderName"], profile_name)
            cats = []
            try:
                cats = self.gb_client.get_categories(gid)
            except Exception:
                pass
            res = self.gb_client.search_mods(
                gid,
                query=query,
                sort_by=sort_by,
                category_id=category_id,
                page=page,
                page_size=page_size,
                show_nsfw=show_nsfw,
                installed_map=inst_map,
            )
            return {"ok": True, "needsLink": False, "gbGame": mapping, "categories": cats, **res}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def gb_get_mod_details(self, community: str, profile_name: str, mod_id: int) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, _ = self._resolve_game_and_steam(community)
            inst_map = self.installer.get_gb_installed_map(game_rec["internalFolderName"], profile_name)
            detail = self.gb_client.get_mod_detail(int(mod_id), installed_entry=inst_map.get(str(mod_id)))
            return {"ok": True, **detail}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def gb_install_mod(
        self, community: str, profile_name: str, mod_id: int, file_id: int
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            import tempfile
            game_rec, _ = self._resolve_game_and_steam(community)
            self._set_progress(True, "download", 0, 1, f"GB-{mod_id}", "Fetching GameBanana file metadata...")
            try:
                detail = self.gb_client.get_mod_detail(int(mod_id))
                file_entry = next((f for f in detail["files"] if int(f["fileId"]) == int(file_id)), None)
                if not file_entry:
                    raise ValueError(f"File {file_id} not found on GameBanana mod {mod_id}")
                if not file_entry.get("isZip"):
                    raise ValueError(
                        f"'{file_entry.get('filename')}' is not a .zip archive. GameBanana MVP currently supports .zip files only."
                    )

                fname = file_entry["filename"]
                expected = int(file_entry.get("fileSize") or 0)

                def _dl_prog(done: int, total: int) -> None:
                    eff_total = total or expected
                    done_mb = done / (1024 * 1024)
                    if eff_total > 0:
                        tot_mb = eff_total / (1024 * 1024)
                        pct = min(100, int(done * 100 / eff_total))
                        self._set_progress(
                            True,
                            "download",
                            done,
                            eff_total,
                            detail["name"],
                            f"Downloading {fname}: {done_mb:.1f} / {tot_mb:.1f} MB ({pct}%)",
                        )
                    else:
                        self._set_progress(
                            True,
                            "download",
                            1,
                            2,
                            detail["name"],
                            f"Downloading {fname}: {done_mb:.1f} MB...",
                        )

                tmp_parent = ensure_dir(os.path.join(self.r2_store.cache_dir(game_rec["internalFolderName"]), ".gb_tmp"))
                with tempfile.TemporaryDirectory(prefix="dl_", dir=tmp_parent) as dl_dir:
                    zip_path = os.path.join(dl_dir, "archive.zip")
                    self._set_progress(True, "download", 0, max(1, expected), detail["name"], f"Downloading {fname}...")
                    self.gb_client.download_file_to_path(file_entry["downloadUrl"], zip_path, progress_cb=_dl_prog)
                    self._set_progress(True, "deploy", 1, 1, detail["name"], f"Extracting & installing {detail['name']}...")
                    return self.installer.install_gamebanana_zip(
                        game_rec, profile_name, detail, file_entry, zip_path=zip_path
                    )
            finally:
                self._set_progress(False, "done", 0, 0, "", "")

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("gb_install_mod failed")
            return {"ok": False, "error": str(e)}

    async def gb_toggle_mod(
        self, community: str, profile_name: str, mod_id: int, enabled: bool
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            gdir = resolve_game_install_dir(game_rec, steam_game)
            return self.installer.toggle_gamebanana_mod(game_rec, profile_name, int(mod_id), bool(enabled), game_dir=gdir)

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def gb_uninstall_mod(self, community: str, profile_name: str, mod_id: int) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            gdir = resolve_game_install_dir(game_rec, steam_game)
            return self.installer.uninstall_gamebanana_mod(game_rec, profile_name, int(mod_id), game_dir=gdir)

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def gb_get_rules(self) -> Dict[str, Any]:
        return {
            "ok": True,
            "rules": self.gb_rules.list_rules(),
            "localOverridePath": self.gb_rules.local_override_path,
        }

    async def gb_stage_inspect(
        self, community: str, profile_name: str, mod_id: int, file_id: int
    ) -> Dict[str, Any]:
        """Download a GameBanana .zip to a staging path and inspect its contents for manual extraction."""
        def _work() -> Dict[str, Any]:
            import uuid

            game_rec, steam_game = self._resolve_game_and_steam(community)
            gdir = resolve_game_install_dir(game_rec, steam_game)
            self._set_progress(True, "download", 0, 1, f"GB-{mod_id}", "Fetching file metadata...")
            try:
                detail = self.gb_client.get_mod_detail(int(mod_id))
                file_entry = next((f for f in detail["files"] if int(f["fileId"]) == int(file_id)), None)
                if not file_entry:
                    raise ValueError(f"File {file_id} not found on GameBanana mod {mod_id}")
                if not file_entry.get("isZip"):
                    raise ValueError(f"'{file_entry.get('filename')}' is not a .zip archive.")

                fname = file_entry["filename"]
                expected = int(file_entry.get("fileSize") or 0)
                stage_dir = ensure_dir(os.path.join(self.r2_store.cache_dir(game_rec["internalFolderName"]), ".gb_tmp"))
                token = uuid.uuid4().hex
                zip_path = os.path.join(stage_dir, f"manual_{token}.zip")

                def _prog(done: int, total: int) -> None:
                    eff = total or expected
                    dm = done / (1024 * 1024)
                    if eff > 0:
                        tm = eff / (1024 * 1024)
                        pct = min(100, int(done * 100 / eff))
                        self._set_progress(True, "download", done, eff, detail["name"], f"Downloading {fname}: {dm:.1f}/{tm:.1f} MB ({pct}%)")
                    else:
                        self._set_progress(True, "download", 1, 2, detail["name"], f"Downloading {fname}: {dm:.1f} MB...")

                self.gb_client.download_file_to_path(file_entry["downloadUrl"], zip_path, progress_cb=_prog)
                info = self.installer.inspect_gamebanana_zip(game_rec, profile_name, zip_path, game_dir=gdir)
                self._staged_gb[token] = {
                    "zipPath": zip_path,
                    "community": community,
                    "profileName": profile_name,
                    "detail": detail,
                    "fileEntry": file_entry,
                }
                return {
                    "ok": True,
                    "token": token,
                    "modName": detail["name"],
                    "filename": fname,
                    **info,
                }
            finally:
                self._set_progress(False, "done", 0, 0, "", "")

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("gb_stage_inspect failed")
            return {"ok": False, "error": str(e)}

    async def gb_commit_manual_install(
        self,
        community: str,
        profile_name: str,
        token: str,
        target_mode: str = "profile",
        target_rel_path: str = "",
        unwrap_top_dir: bool = True,
    ) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            staged = self._staged_gb.pop(str(token), None)
            if not staged:
                raise ValueError("Staged archive expired or not found")
            zip_path = staged["zipPath"]
            try:
                game_rec, steam_game = self._resolve_game_and_steam(community)
                gdir = resolve_game_install_dir(game_rec, steam_game)
                return self.installer.install_gamebanana_manual(
                    game_rec,
                    profile_name,
                    staged["detail"],
                    staged["fileEntry"],
                    zip_path=zip_path,
                    target_mode=target_mode,
                    target_rel_path=target_rel_path,
                    unwrap_top_dir=bool(unwrap_top_dir),
                    game_dir=gdir,
                )
            finally:
                if os.path.isfile(zip_path):
                    try:
                        os.unlink(zip_path)
                    except OSError:
                        pass

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def gb_discard_staged(self, token: str) -> Dict[str, Any]:
        staged = self._staged_gb.pop(str(token), None)
        if staged and os.path.isfile(staged["zipPath"]):
            try:
                os.unlink(staged["zipPath"])
            except OSError:
                pass
        return {"ok": True}

    # ==================== Background Download Queue RPCs ====================

    def _run_gb_job(self, job: DownloadJob) -> None:
        import tempfile

        game_rec, _ = self._resolve_game_and_steam(job.community)
        detail = self.gb_client.get_mod_detail(int(job.mod_id or 0))
        file_entry = next((f for f in detail["files"] if int(f["fileId"]) == int(job.file_id or 0)), None)
        if not file_entry:
            raise ValueError(f"File {job.file_id} not found on GameBanana mod {job.mod_id}")
        if not file_entry.get("isZip"):
            raise ValueError(
                f"'{file_entry.get('filename')}' is not a .zip archive. Only .zip files are supported."
            )

        job.title = str(detail.get("name") or job.title)
        job.subtitle = str(file_entry.get("filename") or job.subtitle)
        expected = int(file_entry.get("fileSize") or 0)
        if expected > 0:
            job.total_bytes = expected

        tmp_parent = ensure_dir(os.path.join(self.r2_store.cache_dir(game_rec["internalFolderName"]), ".gb_tmp"))
        with tempfile.TemporaryDirectory(prefix="dl_", dir=tmp_parent) as dl_dir:
            zip_path = os.path.join(dl_dir, "archive.zip")
            self.gb_client.download_file_to_path(
                file_entry["downloadUrl"],
                zip_path,
                progress_cb=job.update_download_progress,
                cancel_event=job.cancel_event,
            )
            if job.cancel_event.is_set():
                return
            job.status = "installing"
            job.speed_bps = 0.0
            job.message = "Extracting & installing..."
            self.installer.install_gamebanana_zip(
                game_rec, job.profile_name, detail, file_entry, zip_path=zip_path
            )

    async def gb_queue_install(
        self,
        community: str,
        profile_name: str,
        mod_id: int,
        file_id: int,
        title: str = "",
        filename: str = "",
        file_size: int = 0,
    ) -> Dict[str, Any]:
        try:
            job, already_queued = self.download_queue.enqueue(
                source="gamebanana",
                community=community,
                profile_name=profile_name,
                title=title or f"GameBanana Mod {mod_id}",
                subtitle=filename,
                mod_id=int(mod_id),
                file_id=int(file_id),
                total_bytes=int(file_size or 0),
                runner=self._run_gb_job,
            )
            return {"ok": True, "job": job, "alreadyQueued": already_queued}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def get_download_queue(self) -> Dict[str, Any]:
        return {"ok": True, **self.download_queue.snapshot()}

    async def cancel_download_job(self, job_id: str) -> Dict[str, Any]:
        try:
            return {"ok": True, "job": self.download_queue.cancel(job_id)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def retry_download_job(self, job_id: str) -> Dict[str, Any]:
        try:
            return {"ok": True, "job": self.download_queue.retry(job_id)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def clear_finished_downloads(self) -> Dict[str, Any]:
        try:
            removed = self.download_queue.clear_finished()
            return {"ok": True, "removed": removed}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def prepare_launch(
        self,
        community: str,
        profile_name: str,
        existing_launch_options: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Ensure loader shims are synced and return LaunchOptions merged onto any existing user args."""
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            self._set_selected_profile(community, profile_name)
            appid = steam_game["appid"] if steam_game else (game_rec["steamAppIds"][0] if game_rec.get("steamAppIds") else "")
            compat_tool = read_steam_compat_tool(appid) if appid else ""
            info = build_launch_info(
                game_rec, steam_game, self.r2_store, profile_name, sync_shims=True, ecosystem=self.ecosystem, compat_tool=compat_tool
            )
            current_existing = (
                existing_launch_options
                if existing_launch_options is not None
                else (read_steam_launch_options(appid) if appid else "")
            )
            stems = list(get_loader_proxy_stems(info["packageLoader"]))
            if info.get("proxyStem") and info["proxyStem"] not in stems:
                stems.append(info["proxyStem"])
            merged = merge_launch_options(current_existing, info["launchOptions"], proxy_stems=stems)
            info["rawModLaunchOptions"] = info["launchOptions"]
            info["launchOptions"] = merged
            return {"ok": True, **info}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def apply_steam_launch(
        self,
        community: str,
        profile_name: str,
        existing_launch_options: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Sync shims, merge modded LaunchOptions with existing user args (e.g. lsfg), and persist to localconfig.vdf."""
        def _work() -> Dict[str, Any]:
            game_rec, steam_game = self._resolve_game_and_steam(community)
            self._set_selected_profile(community, profile_name)
            appid = steam_game["appid"] if steam_game else (game_rec["steamAppIds"][0] if game_rec.get("steamAppIds") else "")
            compat_tool = read_steam_compat_tool(appid) if appid else ""
            info = build_launch_info(
                game_rec, steam_game, self.r2_store, profile_name, sync_shims=True, ecosystem=self.ecosystem, compat_tool=compat_tool
            )
            stems = list(get_loader_proxy_stems(info["packageLoader"]))
            if info.get("proxyStem") and info["proxyStem"] not in stems:
                stems.append(info["proxyStem"])

            current_existing = (
                existing_launch_options
                if existing_launch_options is not None
                else (read_steam_launch_options(appid) if appid else "")
            )
            merged = merge_launch_options(current_existing, info["launchOptions"], proxy_stems=stems)
            info["rawModLaunchOptions"] = info["launchOptions"]
            info["launchOptions"] = merged

            vdf_updated = 0
            if appid:
                backups = self.settings.setdefault("vanilla_launch_backups", {})
                if str(appid) not in backups:
                    backups[str(appid)] = strip_mod_launch_options(current_existing, proxy_stems=stems)
                managed = self.settings.setdefault("managed_proxy_stems", {})
                managed[str(appid)] = info.get("proxyStem") or (stems[0] if stems else "")
                self._save_settings()
                vdf_updated = write_steam_launch_options(appid, merged)
            return {"ok": True, "appid": appid, "vdfUpdated": vdf_updated, **info}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            decky.logger.exception("apply_steam_launch failed")
            return {"ok": False, "error": str(e)}

    async def restore_steam_launch(
        self,
        appid: str,
        existing_launch_options: Optional[str] = None,
        community: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Strip only DeckyThunder-added mod args from LaunchOptions while preserving user args (lsfg/framegen/etc.)."""
        def _work() -> Dict[str, Any]:
            aid = str(appid)
            current_existing = (
                existing_launch_options
                if existing_launch_options is not None
                else read_steam_launch_options(aid)
            )
            managed = self.settings.setdefault("managed_proxy_stems", {})
            recorded_stem = managed.pop(aid, "")
            rec = self.ecosystem.get_by_appid(aid) or (
                self.ecosystem.get_by_label(community) if community else None
            )
            stems: List[str] = []
            if recorded_stem:
                stems.append(recorded_stem)
            if rec:
                for s in get_loader_proxy_stems(rec.get("packageLoader") or "bepinex"):
                    if s not in stems:
                        stems.append(s)

            restored = strip_mod_launch_options(current_existing, proxy_stems=stems or None)
            backups = self.settings.setdefault("vanilla_launch_backups", {})
            backups.pop(aid, None)
            self._save_settings()
            vdf_updated = write_steam_launch_options(aid, restored)
            return {"ok": True, "restored": restored, "vdfUpdated": vdf_updated}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    async def save_vanilla_backup(self, appid: str, launch_options: str) -> Dict[str, Any]:
        backups = self.settings.setdefault("vanilla_launch_backups", {})
        key = str(appid)
        if key not in backups:
            backups[key] = launch_options
            self._save_settings()
        return {"ok": True, "backup": backups[key]}

    async def clear_vanilla_backup(self, appid: str) -> Dict[str, Any]:
        backups = self.settings.setdefault("vanilla_launch_backups", {})
        val = backups.pop(str(appid), "")
        self._save_settings()
        return {"ok": True, "restored": val}

    async def set_data_dir(self, path: Optional[str]) -> Dict[str, Any]:
        self.settings["r2_data_dir"] = (path or "").strip()
        self._save_settings()
        resolved = resolve_default_data_dir(self.settings.get("r2_data_dir"))
        self.r2_store.set_data_dir(resolved)
        return {"ok": True, "dataDir": resolved}

    async def refresh_caches(self, community: Optional[str] = None) -> Dict[str, Any]:
        def _work() -> Dict[str, Any]:
            self.ecosystem.load(force_refresh=True)
            if community:
                self.ts_client.get_packages(community, force_refresh=True)
            return {"ok": True}

        try:
            return await asyncio.to_thread(_work)
        except Exception as e:
            return {"ok": False, "error": str(e)}
