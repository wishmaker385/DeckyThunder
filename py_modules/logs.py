"""Loader log discovery and tail/filter reader for Game Mode troubleshooting."""

import os
import re
from typing import Any, Dict, List, Optional

_ERROR_RE = re.compile(r"(\[\s*(error|fatal)\b|\bexception\b|\btraceback\b|\bcritical\b|\bsegfault\b)", re.IGNORECASE)
_WARN_RE = re.compile(r"(\[\s*(warn|warning)\b|\bwarning:)", re.IGNORECASE)


def _is_within(path: str, allowed_roots: List[str]) -> bool:
    real = os.path.realpath(path)
    for root in allowed_roots:
        if not root:
            continue
        rabs = os.path.realpath(root)
        if real == rabs or real.startswith(rabs + os.sep):
            return True
    return False


def list_loader_logs(
    profile_dir: str,
    game_dir: Optional[str],
    loader: str,
) -> List[Dict[str, Any]]:
    """Return available modloader log files sorted by most recently modified."""
    ldr = (loader or "bepinex").lower()
    candidates: List[tuple[str, str]] = []

    def _add(label: str, path: Optional[str]) -> None:
        if path and os.path.isfile(path):
            candidates.append((label, path))

    if ldr in ("bepinex", "bepinex-il2cpp"):
        _add("BepInEx LogOutput.log", os.path.join(profile_dir, "BepInEx", "LogOutput.log"))
        _add("BepInEx ErrorLog.log", os.path.join(profile_dir, "BepInEx", "ErrorLog.log"))
        if game_dir:
            _add("Game Dir LogOutput.log", os.path.join(game_dir, "BepInEx", "LogOutput.log"))
            _add("Doorstop preloader log", os.path.join(game_dir, "preloader.log"))
    elif ldr in ("melonloader", "recursive-melonloader"):
        _add("MelonLoader Latest.log", os.path.join(profile_dir, "MelonLoader", "Latest.log"))
        logs_dir = os.path.join(profile_dir, "MelonLoader", "Logs")
        if os.path.isdir(logs_dir):
            for fn in sorted(os.listdir(logs_dir), reverse=True)[:5]:
                if fn.lower().endswith(".log"):
                    _add(f"MelonLoader/{fn}", os.path.join(logs_dir, fn))
        if game_dir:
            _add("Game Dir MelonLoader Latest.log", os.path.join(game_dir, "MelonLoader", "Latest.log"))
    elif ldr == "shimloader":
        _add("UE4SS.log (Profile)", os.path.join(profile_dir, "UE4SS", "UE4SS.log"))
        if game_dir:
            _add("UE4SS.log (Game Dir)", os.path.join(game_dir, "UE4SS.log"))
            _add("UE4SS.log (Game UE4SS/)", os.path.join(game_dir, "ue4ss", "UE4SS.log"))
    elif ldr == "lovely":
        for label_prefix, root in (("Profile", os.path.join(profile_dir, "mods", "lovely", "log")),
                                   ("Game Dir", os.path.join(game_dir, "mods", "lovely", "log") if game_dir else None)):
            if root and os.path.isdir(root):
                for fn in sorted(os.listdir(root), reverse=True)[:5]:
                    if fn.lower().endswith(".log"):
                        _add(f"Lovely ({label_prefix}): {fn}", os.path.join(root, fn))
    elif ldr == "return-of-modding":
        _add("ReturnOfModding LogOutput.log", os.path.join(profile_dir, "ReturnOfModding", "LogOutput.log"))
        if game_dir:
            _add("Game Dir ReturnOfModding LogOutput.log", os.path.join(game_dir, "ReturnOfModding", "LogOutput.log"))

    # Deduplicate by real path
    seen = set()
    items: List[Dict[str, Any]] = []
    for label, path in candidates:
        real = os.path.realpath(path)
        if real in seen:
            continue
        seen.add(real)
        try:
            st = os.stat(real)
        except OSError:
            continue
        items.append({
            "label": label,
            "path": real,
            "sizeBytes": st.st_size,
            "mtime": st.st_mtime,
        })

    items.sort(key=lambda x: x["mtime"], reverse=True)
    return items


def read_loader_log(
    log_path: str,
    allowed_roots: List[str],
    max_lines: int = 300,
    level_filter: str = "all",
) -> Dict[str, Any]:
    """Read tail of log_path safely (only within allowed_roots) and filter by severity."""
    if not log_path or not _is_within(log_path, allowed_roots):
        raise ValueError("Log path is outside allowed profile/game directories")
    if not os.path.isfile(log_path):
        raise ValueError("Log file does not exist")

    max_lines = max(20, min(int(max_lines or 300), 1500))
    # Read up to last 512 KB for snappy performance on large logs
    max_tail_bytes = 512 * 1024
    size = os.path.getsize(log_path)
    with open(log_path, "rb") as f:
        truncated = size > max_tail_bytes
        if truncated:
            f.seek(size - max_tail_bytes)
        raw = f.read()

    text = raw.decode("utf-8", errors="replace")
    all_lines = text.splitlines()
    if truncated and all_lines:
        all_lines = all_lines[1:]  # Drop partial first line

    error_count = sum(1 for ln in all_lines if _ERROR_RE.search(ln))
    warn_count = sum(1 for ln in all_lines if _WARN_RE.search(ln))

    filt = (level_filter or "all").lower()
    if filt == "error":
        filtered = [ln for ln in all_lines if _ERROR_RE.search(ln)]
    elif filt == "warn":
        filtered = [ln for ln in all_lines if _ERROR_RE.search(ln) or _WARN_RE.search(ln)]
    else:
        filtered = all_lines

    tail = filtered[-max_lines:]
    return {
        "path": os.path.realpath(log_path),
        "sizeBytes": size,
        "truncated": truncated or len(filtered) > max_lines,
        "totalMatchedLines": len(filtered),
        "errorCount": error_count,
        "warnCount": warn_count,
        "content": "\n".join(tail),
    }
