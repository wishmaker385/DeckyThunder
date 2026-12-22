"""Thunderstore ecosystem schema loader and Steam AppID mapper."""

import json
import os
import time
from typing import Any, Dict, List, Optional

from .utils import atomic_write_text, ensure_dir, http_get_json

ECOSYSTEM_URL = "https://thunderstore.io/api/experimental/schema/dev/latest/"
ECOSYSTEM_TTL_SEC = 24 * 60 * 60
CDN_IMG_BASE = "https://gcdn.thunderstore.io/live/repository/icons/games/"


class EcosystemRegistry:
    """Caches and queries Thunderstore's official r2modman ecosystem schema."""

    def __init__(self, runtime_dir: str) -> None:
        self.runtime_dir = ensure_dir(runtime_dir)
        self.cache_path = os.path.join(self.runtime_dir, "ecosystem.json")
        self._games_by_label: Dict[str, dict] = {}
        self._labels_by_appid: Dict[str, str] = {}
        self._modloader_packages: List[dict] = []
        self._loaded_at: float = 0.0

    def _index_schema(self, raw: Dict[str, Any]) -> None:
        games = raw.get("games") or {}
        by_label: Dict[str, dict] = {}
        by_appid: Dict[str, str] = {}

        for label, g in games.items():
            r2_entries = g.get("r2modman") or []
            if not isinstance(r2_entries, list) or not r2_entries:
                continue

            # Prefer main game instance over dedicated server when multiple exist.
            chosen = None
            for entry in r2_entries:
                if entry.get("gameInstanceType") == "game":
                    chosen = entry
                    break
            if chosen is None:
                chosen = r2_entries[0]

            steam_ids: List[str] = []
            for dist in chosen.get("distributions") or []:
                if dist.get("platform") == "steam" and dist.get("identifier"):
                    sid = str(dist["identifier"]).strip()
                    steam_ids.append(sid)
                    if sid not in by_appid:
                        by_appid[sid] = label

            meta = chosen.get("meta") or g.get("meta") or {}
            icon_rel = meta.get("iconUrl") or ""
            icon_url = f"https://thunderstore.io/static/{icon_rel}" if icon_rel else ""

            record = {
                "label": label,
                "displayName": meta.get("displayName") or label,
                "iconUrl": icon_url,
                "internalFolderName": chosen.get("internalFolderName") or chosen.get("settingsIdentifier") or label,
                "settingsIdentifier": chosen.get("settingsIdentifier") or chosen.get("internalFolderName") or label,
                "steamFolderName": chosen.get("steamFolderName") or "",
                "dataFolderName": chosen.get("dataFolderName") or "",
                "exeNames": chosen.get("exeNames") or [],
                "steamAppIds": steam_ids,
                "packageLoader": chosen.get("packageLoader") or "bepinex",
                "installRules": chosen.get("installRules") or [],
                "packageIndex": chosen.get("packageIndex") or f"https://thunderstore.io/c/{label}/api/v1/package/",
            }
            by_label[label] = record

        self._games_by_label = by_label
        self._labels_by_appid = by_appid
        self._modloader_packages = [
            p for p in (raw.get("modloaderPackages") or []) if isinstance(p, dict)
        ]

    def load(self, force_refresh: bool = False) -> None:
        now = time.time()
        if self._games_by_label and not force_refresh and (now - self._loaded_at) < ECOSYSTEM_TTL_SEC:
            return

        if not force_refresh and os.path.isfile(self.cache_path):
            try:
                mtime = os.path.getmtime(self.cache_path)
                with open(self.cache_path, "r", encoding="utf-8") as f:
                    raw = json.load(f)
                self._index_schema(raw)
                self._loaded_at = mtime
                if (now - mtime) < ECOSYSTEM_TTL_SEC:
                    return
            except Exception:
                pass

        try:
            raw = http_get_json(ECOSYSTEM_URL, timeout=20)
            atomic_write_text(self.cache_path, json.dumps(raw))
            self._index_schema(raw)
            self._loaded_at = now
        except Exception:
            if not self._games_by_label and os.path.isfile(self.cache_path):
                with open(self.cache_path, "r", encoding="utf-8") as f:
                    self._index_schema(json.load(f))

    def get_by_label(self, label: str) -> Optional[dict]:
        self.load()
        return self._games_by_label.get(label)

    def get_by_appid(self, appid: str) -> Optional[dict]:
        self.load()
        label = self._labels_by_appid.get(str(appid))
        return self._games_by_label.get(label) if label else None

    def list_all(self) -> List[dict]:
        self.load()
        return sorted(self._games_by_label.values(), key=lambda x: x["displayName"].lower())

    def get_modloader_mapping(self, full_name: str, loader: Optional[str] = None) -> Optional[dict]:
        """Match full_name against schema modloaderPackages (optionally constrained to loader)."""
        self.load()
        fn_low = (full_name or "").lower()
        ldr_low = (loader or "").lower()
        for entry in self._modloader_packages:
            if str(entry.get("packageId") or "").lower() == fn_low:
                if not ldr_low or str(entry.get("loader") or "").lower() == ldr_low:
                    return entry
        # Broaden if loader string differs slightly (e.g. bepinex-il2cpp vs bepinex)
        if ldr_low:
            for entry in self._modloader_packages:
                if str(entry.get("packageId") or "").lower() == fn_low:
                    return entry
        return None

    def find_recommended_loader_pack(
        self, game_record: dict, packages_lookup: Optional[Dict[str, dict]] = None
    ) -> Optional[Dict[str, str]]:
        """Return recommended modloader package {fullName, loader, rootFolder} for game_record."""
        self.load()
        loader = (game_record.get("packageLoader") or "bepinex").lower()
        candidates: List[dict] = []
        for entry in self._modloader_packages:
            el = str(entry.get("loader") or "").lower()
            if el == loader or (loader == "bepinex-il2cpp" and el == "bepinex") or (
                loader == "recursive-melonloader" and el == "melonloader"
            ):
                pkg_id = str(entry.get("packageId") or "").strip()
                if pkg_id:
                    candidates.append({
                        "fullName": pkg_id,
                        "loader": el or loader,
                        "rootFolder": str(entry.get("rootFolder") or ""),
                    })

        if packages_lookup:
            # Prefer exact package present in this game's Thunderstore index (most downloaded if multiple)
            matches = [c for c in candidates if c["fullName"] in packages_lookup]
            if matches:
                def _dl_score(cand: dict) -> int:
                    pkg = packages_lookup.get(cand["fullName"]) or {}
                    return sum(int(v.get("downloads") or 0) for v in (pkg.get("versions") or []))
                matches.sort(key=_dl_score, reverse=True)
                best = dict(matches[0])
                pkg = packages_lookup.get(best["fullName"]) or {}
                versions = pkg.get("versions") or []
                if versions:
                    active = [v for v in versions if v.get("is_active", True)] or versions
                    best["version"] = str(active[0].get("version_number") or "")
                return best

            # Heuristic fallback inside the community catalog if schema mapping didn't hit
            hints = {
                "bepinex": ("bepinexpack",),
                "bepinex-il2cpp": ("bepinexpack_il2cpp", "bepinexpack"),
                "melonloader": ("lavagang-melonloader", "melonloader"),
                "recursive-melonloader": ("lavagang-melonloader", "melonloader"),
                "shimloader": ("unreal_shimloader", "shimloader"),
                "lovely": ("thunderstore-lovely", "lovely"),
                "return-of-modding": ("hell2modding", "returnofmodding"),
            }.get(loader, ())
            for hint in hints:
                for fn, pkg in packages_lookup.items():
                    if hint in fn.lower() and not pkg.get("is_deprecated"):
                        versions = pkg.get("versions") or []
                        active = [v for v in versions if v.get("is_active", True)] or versions
                        return {
                            "fullName": fn,
                            "loader": loader,
                            "rootFolder": "",
                            "version": str(active[0].get("version_number") or "") if active else "",
                        }

        return candidates[0] if candidates else None
