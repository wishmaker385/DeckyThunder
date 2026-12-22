"""Unit tests for py_modules.utils."""

import os
import sys
import tempfile
import unittest
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from py_modules.utils import (
    _fallback_yaml_dump,
    _fallback_yaml_load,
    dir_size_bytes,
    dump_vdf,
    get_plugin_version,
    parse_package_string,
    parse_semver,
    parse_vdf,
    safe_extract_zip,
    safe_join,
    sanitize_profile_name,
)


class TestUtils(unittest.TestCase):
    def test_plugin_version_reads_package_json(self):
        import json
        with open(os.path.join(ROOT, "package.json"), "r", encoding="utf-8") as f:
            expected = json.load(f)["version"]
        self.assertEqual(get_plugin_version(), expected)

    def test_parse_semver(self):
        self.assertEqual(parse_semver("5.4.2305"), (5, 4, 2305))
        self.assertEqual(parse_semver("v1.2.3"), (1, 2, 3))
        self.assertEqual(parse_semver("invalid"), (0, 0, 0))
        self.assertGreater(parse_semver("2.0.0"), parse_semver("1.9.9"))

    def test_parse_package_string(self):
        self.assertEqual(parse_package_string("BepInEx-BepInExPack-5.4.2305"), ("BepInEx-BepInExPack", "5.4.2305"))
        self.assertEqual(parse_package_string("Author-My-Mod-1.0.2"), ("Author-My-Mod", "1.0.2"))
        self.assertEqual(parse_package_string("Author-NoVersion"), ("Author-NoVersion", None))

    def test_safe_join_blocks_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            ok = safe_join(tmp, "a", "b.txt")
            self.assertTrue(ok.startswith(os.path.abspath(tmp)))
            with self.assertRaises(ValueError):
                safe_join(tmp, "..", "outside.txt")

    def test_sanitize_profile_name(self):
        self.assertEqual(sanitize_profile_name("  Co-op Pack  "), "Co-op Pack")
        for bad in ("", "..", ".", "a/b", "a\\b"):
            with self.assertRaises(ValueError):
                sanitize_profile_name(bad)

    def test_yaml_fallback_roundtrip(self):
        data = [
            {
                "manifestVersion": 1,
                "name": "BepInEx-BepInExPack",
                "displayName": "BepInExPack",
                "description": "Contains: colon # and quotes \"hi\"",
                "gameVersion": "0",
                "dependencies": ["Author-Lib-1.0.0"],
                "loaders": [],
                "versionNumber": {"major": 5, "minor": 4, "patch": 2305},
                "enabled": True,
            }
        ]
        dumped = _fallback_yaml_dump(data)
        loaded = _fallback_yaml_load(dumped)
        self.assertEqual(loaded, data)

    def test_vdf_roundtrip(self):
        src = {
            "UserLocalConfigStore": {
                "Software": {
                    "Valve": {
                        "Steam": {
                            "apps": {
                                "1966720": {
                                    "LaunchOptions": 'WINEDLLOVERRIDES="winhttp=n,b" %command% --r2profile "Default"'
                                }
                            }
                        }
                    }
                }
            }
        }
        text = dump_vdf(src)
        parsed = parse_vdf(text)
        self.assertEqual(parsed, src)

    def test_safe_extract_zip_blocks_zip_slip(self):
        with tempfile.TemporaryDirectory() as tmp:
            import io
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("../escape.txt", "boom")
            buf.seek(0)
            with zipfile.ZipFile(buf, "r") as zf:
                with self.assertRaises(ValueError):
                    safe_extract_zip(zf, tmp)

    def test_dir_size_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = os.path.join(tmp, "file.bin")
            with open(p, "wb") as f:
                f.write(b"x" * 1234)
            self.assertEqual(dir_size_bytes(tmp), 1234)
            self.assertEqual(dir_size_bytes(os.path.join(tmp, "missing")), 0)


if __name__ == "__main__":
    unittest.main()
