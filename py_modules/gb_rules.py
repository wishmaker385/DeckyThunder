"""Data-driven GameBanana archive routing rules loader and matcher."""

import json
import os
from typing import Any, Dict, List, Optional, Tuple

_DEFAULT_RULES_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "gamebanana_rules.json"
)


def _normalize_exts(values: Any) -> Tuple[str, ...]:
    out: List[str] = []
    for v in values or []:
        s = str(v or "").strip().lower()
        if not s:
            continue
        if not s.startswith("."):
            s = "." + s
        out.append(s)
    return tuple(out)


def _validate_rule(raw: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(raw, dict):
        return None
    rid = str(raw.get("id") or "").strip()
    target_dir = str(raw.get("targetDir") or "").replace("\\", "/").strip("/")
    match_exts = _normalize_exts(raw.get("matchExtensions"))
    if not rid or not target_dir or not match_exts:
        return None
    # Prevent path traversal inside rule definitions
    if any(seg in ("", ".", "..") for seg in target_dir.split("/")):
        return None
    return {
        "id": rid,
        "label": str(raw.get("label") or rid),
        "communities": [str(c).strip().lower() for c in (raw.get("communities") or []) if str(c).strip()],
        "loaders": [str(l).strip().lower() for l in (raw.get("loaders") or []) if str(l).strip()],
        "matchExtensions": list(match_exts),
        "includeSiblingExtensions": list(_normalize_exts(raw.get("includeSiblingExtensions"))),
        "excludeFilenames": [str(f).strip().lower() for f in (raw.get("excludeFilenames") or []) if str(f).strip()],
        "targetDir": target_dir,
        "toggleMode": str(raw.get("toggleMode") or "old").strip().lower(),
        "excludeFromExportExtensions": list(_normalize_exts(raw.get("excludeFromExportExtensions"))),
        "preserveConfig": bool(raw.get("preserveConfig", False)),
        "notes": str(raw.get("notes") or ""),
    }


def _load_rules_file(path: Optional[str]) -> List[Dict[str, Any]]:
    if not path or not os.path.isfile(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return []
    raw_rules = data.get("rules") if isinstance(data, dict) else (data if isinstance(data, list) else [])
    out: List[Dict[str, Any]] = []
    for item in raw_rules or []:
        r = _validate_rule(item)
        if r:
            out.append(r)
    return out


class GameBananaRuleRegistry:
    """Loads bundled data/gamebanana_rules.json plus optional user gamebanana_rules.local.json overrides."""

    def __init__(
        self,
        bundled_path: Optional[str] = None,
        local_override_path: Optional[str] = None,
    ) -> None:
        self.bundled_path = bundled_path or _DEFAULT_RULES_PATH
        self.local_override_path = local_override_path
        self._rules: List[Dict[str, Any]] = []
        self._mtimes: Tuple[float, float] = (-1.0, -1.0)
        self.reload()

    def _current_mtimes(self) -> Tuple[float, float]:
        b = os.path.getmtime(self.bundled_path) if (self.bundled_path and os.path.isfile(self.bundled_path)) else 0.0
        l = (
            os.path.getmtime(self.local_override_path)
            if (self.local_override_path and os.path.isfile(self.local_override_path))
            else 0.0
        )
        return (b, l)

    def reload(self) -> None:
        local_rules = _load_rules_file(self.local_override_path)
        bundled_rules = _load_rules_file(self.bundled_path)
        # Local override rules come first and replace bundled rules with the same id.
        merged: List[Dict[str, Any]] = []
        seen_ids = set()
        for r in local_rules:
            if r["id"] not in seen_ids:
                seen_ids.add(r["id"])
                tagged = dict(r)
                tagged["source"] = "local"
                merged.append(tagged)
        for r in bundled_rules:
            if r["id"] not in seen_ids:
                seen_ids.add(r["id"])
                tagged = dict(r)
                tagged["source"] = "bundled"
                merged.append(tagged)
        self._rules = merged
        self._mtimes = self._current_mtimes()

    def list_rules(self) -> List[Dict[str, Any]]:
        if self._current_mtimes() != self._mtimes:
            self.reload()
        return [dict(r) for r in self._rules]

    def get_export_excluded_extensions(self) -> Tuple[str, ...]:
        exts = set()
        for r in self.list_rules():
            for e in r.get("excludeFromExportExtensions") or []:
                exts.add(e)
        return tuple(sorted(exts))

    def match_archive_files(
        self, rel_files: List[str], community: str, loader: str
    ) -> Optional[Dict[str, Any]]:
        """Return the first matching routing rule for rel_files in (community, loader), or None."""
        comm_low = (community or "").strip().lower()
        ldr_low = (loader or "").strip().lower()
        low_files = [f.replace("\\", "/").lower() for f in rel_files]

        for rule in self.list_rules():
            comms = rule.get("communities") or []
            if comms and comm_low not in comms:
                continue
            ldrs = rule.get("loaders") or []
            if ldrs and ldr_low not in ldrs:
                continue
            match_exts = tuple(rule.get("matchExtensions") or ())
            excl = set(rule.get("excludeFilenames") or ())
            if any(
                os.path.basename(lf) not in excl and lf.endswith(match_exts)
                for lf in low_files
            ):
                return rule
        return None

    @staticmethod
    def select_rule_files(src_root: str, rule: Dict[str, Any]) -> List[str]:
        """Return absolute paths inside src_root matching rule's primary + sibling extensions."""
        match_exts = tuple(rule.get("matchExtensions") or ())
        sib_exts = tuple(rule.get("includeSiblingExtensions") or ())
        excl = set(rule.get("excludeFilenames") or ())

        primary: List[str] = []
        siblings_by_key: Dict[Tuple[str, str], str] = {}

        for root, _, files in os.walk(src_root):
            for fn in files:
                low = fn.lower()
                if low in excl:
                    continue
                full = os.path.join(root, fn)
                if match_exts and low.endswith(match_exts):
                    primary.append(full)
                elif sib_exts and low.endswith(sib_exts):
                    stem = os.path.splitext(low)[0]
                    siblings_by_key[(root, stem)] = full

        selected: List[str] = []
        seen = set()
        for path in primary:
            if path not in seen:
                seen.add(path)
                selected.append(path)
            if sib_exts:
                stem = os.path.splitext(os.path.basename(path).lower())[0]
                sib = siblings_by_key.get((os.path.dirname(path), stem))
                if sib and sib not in seen:
                    seen.add(sib)
                    selected.append(sib)
        return selected
