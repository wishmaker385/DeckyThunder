"""Unit tests for py_modules.thunderstore search, caching, detail, and dependency resolution."""

import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from py_modules.thunderstore import ThunderstoreClient


class TestThunderstore(unittest.TestCase):
    def _write_cache(self, ts: ThunderstoreClient, community: str, pkgs: list[dict]) -> None:
        with open(ts._cache_file(community), "w", encoding="utf-8") as f:
            json.dump(pkgs, f)

    def test_cached_only_and_include_deprecated(self):
        with tempfile.TemporaryDirectory() as tmp:
            ts = ThunderstoreClient(tmp)
            self.assertIsNone(ts.get_packages_cached_only("missing-game"))

            pkgs = [
                {
                    "full_name": "Author-ActiveMod",
                    "name": "ActiveMod",
                    "owner": "Author",
                    "is_deprecated": False,
                    "rating_score": 10,
                    "categories": ["Mods"],
                    "versions": [
                        {"version_number": "1.0.0", "downloads": 100, "description": "Active", "dependencies": [], "is_active": True},
                        {"version_number": "2.0.0", "downloads": 50, "description": "Newer", "dependencies": [], "is_active": True},
                    ],
                },
                {
                    "full_name": "Author-OldMod",
                    "name": "OldMod",
                    "owner": "Author",
                    "is_deprecated": True,
                    "rating_score": 1,
                    "categories": ["Mods"],
                    "versions": [
                        {"version_number": "0.9.0", "downloads": 5, "description": "Deprecated", "dependencies": [], "is_active": True},
                    ],
                },
            ]
            self._write_cache(ts, "mygame", pkgs)
            cached = ts.get_packages_cached_only("mygame")
            self.assertEqual(len(cached), 2)

            without_dep = ts.search_packages("mygame", include_deprecated=False)
            self.assertEqual(without_dep["total"], 1)

            with_dep = ts.search_packages("mygame", include_deprecated=True)
            self.assertEqual(with_dep["total"], 2)

            detail = ts.get_package_detail("mygame", "Author-ActiveMod", requested_version="1.0.0", installed_version="1.0.0")
            self.assertEqual(detail["selectedVersion"], "1.0.0")
            self.assertEqual(detail["latestVersion"], "2.0.0")
            self.assertTrue(detail["hasUpdate"])
            self.assertEqual(len(detail["versions"]), 2)

    def test_dependency_resolver_never_downgrades_installed(self):
        with tempfile.TemporaryDirectory() as tmp:
            ts = ThunderstoreClient(tmp)
            pkgs = [
                {
                    "full_name": "A-Lib",
                    "name": "Lib",
                    "owner": "A",
                    "versions": [
                        {"version_number": "2.0.0", "dependencies": [], "is_active": True},
                        {"version_number": "1.0.0", "dependencies": [], "is_active": True},
                    ],
                },
                {
                    "full_name": "A-App",
                    "name": "App",
                    "owner": "A",
                    "versions": [
                        {"version_number": "1.0.0", "dependencies": ["A-Lib-1.0.0"], "is_active": True},
                    ],
                },
            ]
            self._write_cache(ts, "mygame", pkgs)
            resolved, missing = ts.resolve_dependencies(
                "mygame",
                [("A-App", "1.0.0")],
                installed_versions={"A-Lib": "2.0.0"},
            )
            self.assertEqual(missing, [])
            lib_ver = next(v["version_number"] for p, v in resolved if p["full_name"] == "A-Lib")
            self.assertEqual(lib_ver, "2.0.0")


if __name__ == "__main__":
    unittest.main()
