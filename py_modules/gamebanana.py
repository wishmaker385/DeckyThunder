"""GameBanana API v11 client for game matching, browsing, mod details, and file downloads."""

import re
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple

try:
    import html as _html_mod
except ImportError:
    _html_mod = None  # type: ignore[assignment]

from .utils import http_download_file, http_get_bytes, http_get_json

GB_API_BASE = "https://gamebanana.com/apiv11"
GB_CACHE_TTL_SEC = 180  # 3 minutes for responsive pagination

GB_SORT_MAP = {
    "downloads": "Generic_MostDownloaded",
    "rating": "Generic_MostLiked",
    "updated": "Generic_LatestUpdated",
    "newest": "Generic_Newest",
    "views": "Generic_MostViewed",
}


_BASIC_ENTITIES = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&nbsp;": " ",
}


def _unescape_html(text: str) -> str:
    if _html_mod is not None and hasattr(_html_mod, "unescape"):
        return _html_mod.unescape(text)
    out = text
    for ent, ch in _BASIC_ENTITIES.items():
        out = out.replace(ent, ch)
    out = re.sub(r"&#(\d+);", lambda m: chr(int(m.group(1))), out)
    out = re.sub(r"&#x([0-9a-fA-F]+);", lambda m: chr(int(m.group(1), 16)), out)
    return out


