"""Unit tests for py_modules.installer (routing, toggling, orphans, clone/rename, r2z, storage)."""

import io
import json
import os
import sys
import tempfile
import unittest
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from py_modules.installer import ModInstaller
from py_modules.r2_store import R2Store
from py_modules.thunderstore import ThunderstoreClient


def _make_zip_bytes(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


class _FakeTSClient(ThunderstoreClient):
    def __init__(self, runtime_dir: str, packages: list[dict]) -> None:
        super().__init__(runtime_dir)
        self._packages = packages

    def get_packages(self, community: str, force_refresh: bool = False) -> list[dict]:
        return self._packages


class TestInstaller(unittest.TestCase):
    def _seed_cache(self, r2: R2Store, internal: str, full_name: str, version: str, files: dict[str, bytes]) -> str:
        cdir = r2.package_cache_dir(internal, full_name, version)
        os.makedirs(cdir, exist_ok=True)
        for rel, content in files.items():
            path = os.path.join(cdir, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(content)
        return cdir

    def test_bepinex_deploy_toggle_and_readme_icon(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            pkg_lib = {
                "full_name": "Author-Lib",
                "name": "Lib",
                "owner": "Author",
                "versions": [{"version_number": "1.0.0", "dependencies": [], "download_url": "http://invalid/lib.zip"}],
            }
            pkg_mod = {
                "full_name": "Author-CoolMod",
                "name": "CoolMod",
                "owner": "Author",
                "versions": [{"version_number": "2.0.0", "dependencies": ["Author-Lib-1.0.0"], "download_url": "http://invalid/mod.zip"}],
            }
            ts = _FakeTSClient(os.path.join(tmp, "rt"), [pkg_lib, pkg_mod])
            inst = ModInstaller(r2, ts)
            game = {"label": "testgame", "internalFolderName": "TestGame", "packageLoader": "bepinex"}

            self._seed_cache(r2, "TestGame", "Author-Lib", "1.0.0", {
                "manifest.json": json.dumps({"name": "Lib", "version_number": "1.0.0"}).encode(),
                "Lib.dll": b"dll",
            })
            self._seed_cache(r2, "TestGame", "Author-CoolMod", "2.0.0", {
                "manifest.json": json.dumps({"name": "CoolMod", "version_number": "2.0.0"}).encode(),
                "README.md": b"# CoolMod Docs",
                "icon.png": b"\x89PNG\r\n\x1a\n",
                "CoolMod.dll": b"dll",
            })

            res = inst.install_mods(game, "Default", [("Author-CoolMod", "2.0.0")])
            self.assertEqual(len(res["installed"]), 2)
            self.assertEqual(res["failed"], [])

            pdir = r2.profile_dir("TestGame", "Default")
            dll_path = os.path.join(pdir, "BepInEx", "plugins", "Author-CoolMod", "CoolMod.dll")
            self.assertTrue(os.path.isfile(dll_path))
            self.assertIn("CoolMod Docs", inst.read_mod_readme("TestGame", "Default", "Author-CoolMod", "2.0.0", "bepinex"))
            self.assertIsNotNone(inst.resolve_mod_icon_path("TestGame", "Default", "Author-CoolMod", "2.0.0", "bepinex"))

            # Toggle disable/enable
            inst.toggle_mod(game, "Default", "Author-CoolMod", False)
            self.assertTrue(os.path.isfile(dll_path + ".old"))
            inst.toggle_mod(game, "Default", "Author-CoolMod", True)
            self.assertTrue(os.path.isfile(dll_path))

            # Reverse dependency impact & orphan cleanup
            lib_impact = inst.get_uninstall_impact(game, "Default", "Author-Lib")
            self.assertEqual(lib_impact["dependents"], ["Author-CoolMod"])
            mod_impact = inst.get_uninstall_impact(game, "Default", "Author-CoolMod")
            self.assertEqual(mod_impact["removableOrphans"], ["Author-Lib"])

            rm_res = inst.uninstall_mod(game, "Default", "Author-CoolMod", remove_orphans=True)
            self.assertEqual(sorted(rm_res["removedAll"]), ["Author-CoolMod", "Author-Lib"])
            self.assertEqual(r2.read_mods("TestGame", "Default"), [])

    def test_lovely_toggle_uses_lovelyignore(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            pkg = {
                "full_name": "Dev-BalMod",
                "name": "BalMod",
                "owner": "Dev",
                "versions": [{"version_number": "1.0.0", "dependencies": [], "download_url": "http://invalid/bal.zip"}],
            }
            inst = ModInstaller(r2, _FakeTSClient(os.path.join(tmp, "rt"), [pkg]))
            game = {"label": "balatro", "internalFolderName": "Balatro", "packageLoader": "lovely"}
            self._seed_cache(r2, "Balatro", "Dev-BalMod", "1.0.0", {
                "manifest.json": b"{}",
                "main.lua": b"print('hi')",
            })
            inst.install_mods(game, "Default", [("Dev-BalMod", "1.0.0")])
            ign = os.path.join(r2.profile_dir("Balatro", "Default"), "mods", "Dev-BalMod", ".lovelyignore")
            inst.toggle_mod(game, "Default", "Dev-BalMod", False)
            self.assertTrue(os.path.isfile(ign))
            inst.toggle_mod(game, "Default", "Dev-BalMod", True)
            self.assertFalse(os.path.isfile(ign))

    def test_clone_rename_and_local_r2z_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            pkg = {
                "full_name": "Dev-MyMod",
                "name": "MyMod",
                "owner": "Dev",
                "versions": [{"version_number": "1.2.3", "dependencies": [], "download_url": "http://invalid/m.zip"}],
            }
            inst = ModInstaller(r2, _FakeTSClient(os.path.join(tmp, "rt"), [pkg]))
            game = {"label": "test", "internalFolderName": "Test", "packageLoader": "bepinex"}
            self._seed_cache(r2, "Test", "Dev-MyMod", "1.2.3", {
                "manifest.json": b"{}",
                "MyMod.dll": b"dll",
            })
            inst.install_mods(game, "Default", [("Dev-MyMod", "1.2.3")])
            cfg_dir = os.path.join(r2.profile_dir("Test", "Default"), "BepInEx", "config")
            os.makedirs(cfg_dir, exist_ok=True)
            with open(os.path.join(cfg_dir, "Dev.MyMod.cfg"), "w", encoding="utf-8") as f:
                f.write("[General]\nEnabled = true\n")

            # Add bundled noise json inside plugins dir — export must prune it
            plug_noise = os.path.join(r2.profile_dir("Test", "Default"), "BepInEx", "plugins", "Dev-MyMod", "assets.json")
            with open(plug_noise, "w", encoding="utf-8") as f:
                f.write('{"big": true}')

            inst.clone_profile(game, "Default", "Alt")
            inst.rename_profile(game, "Alt", "Renamed")
            self.assertIn("Renamed", r2.list_profiles("Test"))
            self.assertNotIn("Alt", r2.list_profiles("Test"))

            out_res = inst.export_profile_to_file(game, "Renamed", os.path.join(tmp, "out"))
            self.assertTrue(os.path.isfile(out_res["filePath"]))
            with zipfile.ZipFile(out_res["filePath"], "r") as zf:
                names = zf.namelist()
            self.assertIn("export.r2x", names)
            self.assertIn("config/Dev.MyMod.cfg", names)
            self.assertFalse(any("assets.json" in n for n in names))

            imp_res = inst.import_profile_from_file(game, out_res["filePath"], target_profile_name="Restored")
            self.assertEqual(imp_res["profileName"], "Restored")
            self.assertEqual(imp_res["failed"], [])
            self.assertTrue(
                os.path.isfile(os.path.join(r2.profile_dir("Test", "Restored"), "BepInEx", "config", "Dev.MyMod.cfg"))
            )

    def test_storage_stats_and_clean_unused_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            pkg = {
                "full_name": "Dev-Mod",
                "name": "Mod",
                "owner": "Dev",
                "versions": [{"version_number": "2.0.0", "dependencies": [], "download_url": "http://invalid/m2.zip"}],
            }
            inst = ModInstaller(r2, _FakeTSClient(os.path.join(tmp, "rt"), [pkg]))
            game = {"label": "test", "internalFolderName": "Test", "packageLoader": "bepinex"}
            self._seed_cache(r2, "Test", "Dev-Mod", "1.0.0", {"manifest.json": b"{}", "old.bin": b"a" * 500})
            self._seed_cache(r2, "Test", "Dev-Mod", "2.0.0", {"manifest.json": b"{}", "new.bin": b"b" * 300})
            inst.install_mods(game, "Default", [("Dev-Mod", "2.0.0")])

            stats = inst.get_storage_stats(game)
            self.assertEqual(stats["unusedCacheCount"], 1)
            self.assertGreaterEqual(stats["unusedCacheBytes"], 500)

            cleaned = inst.clean_unused_cache(game)
            self.assertEqual(cleaned["removedCount"], 1)
            self.assertFalse(os.path.isdir(r2.package_cache_dir("Test", "Dev-Mod", "1.0.0")))
            self.assertTrue(os.path.isdir(r2.package_cache_dir("Test", "Dev-Mod", "2.0.0")))

    def test_partial_failure_resilience(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            pkgs = [
                {
                    "full_name": "Dev-Good",
                    "name": "Good",
                    "owner": "Dev",
                    "versions": [{"version_number": "1.0.0", "dependencies": [], "download_url": "http://invalid/good.zip"}],
                },
                {
                    "full_name": "Dev-Bad",
                    "name": "Bad",
                    "owner": "Dev",
                    "versions": [{"version_number": "1.0.0", "dependencies": [], "download_url": ""}],
                },
            ]
            inst = ModInstaller(r2, _FakeTSClient(os.path.join(tmp, "rt"), pkgs))
            game = {"label": "test", "internalFolderName": "Test", "packageLoader": "bepinex"}
            self._seed_cache(r2, "Test", "Dev-Good", "1.0.0", {"manifest.json": b"{}", "Good.dll": b"dll"})

            res = inst.install_mods(
                game,
                "Default",
                [("Dev-Bad", "1.0.0"), ("Dev-Good", "1.0.0")],
                continue_on_error=True,
            )
            self.assertEqual(res["installed"], ["Dev-Good-1.0.0"])
            self.assertEqual(len(res["failed"]), 1)
            self.assertIn("Dev-Bad", res["failed"][0]["name"])


if __name__ == "__main__":
    unittest.main()
