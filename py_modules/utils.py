"""Shared utilities for filesystem safety, ownership, HTTP, YAML, VDF parsing, and semver."""

import json
import os
import re
import ssl
import tempfile
import urllib.error
import urllib.request
import zipfile
from typing import Any, Dict, List, Optional, Tuple

try:
    import pwd
except ImportError:  # Windows dev/test environment
    pwd = None  # type: ignore[assignment]


def get_plugin_version() -> str:
    """Read plugin version from package.json, falling back to '0.4.0'."""
    try:
        pkg_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "package.json")
        if os.path.isfile(pkg_path):
            with open(pkg_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            ver = str(data.get("version") or "").strip()
            if ver:
                return ver
    except Exception:
        pass
    return "0.4.0"


PLUGIN_USER_AGENT = f"DeckyThunder/{get_plugin_version()} (Linux; SteamOS)"


class HTTPErrorStatus(RuntimeError):
    """HTTP error carrying status code."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def _ssl_context() -> ssl.SSLContext:
    for cafile in (
        "/etc/pki/tls/certs/ca-bundle.crt",
        "/etc/ssl/certs/ca-certificates.crt",
        "/etc/ssl/cert.pem",
    ):
        if os.path.isfile(cafile):
            return ssl.create_default_context(cafile=cafile)
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def http_get_bytes(url: str, timeout: int = 30) -> bytes:
    """Fetch raw bytes over HTTPS/HTTP using stdlib urllib."""
    req = urllib.request.Request(
        url,
        headers={"User-Agent": PLUGIN_USER_AGENT},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        raise HTTPErrorStatus(e.code, f"HTTP {e.code} fetching {url}: {e.reason}") from e


class DownloadCancelled(RuntimeError):
    """Raised when a download is cancelled cooperatively."""


def http_download_file(
    url: str,
    dest_path: str,
    timeout: int = 60,
    max_retries: int = 4,
    chunk_size: int = 262144,
    progress_cb: Any = None,
    cancel_event: Any = None,
) -> int:
    """Stream a URL to dest_path with HTTP Range resume, Retry-After backoff, and cancellation.

    Returns total bytes written.
    """
    import http.client
    import random
    import time

    ctx = _ssl_context()
    parent = os.path.dirname(os.path.abspath(dest_path))
    if parent:
        os.makedirs(parent, exist_ok=True)

    downloaded = 0
    total_size = 0
    last_err: Optional[Exception] = None

    def _check_cancel() -> None:
        if cancel_event is not None and cancel_event.is_set():
            raise DownloadCancelled("Download cancelled")

    for attempt in range(max_retries + 1):
        _check_cancel()
        headers = {"User-Agent": PLUGIN_USER_AGENT}
        mode = "wb"
        if downloaded > 0:
            headers["Range"] = f"bytes={downloaded}-"
            mode = "ab"

        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                status = getattr(resp, "status", resp.getcode())
                if downloaded > 0 and status == 200:
                    # Server ignored Range header; restart cleanly from byte 0
                    downloaded = 0
                    mode = "wb"

                cl = resp.headers.get("Content-Length")
                if cl and cl.isdigit():
                    cl_val = int(cl)
                    total_size = downloaded + cl_val if status == 206 else cl_val
                cr = resp.headers.get("Content-Range")
                if cr and "/" in cr:
                    tail = cr.rsplit("/", 1)[1].strip()
                    if tail.isdigit():
                        total_size = int(tail)

                with open(dest_path, mode) as out:
                    while True:
                        _check_cancel()
                        chunk = resp.read(chunk_size)
                        if not chunk:
                            break
                        out.write(chunk)
                        downloaded += len(chunk)
                        if progress_cb:
                            progress_cb(downloaded, total_size)

            if total_size > 0 and downloaded < total_size:
                raise http.client.IncompleteRead(b"", total_size - downloaded)
            return downloaded
        except DownloadCancelled:
            raise
        except urllib.error.HTTPError as e:
            if e.code == 416 and total_size > 0 and downloaded >= total_size:
                return downloaded
            if e.code in (429, 500, 502, 503, 504) and attempt < max_retries:
                last_err = e
                delay = min(30.0, (2.0 ** attempt) + random.uniform(0.2, 1.0))
                retry_after = e.headers.get("Retry-After") if e.headers else None
                if retry_after and retry_after.strip().isdigit():
                    delay = min(60.0, max(1.0, float(retry_after.strip())))
                # Sleep in small chunks so cancel remains responsive
                waited = 0.0
                while waited < delay:
                    _check_cancel()
                    step = min(0.25, delay - waited)
                    time.sleep(step)
                    waited += step
                continue
            raise HTTPErrorStatus(e.code, f"HTTP {e.code} downloading {url}: {e.reason}") from e
        except (http.client.IncompleteRead, http.client.HTTPException, urllib.error.URLError, TimeoutError, OSError) as e:
            last_err = e
            if attempt < max_retries:
                delay = min(20.0, (1.5 * (attempt + 1)) + random.uniform(0.1, 0.6))
                waited = 0.0
                while waited < delay:
                    _check_cancel()
                    step = min(0.25, delay - waited)
                    time.sleep(step)
                    waited += step
                continue
            break

    raise RuntimeError(
        f"Download interrupted after {downloaded / (1024 * 1024):.1f} MB"
        + (f" of {total_size / (1024 * 1024):.1f} MB" if total_size else "")
        + f": {last_err}"
    )


def http_get_json(url: str, timeout: int = 25) -> Any:
    return json.loads(http_get_bytes(url, timeout=timeout).decode("utf-8"))


def http_post_bytes_json(
    url: str, data: bytes, content_type: str = "application/octet-stream", timeout: int = 30
) -> Any:
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={
            "Content-Type": content_type,
            "User-Agent": PLUGIN_USER_AGENT,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise HTTPErrorStatus(e.code, f"HTTP {e.code} posting {url}: {e.reason}") from e


def _yaml_escape_scalar(val: Any) -> str:
    if val is None:
        return "null"
    if isinstance(val, bool):
        return "true" if val else "false"
    if isinstance(val, (int, float)):
        return str(val)
    s = str(val)
    if s == "":
        return "''"
    # Quote strings cleanly as JSON double-quoted scalars (valid YAML 1.2) whenever special chars appear.
    needs_quote = (
        s.lower() in ("true", "false", "null", "yes", "no", "on", "off")
        or re.match(r"^[-+]?\d+(\.\d+)?$", s) is not None
        or any(c in s for c in ":#{}[]&*!|>'\"%@`\n\r\t")
        or s[0] in "-? "
        or s[-1] == " "
    )
    return json.dumps(s, ensure_ascii=False) if needs_quote else s


def _fallback_yaml_dump(obj: Any, indent: int = 0) -> str:
    pad = "  " * indent
    if isinstance(obj, list):
        if not obj:
            return f"{pad}[]"
        lines: List[str] = []
        for item in obj:
            if isinstance(item, dict) and item:
                first = True
                for k, v in item.items():
                    prefix = f"{pad}- " if first else f"{pad}  "
                    first = False
                    if isinstance(v, (dict, list)) and v:
                        lines.append(f"{prefix}{k}:")
                        lines.append(_fallback_yaml_dump(v, indent + 2))
                    else:
                        inline = "[]" if isinstance(v, list) else ("{}" if isinstance(v, dict) else _yaml_escape_scalar(v))
                        lines.append(f"{prefix}{k}: {inline}")
            elif isinstance(item, list) and item:
                lines.append(f"{pad}-")
                lines.append(_fallback_yaml_dump(item, indent + 1))
            else:
                inline = "[]" if isinstance(item, list) else ("{}" if isinstance(item, dict) else _yaml_escape_scalar(item))
                lines.append(f"{pad}- {inline}")
        return "\n".join(lines) + ("\n" if indent == 0 else "")
    if isinstance(obj, dict):
        if not obj:
            return f"{pad}{{}}"
        lines = []
        for k, v in obj.items():
            if isinstance(v, (dict, list)) and v:
                lines.append(f"{pad}{k}:")
                lines.append(_fallback_yaml_dump(v, indent + 1))
            else:
                inline = "[]" if isinstance(v, list) else ("{}" if isinstance(v, dict) else _yaml_escape_scalar(v))
                lines.append(f"{pad}{k}: {inline}")
        return "\n".join(lines) + ("\n" if indent == 0 else "")
    return _yaml_escape_scalar(obj) + ("\n" if indent == 0 else "")


def _parse_yaml_scalar(s: str) -> Any:
    s = s.strip()
    if s == "" or s in ("null", "~"):
        return None
    if s == "true":
        return True
    if s == "false":
        return False
    if s == "[]":
        return []
    if s == "{}":
        return {}
    if s.startswith('"') and s.endswith('"'):
        try:
            return json.loads(s)
        except Exception:
            return s[1:-1]
    if s.startswith("'") and s.endswith("'"):
        return s[1:-1].replace("''", "'")
    if re.match(r"^-?\d+$", s):
        return int(s)
    if re.match(r"^-?\d+\.\d+$", s):
        return float(s)
    return s


def _strip_yaml_comment(line: str) -> str:
    in_sq = False
    in_dq = False
    esc = False
    for idx, ch in enumerate(line):
        if esc:
            esc = False
            continue
        if ch == "\\" and in_dq:
            esc = True
            continue
        if ch == "'" and not in_dq:
            in_sq = not in_sq
        elif ch == '"' and not in_sq:
            in_dq = not in_dq
        elif ch == "#" and not in_sq and not in_dq and (idx == 0 or line[idx - 1].isspace()):
            return line[:idx]
    return line


def _fallback_yaml_load(text: str) -> Any:
    stripped = (text or "").strip()
    if not stripped:
        return None
    if stripped.startswith("[") or stripped.startswith("{"):
        try:
            return json.loads(stripped)
        except Exception:
            pass

    raw_lines = []
    for raw in text.splitlines():
        cleaned = _strip_yaml_comment(raw).rstrip()
        if not cleaned.strip() or cleaned.strip() == "---":
            continue
        indent = len(cleaned) - len(cleaned.lstrip(" "))
        raw_lines.append((indent, cleaned.lstrip(" ")))

    if not raw_lines:
        return None

    pos = 0
    total = len(raw_lines)

    def parse_node(min_indent: int) -> Any:
        nonlocal pos
        if pos >= total:
            return None
        ind, txt = raw_lines[pos]
        if txt.startswith("- ") or txt == "-":
            return parse_list(ind)
        if ":" in txt:
            return parse_dict(ind)
        pos += 1
        return _parse_yaml_scalar(txt)

    def parse_list(list_indent: int) -> List[Any]:
        nonlocal pos
        out: List[Any] = []
        while pos < total:
            ind, txt = raw_lines[pos]
            if ind < list_indent or not (txt.startswith("- ") or txt == "-"):
                break
            after = txt[1:].strip() if txt != "-" else ""
            pos += 1
            if after == "":
                if pos < total and raw_lines[pos][0] > ind:
                    out.append(parse_node(raw_lines[pos][0]))
                else:
                    out.append(None)
            elif ":" in after and not after.startswith(('"', "'")):
                k, _, vpart = after.partition(":")
                k = k.strip().strip("'\"")
                v_str = vpart.strip()
                item_dict: Dict[str, Any] = {}
                if v_str == "":
                    if pos < total and raw_lines[pos][0] > ind + 1:
                        item_dict[k] = parse_node(raw_lines[pos][0])
                    else:
                        item_dict[k] = None
                else:
                    item_dict[k] = _parse_yaml_scalar(v_str)
                # Parse continuation keys aligned inside this list item
                if pos < total and raw_lines[pos][0] > ind and not raw_lines[pos][1].startswith("-"):
                    rest = parse_dict(raw_lines[pos][0])
                    item_dict.update(rest)
                out.append(item_dict)
            else:
                out.append(_parse_yaml_scalar(after))
        return out

    def parse_dict(dict_indent: int) -> Dict[str, Any]:
        nonlocal pos
        out: Dict[str, Any] = {}
        while pos < total:
            ind, txt = raw_lines[pos]
            if ind < dict_indent or txt.startswith("- ") or txt == "-" or ":" not in txt:
                break
            k, _, vpart = txt.partition(":")
            k = k.strip().strip("'\"")
            v_str = vpart.strip()
            pos += 1
            if v_str == "":
                if pos < total and (
                    raw_lines[pos][0] > ind
                    or (raw_lines[pos][0] == ind and (raw_lines[pos][1].startswith("- ") or raw_lines[pos][1] == "-"))
                ):
                    out[k] = parse_node(raw_lines[pos][0])
                else:
                    out[k] = None
            elif v_str in ("|", ">", "|-", ">-"):
                block_lines: List[str] = []
                if pos < total and raw_lines[pos][0] > ind:
                    b_ind = raw_lines[pos][0]
                    while pos < total and raw_lines[pos][0] >= b_ind:
                        block_lines.append((" " * (raw_lines[pos][0] - b_ind)) + raw_lines[pos][1])
                        pos += 1
                out[k] = "\n".join(block_lines)
            else:
                out[k] = _parse_yaml_scalar(v_str)
        return out

    return parse_node(raw_lines[0][0])


def yaml_load(text: str) -> Any:
    """Parse YAML text using PyYAML when present, else pure-Python subset parser."""
    try:
        import yaml
        return yaml.safe_load(text)
    except ImportError:
        return _fallback_yaml_load(text)


def yaml_dump(obj: Any) -> str:
    """Serialize YAML using PyYAML when present, else pure-Python subset serializer."""
    try:
        import yaml
        return yaml.safe_dump(obj, sort_keys=False, allow_unicode=True)
    except ImportError:
        return _fallback_yaml_dump(obj)


def get_target_user_info() -> Tuple[str, int, int, str]:
    """Return (username, uid, gid, home_dir) for the active desktop/Steam user."""
    username = os.environ.get("DECKY_USER")
    if not username:
        try:
            import decky
            username = getattr(decky, "DECKY_USER", None)
        except Exception:
            username = None

    if username and pwd is not None:
        try:
            pw = pwd.getpwnam(username)
            return pw.pw_name, pw.pw_uid, pw.pw_gid, pw.pw_dir
        except KeyError:
            pass

    home = os.environ.get("DECKY_USER_HOME") or os.path.expanduser("~")
    if pwd is not None:
        try:
            st = os.stat(home)
            pw = pwd.getpwuid(st.st_uid)
            return pw.pw_name, pw.pw_uid, pw.pw_gid, pw.pw_dir
        except Exception:
            pass
    uid = os.getuid() if hasattr(os, "getuid") else 0
    gid = os.getgid() if hasattr(os, "getgid") else 0
    return username or "user", uid, gid, home


def chown_path(path: str, uid: int, gid: int) -> None:
    """Set uid/gid on a path when running as root, ignoring errors."""
    if not hasattr(os, "geteuid") or not hasattr(os, "chown") or os.geteuid() != 0:
        return
    try:
        os.chown(path, uid, gid)
    except OSError:
        pass


def ensure_dir(path: str, uid: Optional[int] = None, gid: Optional[int] = None) -> str:
    """Create directories recursively and assign ownership of newly created/leaf dirs."""
    if uid is None or gid is None:
        _, uid, gid, _ = get_target_user_info()

    # Walk missing ancestors so intermediate dirs also belong to the desktop user.
    norm = os.path.abspath(path)
    missing = []
    cur = norm
    while cur and cur != os.path.dirname(cur) and not os.path.exists(cur):
        missing.append(cur)
        cur = os.path.dirname(cur)
    os.makedirs(norm, exist_ok=True)
    for d in reversed(missing):
        chown_path(d, uid, gid)
    chown_path(norm, uid, gid)
    return norm


def chown_tree(root: str, uid: Optional[int] = None, gid: Optional[int] = None) -> None:
    """Recursively chown a directory tree to the target user."""
    if not hasattr(os, "geteuid") or not hasattr(os, "chown") or os.geteuid() != 0:
        return
    if uid is None or gid is None:
        _, uid, gid, _ = get_target_user_info()
    chown_path(root, uid, gid)
    for dirpath, dirnames, filenames in os.walk(root):
        for name in dirnames:
            chown_path(os.path.join(dirpath, name), uid, gid)
        for name in filenames:
            chown_path(os.path.join(dirpath, name), uid, gid)


def atomic_write_bytes(path: str, data: bytes, uid: Optional[int] = None, gid: Optional[int] = None) -> None:
    """Atomically write bytes to path and assign user ownership."""
    if uid is None or gid is None:
        _, uid, gid, _ = get_target_user_info()
    parent = os.path.dirname(os.path.abspath(path))
    ensure_dir(parent, uid, gid)
    fd, tmp_path = tempfile.mkstemp(prefix=".tmp_", dir=parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        chown_path(tmp_path, uid, gid)
        os.replace(tmp_path, path)
    finally:
        if os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def atomic_write_text(path: str, text: str, uid: Optional[int] = None, gid: Optional[int] = None) -> None:
    """Atomically write UTF-8 text to path."""
    atomic_write_bytes(path, text.encode("utf-8"), uid=uid, gid=gid)


def safe_join(base: str, *parts: str) -> str:
    """Join paths under base and raise ValueError on traversal outside base."""
    base_abs = os.path.abspath(base)
    target = os.path.abspath(os.path.join(base_abs, *parts))
    if target != base_abs and not target.startswith(base_abs + os.sep):
        raise ValueError(f"Path traversal blocked: {target}")
    return target


def sanitize_profile_name(name: str) -> str:
    """Validate and clean a profile directory name."""
    cleaned = name.strip()
    if not cleaned or cleaned in (".", "..") or "/" in cleaned or "\\" in cleaned or "\x00" in cleaned:
        raise ValueError("Invalid profile name")
    return cleaned


def dir_size_bytes(path: str) -> int:
    """Return total size in bytes of regular files under path."""
    if not path or not os.path.isdir(path):
        return 0
    total = 0
    for dirpath, _, filenames in os.walk(path):
        for fname in filenames:
            try:
                total += os.path.getsize(os.path.join(dirpath, fname))
            except OSError:
                pass
    return total


def safe_extract_zip(zf: zipfile.ZipFile, dest_dir: str, uid: Optional[int] = None, gid: Optional[int] = None) -> None:
    """Safely extract a ZipFile into dest_dir preventing path traversal, streaming large files."""
    import shutil

    if uid is None or gid is None:
        _, uid, gid, _ = get_target_user_info()
    ensure_dir(dest_dir, uid, gid)
    for info in zf.infolist():
        rel = info.filename.replace("\\", "/").lstrip("/")
        if not rel or rel.endswith("/"):
            if rel:
                ensure_dir(safe_join(dest_dir, rel.rstrip("/")), uid, gid)
            continue
        target = safe_join(dest_dir, rel)
        parent = os.path.dirname(target)
        ensure_dir(parent, uid, gid)
        fd, tmp_path = tempfile.mkstemp(prefix=".tmp_", dir=parent)
        try:
            with zf.open(info, "r") as src, os.fdopen(fd, "wb") as dst:
                shutil.copyfileobj(src, dst, length=262144)
            chown_path(tmp_path, uid, gid)
            os.replace(tmp_path, target)
        finally:
            if os.path.exists(tmp_path):
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass


def parse_semver(version_str: str) -> Tuple[int, int, int]:
    """Parse 'X.Y.Z' into a 3-int tuple."""
    m = re.match(r"^\s*v?(\d+)\.(\d+)\.(\d+)", str(version_str or "0.0.0"))
    if not m:
        return 0, 0, 0
    return int(m.group(1)), int(m.group(2)), int(m.group(3))


def parse_package_string(dep: str) -> Tuple[str, Optional[str]]:
    """Split 'Namespace-Name-1.2.3' into ('Namespace-Name', '1.2.3') or ('Namespace-Name', None)."""
    s = (dep or "").strip()
    m = re.match(r"^(.+?)-(\d+\.\d+\.\d+)$", s)
    if m:
        return m.group(1), m.group(2)
    return s, None


def _tokenize_vdf(text: str):
    """Yield tokens from Valve KeyValues text."""
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "/" and i + 1 < n and text[i + 1] == "/":
            nl = text.find("\n", i)
            i = n if nl == -1 else nl + 1
            continue
        if ch in ("{", "}"):
            yield ch
            i += 1
            continue
        if ch == '"':
            i += 1
            buf = []
            while i < n:
                c = text[i]
                if c == "\\":
                    if i + 1 < n:
                        nxt = text[i + 1]
                        if nxt == "n":
                            buf.append("\n")
                        elif nxt == "t":
                            buf.append("\t")
                        else:
                            buf.append(nxt)
                        i += 2
                        continue
                if c == '"':
                    i += 1
                    break
                buf.append(c)
                i += 1
            yield "".join(buf)
            continue
        # Unquoted token
        j = i
        while j < n and not text[j].isspace() and text[j] not in ('"', "{", "}"):
            j += 1
        yield text[i:j]
        i = j


def parse_vdf(text: str) -> Dict[str, Any]:
    """Parse Valve VDF/ACF text into a nested dict."""
    tokens = list(_tokenize_vdf(text))
    idx = 0
    total = len(tokens)

    def parse_block() -> Dict[str, Any]:
        nonlocal idx
        out: Dict[str, Any] = {}
        while idx < total:
            tok = tokens[idx]
            if tok == "}":
                idx += 1
                return out
            if tok == "{":
                idx += 1
                continue
            key = tok
            idx += 1
            if idx >= total:
                break
            nxt = tokens[idx]
            if nxt == "{":
                idx += 1
                val = parse_block()
            elif nxt == "}":
                out[key] = ""
                continue
            else:
                val = nxt
                idx += 1
            if key in out and isinstance(out[key], dict) and isinstance(val, dict):
                out[key].update(val)
            else:
                out[key] = val
        return out

    return parse_block()


def _vdf_escape(val: str) -> str:
    return (
        str(val)
        .replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\n", "\\n")
        .replace("\t", "\\t")
    )


def dump_vdf(data: Dict[str, Any], indent: int = 0) -> str:
    """Serialize a nested dict into Valve VDF/KeyValues text."""
    pad = "\t" * indent
    lines: List[str] = []
    for k, v in data.items():
        ek = _vdf_escape(str(k))
        if isinstance(v, dict):
            lines.append(f'{pad}"{ek}"')
            lines.append(f"{pad}{{")
            if v:
                lines.append(dump_vdf(v, indent + 1))
            lines.append(f"{pad}}}")
        else:
            ev = _vdf_escape("" if v is None else str(v))
            lines.append(f'{pad}"{ek}"\t\t"{ev}"')
    return "\n".join(lines) + ("\n" if indent == 0 else "")