def html_to_text(html_str: Optional[str]) -> str:
    """Convert GameBanana HTML descriptions to clean readable plain text without html.parser."""
    if not html_str:
        return ""
    s = str(html_str)
    s = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", "", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.IGNORECASE)
    s = re.sub(r"<li\b[^>]*>", "\n• ", s, flags=re.IGNORECASE)
    s = re.sub(r"</?(?:p|div|h[1-6]|tr|hr|ul|ol)\b[^>]*>", "\n", s, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", "", s)
    s = _unescape_html(s)
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def extract_preview_image(preview_media: Any) -> str:
    """Pick the best compact thumbnail URL from a GameBanana _aPreviewMedia object."""
    if not isinstance(preview_media, dict):
        return ""
    images = preview_media.get("_aImages") or []
    if not images or not isinstance(images[0], dict):
        return ""
    img = images[0]
    base = str(img.get("_sBaseUrl") or "").rstrip("/")
    fname = img.get("_sFile220") or img.get("_sFile530") or img.get("_sFile100") or img.get("_sFile") or ""
    if base and fname:
        return f"{base}/{fname}"
    return ""


def _normalize_mod_summary(rec: dict, installed_map: Optional[Dict[str, dict]] = None) -> Dict[str, Any]:
    mod_id = int(rec.get("_idRow") or 0)
    submitter = rec.get("_aSubmitter") if isinstance(rec.get("_aSubmitter"), dict) else {}
    cat = rec.get("_aRootCategory") or rec.get("_aCategory") or {}
    cat_name = str(cat.get("_sName") or "") if isinstance(cat, dict) else ""
    inst = (installed_map or {}).get(str(mod_id))
    return {
        "modId": mod_id,
        "name": str(rec.get("_sName") or f"Mod {mod_id}"),
        "owner": str(submitter.get("_sName") or "Unknown"),
        "version": str(rec.get("_sVersion") or ""),
        "description": str(rec.get("_sDescription") or ""),
        "icon": extract_preview_image(rec.get("_aPreviewMedia")),
        "profileUrl": str(rec.get("_sProfileUrl") or f"https://gamebanana.com/mods/{mod_id}"),
        "category": cat_name,
        "downloads": int(rec.get("_nDownloadCount") or 0),
        "likes": int(rec.get("_nLikeCount") or 0),
        "views": int(rec.get("_nViewCount") or 0),
        "dateAdded": int(rec.get("_tsDateAdded") or 0),
        "dateModified": int(rec.get("_tsDateModified") or 0),
        "hasFiles": bool(rec.get("_bHasFiles", True)),
        "isObsolete": bool(rec.get("_bIsObsolete", False)),
        "hasContentRatings": bool(rec.get("_bHasContentRatings", False)),
        "installed": bool(inst),
        "installedFile": inst.get("filename") if inst else None,
        "installedVersion": inst.get("version") if inst else None,
    }


class GameBananaClient:
    """HTTP client with short TTL caching for GameBanana API v11."""

    def __init__(self) -> None:
        self._cache: Dict[str, Tuple[float, Any]] = {}

    def _get_cached_json(self, url: str, ttl: int = GB_CACHE_TTL_SEC) -> Any:
        now = time.time()
        entry = self._cache.get(url)
        if entry and (now - entry[0]) < ttl:
            return entry[1]
        data = http_get_json(url, timeout=20)
        self._cache[url] = (now, data)
        return data

    def match_games(self, name: str) -> List[Dict[str, Any]]:
        """Search GameBanana games matching a Steam game title."""
        clean = (name or "").strip()
        if not clean:
            return []
        url = f"{GB_API_BASE}/Util/Game/NameMatch?_sName={urllib.parse.quote(clean)}"
        data = self._get_cached_json(url, ttl=600)
        records = data.get("_aRecords") if isinstance(data, dict) else (data if isinstance(data, list) else [])
        out: List[Dict[str, Any]] = []
        for rec in records or []:
            if not isinstance(rec, dict) or not rec.get("_idRow"):
                continue
            out.append({
                "gameId": int(rec["_idRow"]),
                "name": str(rec.get("_sName") or ""),
                "profileUrl": str(rec.get("_sProfileUrl") or ""),
                "iconUrl": str(rec.get("_sIconUrl") or ""),
                "bannerUrl": str(rec.get("_sBannerUrl") or ""),
            })
        return out

    def get_categories(self, game_id: int) -> List[Dict[str, Any]]:
        """Fetch Mod categories for a GameBanana game ID."""
        gid = int(game_id)
        url = f"{GB_API_BASE}/Mod/Categories?_idGameRow={gid}&_sSort=a_to_z"
        data = self._get_cached_json(url, ttl=600)
        if not isinstance(data, list):
            return []
        out: List[Dict[str, Any]] = []
        for rec in data:
            if not isinstance(rec, dict) or not rec.get("_idRow") or rec.get("_bIsObsolete"):
                continue
            out.append({
                "id": str(rec["_idRow"]),
                "name": str(rec.get("_sName") or ""),
                "count": int(rec.get("_nItemCount") or 0),
            })
        return out

    def search_mods(
        self,
        game_id: int,
        query: str = "",
        sort_by: str = "downloads",
        category_id: str = "",
        page: int = 1,
        page_size: int = 18,
        show_nsfw: bool = False,
        installed_map: Optional[Dict[str, dict]] = None,
    ) -> Dict[str, Any]:
        """Browse or search GameBanana mods for game_id."""
        gid = int(game_id)
        page = max(1, int(page or 1))
        page_size = max(1, min(int(page_size or 18), 50))
        q = (query or "").strip()
        cat_id = str(category_id or "").strip()

        if q:
            params = {
                "_nPerpage": str(page_size),
                "_nPage": str(page),
                "_idGameRow": str(gid),
                "_sSearchString": q,
                "_csvModelInclusions": "Mod",
            }
            url = f"{GB_API_BASE}/Util/Search/Results?{urllib.parse.urlencode(params)}"
        else:
            api_sort = GB_SORT_MAP.get((sort_by or "downloads").lower(), "Generic_MostDownloaded")
            params = {
                "_nPerpage": str(page_size),
                "_nPage": str(page),
                "_aFilters[Generic_Game]": str(gid),
                "_sSort": api_sort,
            }
            if cat_id:
                params["_aFilters[Generic_Category]"] = cat_id
            url = f"{GB_API_BASE}/Mod/Index?{urllib.parse.urlencode(params)}"

        data = self._get_cached_json(url)
        meta = data.get("_aMetadata") if isinstance(data, dict) else {}
        records = data.get("_aRecords") if isinstance(data, dict) else []
        total = int((meta or {}).get("_nRecordCount") or 0)
        per_page = int((meta or {}).get("_nPerpage") or page_size) or page_size
        total_pages = max(1, (total + per_page - 1) // per_page) if total else 1

        items: List[Dict[str, Any]] = []
        for rec in records or []:
            if not isinstance(rec, dict) or not rec.get("_idRow"):
                continue
            model = str(rec.get("_sModelName") or "Mod")
            if model != "Mod":
                continue
            if not show_nsfw and rec.get("_bHasContentRatings"):
                continue
            items.append(_normalize_mod_summary(rec, installed_map=installed_map))

        return {
            "total": total,
            "page": page,
            "pageSize": per_page,
            "totalPages": total_pages,
            "items": items,
        }

    def get_mod_detail(self, mod_id: int, installed_entry: Optional[dict] = None) -> Dict[str, Any]:
        """Fetch full GameBanana mod profile and downloadable file list."""
        mid = int(mod_id)
        url = f"{GB_API_BASE}/Mod/{mid}/ProfilePage"
        data = self._get_cached_json(url, ttl=120)
        if not isinstance(data, dict) or not data.get("_idRow"):
            raise ValueError(f"GameBanana mod {mid} not found")

        submitter = data.get("_aSubmitter") if isinstance(data.get("_aSubmitter"), dict) else {}
        cat = data.get("_aCategory") if isinstance(data.get("_aCategory"), dict) else {}
        raw_files = data.get("_aFiles") or []
        files: List[Dict[str, Any]] = []
        for f in raw_files:
            if not isinstance(f, dict) or not f.get("_idRow"):
                continue
            fname = str(f.get("_sFile") or "")
            low = fname.lower()
            is_zip = low.endswith(".zip")
            files.append({
                "fileId": int(f["_idRow"]),
                "filename": fname,
                "fileSize": int(f.get("_nFilesize") or 0),
                "version": str(f.get("_sVersion") or data.get("_sVersion") or ""),
                "description": str(f.get("_sDescription") or ""),
                "downloadUrl": str(f.get("_sDownloadUrl") or f"https://gamebanana.com/dl/{f['_idRow']}"),
                "downloadCount": int(f.get("_nDownloadCount") or 0),
                "dateAdded": int(f.get("_tsDateAdded") or 0),
                "isArchived": bool(f.get("_bIsArchived", False)),
                "isZip": is_zip,
                "avResult": str(f.get("_sAvResult") or ""),
            })

        return {
            "modId": mid,
            "name": str(data.get("_sName") or f"Mod {mid}"),
            "owner": str(submitter.get("_sName") or "Unknown"),
            "version": str(data.get("_sVersion") or ""),
            "description": str(data.get("_sDescription") or ""),
            "bodyText": html_to_text(data.get("_sText")),
            "icon": extract_preview_image(data.get("_aPreviewMedia")),
            "profileUrl": str(data.get("_sProfileUrl") or f"https://gamebanana.com/mods/{mid}"),
            "category": str(cat.get("_sName") or ""),
            "downloads": int(data.get("_nDownloadCount") or 0),
            "likes": int(data.get("_nLikeCount") or 0),
            "views": int(data.get("_nViewCount") or 0),
            "dateAdded": int(data.get("_tsDateAdded") or 0),
            "dateModified": int(data.get("_tsDateModified") or 0),
            "isObsolete": bool(data.get("_bIsObsolete", False)),
            "hasContentRatings": bool(data.get("_bHasContentRatings", False)),
            "files": files,
            "installed": bool(installed_entry),
            "installedFileId": installed_entry.get("fileId") if installed_entry else None,
            "installedFile": installed_entry.get("filename") if installed_entry else None,
        }

    @staticmethod
    def download_file_to_path(
        download_url: str,
        dest_path: str,
        progress_cb: Optional[Any] = None,
        cancel_event: Optional[Any] = None,
    ) -> int:
        """Stream a GameBanana submission file to disk with Range resume, retry & cancellation."""
        if not download_url or not download_url.startswith(("https://", "http://")):
            raise ValueError(f"Invalid GameBanana download URL: {download_url}")
        return http_download_file(
            download_url,
            dest_path,
            timeout=60,
            max_retries=4,
            progress_cb=progress_cb,
            cancel_event=cancel_event,
        )

    @staticmethod
    def download_file(download_url: str) -> bytes:
        """Download a GameBanana submission file (urllib follows /dl/<id> redirects automatically)."""
        if not download_url or not download_url.startswith(("https://", "http://")):
            raise ValueError(f"Invalid GameBanana download URL: {download_url}")
        return http_get_bytes(download_url, timeout=90)
