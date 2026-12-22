"""Thunderstore HTTP client, package index cache, dependency resolver, and profile code API."""

import base64
import json
import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple

from .utils import (
    HTTPErrorStatus,
    atomic_write_text,
    ensure_dir,
    http_get_bytes,
    http_get_json,
    http_post_bytes_json,
    parse_package_string,
    parse_semver,
)

PKG_CACHE_TTL_SEC = 15 * 60
R2MODMAN_CODE_HEADER = "#r2modman\n"
MAX_EXPORT_AS_CODE_BYTES = 20_000_000


class ThunderstoreClient:
    """Fetches, caches, and queries Thunderstore community package catalogs."""

    def __init__(self, runtime_dir: str) -> None:
        self.pkg_cache_dir = ensure_dir(os.path.join(runtime_dir, "pkg_cache"))
        self._mem_cache: Dict[str, Tuple[float, List[dict]]] = {}

    def _cache_file(self, community: str) -> str:
        safe = re.sub(r"[^a-zA-Z0-9._-]", "_", community)
        return os.path.join(self.pkg_cache_dir, f"{safe}.json")

    def get_packages_cached_only(self, community: str) -> Optional[List[dict]]:
        """Return cached Thunderstore package list without making any network requests."""
        cached = self._mem_cache.get(community)
        if cached:
            return cached[1]
        cfile = self._cache_file(community)
        if os.path.isfile(cfile):
            try:
                mtime = os.path.getmtime(cfile)
                with open(cfile, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, list):
                    self._mem_cache[community] = (mtime, data)
                    return data
            except Exception:
                return None
        return None

    def get_package_detail(
        self,
        community: str,
        full_name: str,
        requested_version: Optional[str] = None,
        installed_version: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Return full metadata & available version list for a single Thunderstore package."""
        packages = self.get_packages(community, force_refresh=False)
        lookup = self.build_lookup(packages)
        pkg = lookup.get(full_name)
        if not pkg:
            raise ValueError(f"Package {full_name} not found in {community}")

        versions_raw = pkg.get("versions") or []
        versions_sorted = sorted(
            versions_raw,
            key=lambda v: parse_semver(v.get("version_number", "0.0.0")),
            reverse=True,
        )
        chosen = self.pick_version(pkg, requested_version) or (versions_sorted[0] if versions_sorted else None)
        if not chosen:
            raise ValueError(f"No versions available for {full_name}")

        version_items = [
            {
                "version": str(v.get("version_number") or "0.0.0"),
                "dateCreated": str(v.get("date_created") or ""),
                "downloads": int(v.get("downloads") or 0),
                "fileSize": int(v.get("file_size") or 0),
                "isActive": bool(v.get("is_active", True)),
                "dependencies": v.get("dependencies") or [],
            }
            for v in versions_sorted
        ]

        total_downloads = sum(int(v.get("downloads") or 0) for v in versions_raw)
        latest = self.pick_version(pkg, None) or chosen
        latest_ver = str(latest.get("version_number") or "0.0.0")
        has_update = bool(
            installed_version and parse_semver(latest_ver) > parse_semver(installed_version)
        )

        return {
            "fullName": pkg.get("full_name") or full_name,
            "name": pkg.get("name") or full_name,
            "owner": pkg.get("owner") or "",
            "packageUrl": pkg.get("package_url") or "",
            "websiteUrl": chosen.get("website_url") or pkg.get("package_url") or "",
            "description": chosen.get("description") or "",
            "icon": chosen.get("icon") or "",
            "downloads": total_downloads,
            "rating": int(pkg.get("rating_score") or 0),
            "isPinned": bool(pkg.get("is_pinned")),
            "isDeprecated": bool(pkg.get("is_deprecated")),
            "hasNsfw": bool(pkg.get("has_nsfw_content")),
            "categories": pkg.get("categories") or [],
            "dateCreated": str(pkg.get("date_created") or ""),
            "dateUpdated": str(pkg.get("date_updated") or ""),
            "selectedVersion": str(chosen.get("version_number") or "0.0.0"),
            "latestVersion": latest_ver,
            "dependencies": chosen.get("dependencies") or [],
            "fileSize": int(chosen.get("file_size") or 0),
            "installedVersion": installed_version,
            "hasUpdate": has_update,
            "versions": version_items,
        }

    def get_packages(self, community: str, force_refresh: bool = False) -> List[dict]:
        """Return full Thunderstore v1 package list for a community."""
        now = time.time()
        cached = self._mem_cache.get(community)
        if cached and not force_refresh and (now - cached[0]) < PKG_CACHE_TTL_SEC:
            return cached[1]

        cfile = self._cache_file(community)
        if not force_refresh and os.path.isfile(cfile):
            try:
                mtime = os.path.getmtime(cfile)
                if (now - mtime) < PKG_CACHE_TTL_SEC:
                    with open(cfile, "r", encoding="utf-8") as f:
                        data = json.load(f)
                    if isinstance(data, list):
                        self._mem_cache[community] = (mtime, data)
                        return data
            except Exception:
                pass

        url = f"https://thunderstore.io/c/{community}/api/v1/package/"
        try:
            data = http_get_json(url, timeout=25)
            if not isinstance(data, list):
                raise ValueError("Unexpected package index format")
            atomic_write_text(cfile, json.dumps(data))
            self._mem_cache[community] = (now, data)
            return data
        except Exception:
            if cached:
                return cached[1]
            if os.path.isfile(cfile):
                with open(cfile, "r", encoding="utf-8") as f:
                    data = json.load(f)
                self._mem_cache[community] = (0.0, data)
                return data
            raise

    @staticmethod
    def build_lookup(packages: List[dict]) -> Dict[str, dict]:
        """Map full_name (Namespace-Name) -> package dict."""
        out: Dict[str, dict] = {}
        for pkg in packages:
            fn = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
            if fn:
                out[fn] = pkg
        return out

    @staticmethod
    def pick_version(pkg: dict, requested_version: Optional[str] = None) -> Optional[dict]:
        """Pick matching version or latest version from a Thunderstore package record."""
        versions = pkg.get("versions") or []
        if not versions:
            return None
        if requested_version:
            for v in versions:
                if v.get("version_number") == requested_version:
                    return v
        # Thunderstore orders newest first, but ensure max semver cleanly just in case.
        active = [v for v in versions if v.get("is_active", True)]
        pool = active or versions
        return max(pool, key=lambda v: parse_semver(v.get("version_number", "0.0.0")))

    def search_packages(
        self,
        community: str,
        query: str = "",
        sort_by: str = "downloads",
        category: str = "",
        filter_mode: str = "all",
        page: int = 1,
        page_size: int = 20,
        show_nsfw: bool = False,
        include_deprecated: bool = False,
        installed_map: Optional[Dict[str, dict]] = None,
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        """Filter, sort, and paginate packages cleanly on the backend."""
        packages = self.get_packages(community, force_refresh=force_refresh)
        q = (query or "").strip().lower()
        cat = (category or "").strip()
        fmode = (filter_mode or "all").strip().lower()
        installed_map = installed_map or {}

        all_categories = set()
        filtered: List[Tuple[dict, dict, int]] = []
        for pkg in packages:
            if (pkg.get("owner") or "").lower() == "ebkr" and (pkg.get("name") or "").lower() == "r2modman":
                continue
            pkg_cats = pkg.get("categories") or []
            for c in pkg_cats:
                if c:
                    all_categories.add(c)
            if not show_nsfw and pkg.get("has_nsfw_content"):
                continue
            if not include_deprecated and pkg.get("is_deprecated"):
                continue
            if cat and cat not in pkg_cats:
                continue
            versions = pkg.get("versions") or []
            if not versions:
                continue
            latest = self.pick_version(pkg)
            if not latest:
                continue

            full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
            inst = installed_map.get(full_name)
            latest_ver = latest.get("version_number") or "0.0.0"
            has_update = bool(inst and parse_semver(latest_ver) > parse_semver(inst.get("version", "0.0.0")))

            if fmode == "installed" and not inst:
                continue
            if fmode == "updates" and not has_update:
                continue
            if fmode == "pinned" and not pkg.get("is_pinned"):
                continue

            if q:
                hay = " ".join([
                    str(pkg.get("name") or ""),
                    str(pkg.get("full_name") or ""),
                    str(pkg.get("owner") or ""),
                    str(latest.get("description") or ""),
                    " ".join(pkg_cats),
                ]).lower()
                if q not in hay:
                    continue

            total_downloads = sum(int(v.get("downloads") or 0) for v in versions)
            filtered.append((pkg, latest, total_downloads))

        if sort_by == "rating":
            filtered.sort(key=lambda item: (int(item[0].get("rating_score") or 0), item[2]), reverse=True)
        elif sort_by == "updated":
            filtered.sort(key=lambda item: str(item[0].get("date_updated") or ""), reverse=True)
        elif sort_by == "name":
            filtered.sort(key=lambda item: str(item[0].get("name") or "").lower())
        else:  # downloads (default, pinning official/pinned items near top only when query is empty)
            if not q:
                filtered.sort(
                    key=lambda item: (1 if item[0].get("is_pinned") else 0, item[2]),
                    reverse=True,
                )
            else:
                filtered.sort(key=lambda item: item[2], reverse=True)

        total = len(filtered)
        page_size = max(1, min(int(page_size), 50))
        total_pages = max(1, (total + page_size - 1) // page_size)
        page = max(1, min(int(page), total_pages))
        start = (page - 1) * page_size
        slice_items = filtered[start : start + page_size]

        items = []
        for pkg, latest, total_downloads in slice_items:
            full_name = pkg.get("full_name") or f"{pkg.get('owner', '')}-{pkg.get('name', '')}"
            inst = installed_map.get(full_name)
            latest_ver = latest.get("version_number") or "0.0.0"
            has_update = bool(inst and parse_semver(latest_ver) > parse_semver(inst.get("version", "0.0.0")))
            items.append({
                "fullName": full_name,
                "name": pkg.get("name") or full_name,
                "owner": pkg.get("owner") or "",
                "latestVersion": latest_ver,
                "description": latest.get("description") or "",
                "icon": latest.get("icon") or "",
                "downloads": total_downloads,
                "rating": int(pkg.get("rating_score") or 0),
                "isPinned": bool(pkg.get("is_pinned")),
                "categories": pkg.get("categories") or [],
                "dependencies": latest.get("dependencies") or [],
                "fileSize": int(latest.get("file_size") or 0),
                "packageUrl": pkg.get("package_url") or "",
                "installed": bool(inst),
                "installedVersion": inst.get("version") if inst else None,
                "installedEnabled": inst.get("enabled") if inst else None,
                "hasUpdate": has_update,
            })

        return {
            "total": total,
            "page": page,
            "pageSize": page_size,
            "totalPages": total_pages,
            "categories": sorted(all_categories, key=str.lower),
            "items": items,
        }

    def resolve_dependencies(
        self,
        community: str,
        root_specs: List[Tuple[str, Optional[str]]],
        exact_versions: bool = False,
        installed_versions: Optional[Dict[str, str]] = None,
    ) -> Tuple[List[Tuple[dict, dict]], List[str]]:
        """
        Resolve dependency graph in topological install order.
        For normal installs (exact_versions=False), dependencies always prefer the latest
        version (never downgrading an already-installed higher/equal version).
        Returns ([(pkg, ver), ...], missing_specs).
        """
        packages = self.get_packages(community)
        lookup = self.build_lookup(packages)
        installed_versions = installed_versions or {}

        resolved: List[Tuple[dict, dict]] = []
        seen: Dict[str, str] = {}
        visiting = set()
        missing: List[str] = []

        def visit(full_name: str, req_ver: Optional[str], is_root: bool) -> None:
            if full_name in visiting or full_name in seen:
                return
            pkg = lookup.get(full_name)
            if not pkg:
                missing.append(f"{full_name}-{req_ver}" if req_ver else full_name)
                return

            if is_root:
                chosen_req = req_ver if (exact_versions or req_ver) else None
                ver = self.pick_version(pkg, chosen_req)
            else:
                # Thunderstore dependency strings specify minimum/build-time versions.
                # Keep an already-installed version if it satisfies req_ver; otherwise install latest.
                existing = installed_versions.get(full_name)
                if existing and parse_semver(existing) >= parse_semver(req_ver or "0.0.0"):
                    ver = self.pick_version(pkg, existing) or self.pick_version(pkg, None)
                else:
                    latest = self.pick_version(pkg, None)
                    if req_ver and latest and parse_semver(latest.get("version_number", "0.0.0")) < parse_semver(req_ver):
                        ver = self.pick_version(pkg, req_ver) or latest
                    else:
                        ver = latest

            if not ver:
                missing.append(f"{full_name}-{req_ver}" if req_ver else full_name)
                return

            visiting.add(full_name)
            for dep in ver.get("dependencies") or []:
                dep_name, dep_ver = parse_package_string(dep)
                if dep_name:
                    visit(dep_name, dep_ver, False)
            visiting.remove(full_name)

            if full_name not in seen:
                seen[full_name] = ver.get("version_number") or "0.0.0"
                resolved.append((pkg, ver))

        for name, ver in root_specs:
            visit(name, ver, True)

        return resolved, missing

    @staticmethod
    def upload_profile_code(zip_bytes: bytes) -> str:
        """Upload an .r2z zip archive to Thunderstore and return the share code UUID."""
        if len(zip_bytes) > MAX_EXPORT_AS_CODE_BYTES:
            raise ValueError(
                f"Profile archive too large ({len(zip_bytes) / (1024 * 1024):.1f} MB > 20 MB limit)"
            )
        payload = (R2MODMAN_CODE_HEADER + base64.b64encode(zip_bytes).decode("ascii")).encode("utf-8")
        data = http_post_bytes_json(
            "https://thunderstore.io/api/experimental/legacyprofile/create/",
            data=payload,
            content_type="application/octet-stream",
            timeout=30,
        )
        key = data.get("key")
        if not key:
            raise ValueError("Thunderstore returned no profile key")
        return str(key)

    @staticmethod
    def download_profile_code(code: str) -> bytes:
        """Download an r2modman share code and return the decoded .r2z zip bytes."""
        cleaned = (code or "").strip()
        if not cleaned:
            raise ValueError("Empty profile code")
        url = f"https://thunderstore.io/api/experimental/legacyprofile/get/{cleaned}/"
        try:
            text = http_get_bytes(url, timeout=30).decode("utf-8")
        except HTTPErrorStatus as e:
            if e.status == 404:
                raise ValueError("Profile code not found or expired on Thunderstore (404)") from e
            raise
        if not text.startswith("#r2modman"):
            raise ValueError("Response does not start with #r2modman header")
        b64_part = text.split("\n", 1)[1].strip() if "\n" in text else ""
        return base64.b64decode(b64_part)
