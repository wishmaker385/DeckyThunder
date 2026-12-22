"""Loader-aware mod config discovery, BepInEx .cfg structured parser, and comment-preserving writer."""

import os
import re
from typing import Any, Dict, List, Optional, Tuple

from .utils import atomic_write_text, safe_join

CONFIG_EXTENSIONS = (".cfg", ".ini", ".toml", ".json", ".yml", ".yaml", ".txt")
MAX_CONFIG_FILE_BYTES = 1_048_576  # 1 MB safety limit for Game Mode editing

_SECTION_RE = re.compile(r"^\s*\[([^\]]+)\]\s*$")
_KV_RE = re.compile(r"^([^=]+?)=(.*)$")
_ACCEPTABLE_RANGE_RE = re.compile(
    r"^\s*From\s+([-+]?\d+(?:\.\d+)?)\s+to\s+([-+]?\d+(?:\.\d+)?)\s*$", re.IGNORECASE
)


def get_config_roots(profile_dir: str, loader: str) -> List[str]:
    """Return candidate config root directories inside profile_dir for the active loader."""
    ldr = (loader or "bepinex").lower()
    if ldr in ("bepinex", "bepinex-il2cpp"):
        rel_dirs = ["BepInEx/config"]
    elif ldr in ("melonloader", "recursive-melonloader"):
        rel_dirs = ["UserData"]
    elif ldr == "shimloader":
        rel_dirs = ["shimloader/cfg"]
    elif ldr == "return-of-modding":
        rel_dirs = ["ReturnOfModding/config"]
    elif ldr == "lovely":
        rel_dirs = ["mods"]
    else:
        rel_dirs = ["BepInEx/config"]
    return [safe_join(profile_dir, r) for r in rel_dirs]


def list_config_files(profile_dir: str, loader: str) -> List[Dict[str, Any]]:
    """List editable configuration files under loader-appropriate config folders."""
    base_abs = os.path.abspath(profile_dir)
    found: List[Dict[str, Any]] = []
    seen = set()
    ldr = (loader or "bepinex").lower()

    for root_dir in get_config_roots(profile_dir, loader):
        if not os.path.isdir(root_dir):
            continue
        for dirpath, dirnames, filenames in os.walk(root_dir):
            # Prune Lovely runtime dir and hidden folders
            dirnames[:] = [
                d for d in sorted(dirnames)
                if not d.startswith(".") and not (ldr == "lovely" and d.lower() == "lovely")
            ]
            for fname in sorted(filenames):
                low = fname.lower()
                if low in ("manifest.json", "readme.md", "changelog.md", "license.txt", ".lovelyignore"):
                    continue
                if not low.endswith(CONFIG_EXTENSIONS):
                    continue
                full = os.path.join(dirpath, fname)
                real = os.path.realpath(full)
                if real in seen:
                    continue
                seen.add(real)
                rel = os.path.relpath(full, base_abs).replace("\\", "/")
                ext = os.path.splitext(low)[1]
                try:
                    st = os.stat(full)
                    size = st.st_size
                    mtime = st.st_mtime
                except OSError:
                    continue
                found.append({
                    "relPath": rel,
                    "name": os.path.relpath(full, root_dir).replace("\\", "/"),
                    "ext": ext,
                    "format": "bepinex_cfg" if ext == ".cfg" else "raw",
                    "sizeBytes": size,
                    "mtime": mtime,
                    "editable": size <= MAX_CONFIG_FILE_BYTES,
                })

    found.sort(key=lambda item: item["name"].lower())
    return found


def _infer_cfg_control(
    setting_type: str,
    value: str,
    default_value: str,
    acceptable_values: str,
    acceptable_range: str,
) -> Tuple[str, List[str], Optional[float], Optional[float]]:
    t_low = (setting_type or "").lower()
    if t_low in ("boolean", "bool") or (
        not setting_type and value.strip().lower() in ("true", "false") and default_value.strip().lower() in ("true", "false")
    ):
        return "bool", ["true", "false"], None, None

    if acceptable_values:
        opts = [o.strip() for o in acceptable_values.split(",") if o.strip()]
        if opts:
            return "enum", opts, None, None

    if acceptable_range:
        m = _ACCEPTABLE_RANGE_RE.match(acceptable_range)
        if m:
            try:
                return "number", [], float(m.group(1)), float(m.group(2))
            except ValueError:
                pass

    if t_low in ("int32", "int64", "int", "uint32", "single", "float", "double", "decimal", "byte", "short"):
        return "number", [], None, None

    return "string", [], None, None


def parse_bepinex_cfg(text: str) -> List[Dict[str, Any]]:
    """Parse a BepInEx .cfg file into structured sections & settings."""
    sections: List[Dict[str, Any]] = []
    current_section: Optional[Dict[str, Any]] = None
    section_map: Dict[str, Dict[str, Any]] = {}

    desc_lines: List[str] = []
    setting_type = ""
    default_value = ""
    acceptable_values = ""
    acceptable_range = ""

    def _reset_meta() -> None:
        nonlocal desc_lines, setting_type, default_value, acceptable_values, acceptable_range
        desc_lines = []
        setting_type = ""
        default_value = ""
        acceptable_values = ""
        acceptable_range = ""

    for raw_line in (text or "").splitlines():
        stripped = raw_line.strip()
        if not stripped:
            continue

        sec_match = _SECTION_RE.match(raw_line)
        if sec_match:
            sec_name = sec_match.group(1).strip()
            if sec_name not in section_map:
                sec_obj: Dict[str, Any] = {"name": sec_name, "entries": []}
                section_map[sec_name] = sec_obj
                sections.append(sec_obj)
            current_section = section_map[sec_name]
            _reset_meta()
            continue

        if stripped.startswith("##"):
            desc_lines.append(stripped.lstrip("#").strip())
            continue

        if stripped.startswith("#"):
            body = stripped.lstrip("#").strip()
            low = body.lower()
            if low.startswith("setting type:"):
                setting_type = body.split(":", 1)[1].strip()
            elif low.startswith("default value:"):
                default_value = body.split(":", 1)[1].strip()
            elif low.startswith("acceptable values:"):
                acceptable_values = body.split(":", 1)[1].strip()
            elif low.startswith("acceptable value range:"):
                acceptable_range = body.split(":", 1)[1].strip()
            continue

        kv_match = _KV_RE.match(raw_line)
        if kv_match:
            key = kv_match.group(1).strip()
            val = kv_match.group(2).strip()
            if current_section is None:
                sec_obj = {"name": "General", "entries": []}
                section_map["General"] = sec_obj
                sections.append(sec_obj)
                current_section = sec_obj

            ctrl_type, options, min_v, max_v = _infer_cfg_control(
                setting_type, val, default_value, acceptable_values, acceptable_range
            )
            current_section["entries"].append({
                "key": key,
                "value": val,
                "settingType": setting_type,
                "defaultValue": default_value,
                "description": " ".join(desc_lines).strip(),
                "controlType": ctrl_type,
                "options": options,
                "min": min_v,
                "max": max_v,
                "acceptableRange": acceptable_range,
            })
            _reset_meta()

    return sections


def update_bepinex_cfg(text: str, updates: List[Dict[str, str]]) -> str:
    """Apply [(section, key, value)] updates to BepInEx .cfg text while preserving comments & formatting."""
    wanted: Dict[Tuple[str, str], str] = {}
    for item in updates or []:
        sec = str(item.get("section") or "").strip()
        key = str(item.get("key") or "").strip()
        val = str(item.get("value") if item.get("value") is not None else "")
        if sec and key:
            wanted[(sec, key)] = val

    if not wanted:
        return text

    eol = "\r\n" if "\r\n" in (text or "") else "\n"
    trailing_nl = (text or "").endswith("\n")
    lines = (text or "").splitlines()
    out: List[str] = []
    cur_sec = "General"
    applied = set()

    for line in lines:
        sec_m = _SECTION_RE.match(line)
        if sec_m:
            cur_sec = sec_m.group(1).strip()
            out.append(line)
            continue
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            out.append(line)
            continue
        kv_m = _KV_RE.match(line)
        if kv_m:
            raw_key = kv_m.group(1)
            key = raw_key.strip()
            pair = (cur_sec, key)
            if pair in wanted:
                out.append(f"{key} = {wanted[pair]}")
                applied.add(pair)
                continue
        out.append(line)

    result = eol.join(out)
    if trailing_nl:
        result += eol
    return result


def read_config_file(profile_dir: str, rel_path: str) -> Dict[str, Any]:
    """Read a config file safely and return raw content plus parsed BepInEx sections for .cfg files."""
    clean_rel = (rel_path or "").replace("\\", "/").lstrip("/")
    if not clean_rel:
        raise ValueError("Empty config path")
    target = safe_join(profile_dir, clean_rel)
    if not os.path.isfile(target):
        raise ValueError(f"Config file not found: {clean_rel}")
    size = os.path.getsize(target)
    if size > MAX_CONFIG_FILE_BYTES:
        raise ValueError(f"Config file is too large to edit in Game Mode ({size} bytes > 1 MB limit)")

    with open(target, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()

    ext = os.path.splitext(clean_rel.lower())[1]
    sections = parse_bepinex_cfg(text) if ext == ".cfg" else []
    return {
        "relPath": clean_rel,
        "format": "bepinex_cfg" if (ext == ".cfg" and sections) else "raw",
        "sizeBytes": size,
        "content": text,
        "sections": sections,
    }


def save_config_file(
    profile_dir: str,
    rel_path: str,
    content: Optional[str] = None,
    cfg_updates: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """Atomically save either structured BepInEx .cfg updates or raw text content."""
    clean_rel = (rel_path or "").replace("\\", "/").lstrip("/")
    if not clean_rel:
        raise ValueError("Empty config path")
    target = safe_join(profile_dir, clean_rel)
    if not os.path.isfile(target):
        raise ValueError(f"Config file not found: {clean_rel}")

    if cfg_updates is not None:
        with open(target, "r", encoding="utf-8", errors="replace") as f:
            existing = f.read()
        new_text = update_bepinex_cfg(existing, cfg_updates)
    elif content is not None:
        new_text = str(content)
    else:
        raise ValueError("No content or cfg_updates provided")

    atomic_write_text(target, new_text)
    return {
        "ok": True,
        "relPath": clean_rel,
        "sizeBytes": len(new_text.encode("utf-8")),
    }
