"""Unit tests for py_modules.gamebanana and GameBanana installer integration."""

import io
import os
import sys
import tempfile
import unittest
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from py_modules.gamebanana import extract_preview_image, html_to_text, _normalize_mod_summary
from py_modules.gb_rules import GameBananaRuleRegistry
from py_modules.installer import ModInstaller
from py_modules.r2_store import R2Store
from py_modules.thunderstore import ThunderstoreClient


def _zip_bytes(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


class TestGameBanana(unittest.TestCase):
    def test_html_to_text(self):
        raw = "<h1>Hello</h1><p>Line &amp; <b>bold</b><br>Second</p><script>bad()</script><ul><li>Item 1</li><li>Item 2</li></ul>"
        txt = html_to_text(raw)
        self.assertIn("Hello", txt)
        self.assertIn("Line & bold", txt)
        self.assertIn("• Item 1", txt)
        self.assertNotIn("bad()", txt)
        self.assertNotIn("<p>", txt)

    def test_extract_preview_image_and_summary(self):
        media = {
            "_aImages": [
                {
                    "_sBaseUrl": "https://images.gamebanana.com/img/ss/mods",
                    "_sFile220": "220-90_abc.jpg",
                    "_sFile": "abc.jpg",
                }
            ]
        }
        self.assertEqual(
            extract_preview_image(media),
            "https://images.gamebanana.com/img/ss/mods/220-90_abc.jpg",
        )
        summary = _normalize_mod_summary(
            {
                "_idRow": 12345,
                "_sName": "Awesome Mod",
                "_aSubmitter": {"_sName": "Modder"},
                "_aRootCategory": {"_sName": "Skins"},
                "_sVersion": "1.2",
                "_aPreviewMedia": media,
                "_nLikeCount": 50,
            },
            installed_map={"12345": {"filename": "awesome.zip", "version": "1.2"}},
        )
        self.assertTrue(summary["installed"])
        self.assertEqual(summary["installedFile"], "awesome.zip")
        self.assertEqual(summary["category"], "Skins")

    def test_install_unwrap_toggle_uninstall_and_export_skip(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            ts = ThunderstoreClient(os.path.join(tmp, "rt"))
            inst = ModInstaller(r2, ts)
            game = {"label": "testgame", "internalFolderName": "TestGame", "packageLoader": "bepinex"}

            # Single top-level wrapper folder around a DLL
            zbytes = _zip_bytes({
                "MyAwesomeMod_v1/CoolMod.dll": b"dllbytes",
                "MyAwesomeMod_v1/data.txt": b"hi",
            })
            detail = {
                "modId": 999,
                "name": "Cool GB Mod",
                "owner": "Creator",
                "version": "1.0",
                "description": "Nice",
                "icon": "",
                "profileUrl": "https://gamebanana.com/mods/999",
                "dateModified": 1700000000,
            }
            fentry = {"fileId": 555, "filename": "cool_gb.zip", "version": "1.0"}

            res = inst.install_gamebanana_zip(game, "Default", detail, fentry, zbytes)
            self.assertTrue(res["ok"])
            self.assertEqual(res["filesInstalled"], 2)

            pdir = r2.profile_dir("TestGame", "Default")
            dll_path = os.path.join(pdir, "BepInEx", "plugins", "GB-999", "CoolMod.dll")
            self.assertTrue(os.path.isfile(dll_path))
            # Thunderstore mods.yml stays untouched
            self.assertEqual(r2.read_mods("TestGame", "Default"), [])

            # Toggle off & back on via .old renaming
            inst.toggle_gamebanana_mod(game, "Default", 999, False)
            self.assertTrue(os.path.isfile(dll_path + ".old"))
            inst.toggle_gamebanana_mod(game, "Default", 999, True)
            self.assertTrue(os.path.isfile(dll_path))

            # Local .r2z export warns about skipped GameBanana mod
            exp = inst.export_profile_to_file(game, "Default", os.path.join(tmp, "out"))
            self.assertEqual(exp["skippedGameBanana"], 1)

            # Non-ZIP rejected cleanly
            with self.assertRaises(ValueError):
                inst.install_gamebanana_zip(game, "Default", detail, {"fileId": 1, "filename": "bad.rar"}, b"")

            # Uninstall cleans deployed files & registry
            inst.uninstall_gamebanana_mod(game, "Default", 999)
            self.assertFalse(os.path.isfile(dll_path))
            self.assertEqual(inst.read_gb_mods("TestGame", "Default"), [])

    def test_lovely_gamebanana_toggle(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            inst = ModInstaller(r2, ThunderstoreClient(os.path.join(tmp, "rt")))
            game = {"label": "balatro", "internalFolderName": "Balatro", "packageLoader": "lovely"}
            zbytes = _zip_bytes({"IsaacRunes/main.lua": b"print('ok')"})
            detail = {"modId": 777, "name": "Isaac Runes", "owner": "Dev", "version": "1.0"}
            fentry = {"fileId": 888, "filename": "isaacrunes.zip", "version": "1.0"}

            inst.install_gamebanana_zip(game, "Default", detail, fentry, zbytes)
            ign = os.path.join(r2.profile_dir("Balatro", "Default"), "mods", "GB-777", ".lovelyignore")
            inst.toggle_gamebanana_mod(game, "Default", 777, False)
            self.assertTrue(os.path.isfile(ign))
            inst.toggle_gamebanana_mod(game, "Default", 777, True)
            self.assertFalse(os.path.isfile(ign))

    def test_crewboom_cbb_routing_toggle_export_and_uninstall(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            inst = ModInstaller(r2, ThunderstoreClient(os.path.join(tmp, "rt")))
            game = {"label": "bomb-rush-cyberfunk", "internalFolderName": "BombRushCyberfunk", "packageLoader": "bepinex"}
            zbytes = _zip_bytes({
                "brcmiku/hatsune miku.cbb": b"cbbdata",
                "brcmiku/hatsune miku.json": b'{"character": "miku"}',
                "brcmiku/readme.txt": b"drop in CrewBoom",
            })
            detail = {"modId": 496122, "name": "BRC-Styled Hatsune Miku", "owner": "JayedSkier", "version": "1"}
            fentry = {"fileId": 1140471, "filename": "brcmiku.zip", "version": "1"}

            res = inst.install_gamebanana_zip(game, "Default", detail, fentry, zbytes)
            self.assertEqual(res["filesInstalled"], 2)

            pdir = r2.profile_dir("BombRushCyberfunk", "Default")
            cb_dir = os.path.join(pdir, "BepInEx", "config", "CrewBoom")
            cbb_path = os.path.join(cb_dir, "hatsune miku.cbb")
            json_path = os.path.join(cb_dir, "hatsune miku.json")
            self.assertTrue(os.path.isfile(cbb_path))
            self.assertTrue(os.path.isfile(json_path))
            # Unrelated character stays untouched on uninstall
            other_cbb = os.path.join(cb_dir, "sk8rkass.cbb")
            with open(other_cbb, "wb") as f:
                f.write(b"keep")

            # Toggle off & on via .cbb.old
            inst.toggle_gamebanana_mod(game, "Default", 496122, False)
            self.assertTrue(os.path.isfile(cbb_path + ".old"))
            inst.toggle_gamebanana_mod(game, "Default", 496122, True)
            self.assertTrue(os.path.isfile(cbb_path))

            # .r2z export skips .cbb binary bundles
            exp = inst.export_profile_to_file(game, "Default", os.path.join(tmp, "out"))
            with zipfile.ZipFile(exp["filePath"], "r") as zf:
                self.assertFalse(any(n.lower().endswith(".cbb") for n in zf.namelist()))

            # Uninstall removes GB character files but preserves other characters
            inst.uninstall_gamebanana_mod(game, "Default", 496122)
            self.assertFalse(os.path.isfile(cbb_path))
            self.assertFalse(os.path.isfile(json_path))
            self.assertTrue(os.path.isfile(other_cbb))

    def test_rules_local_override_and_traversal_rejected(self):
        import json
        with tempfile.TemporaryDirectory() as tmp:
            bundled = os.path.join(tmp, "bundled.json")
            local = os.path.join(tmp, "local.json")
            with open(bundled, "w", encoding="utf-8") as f:
                json.dump({
                    "schemaVersion": 1,
                    "rules": [
                        {
                            "id": "demo-rule",
                            "label": "Bundled Rule",
                            "communities": ["mygame"],
                            "matchExtensions": [".xyz"],
                            "targetDir": "BepInEx/config/Bundled",
                        }
                    ],
                }, f)
            with open(local, "w", encoding="utf-8") as f:
                json.dump({
                    "schemaVersion": 1,
                    "rules": [
                        {
                            "id": "demo-rule",
                            "label": "Local Override",
                            "communities": ["mygame"],
                            "matchExtensions": [".xyz"],
                            "targetDir": "BepInEx/config/Custom",
                        },
                        {
                            "id": "bad-traversal",
                            "label": "Evil",
                            "matchExtensions": [".xyz"],
                            "targetDir": "../../escape",
                        },
                    ],
                }, f)

            reg = GameBananaRuleRegistry(bundled_path=bundled, local_override_path=local)
            rules = reg.list_rules()
            self.assertEqual(len(rules), 1)
            self.assertEqual(rules[0]["source"], "local")
            self.assertEqual(rules[0]["targetDir"], "BepInEx/config/Custom")

    def test_manual_inspect_and_extract_profile_and_game_dir(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            game_dir = os.path.join(tmp, "game")
            os.makedirs(game_dir, exist_ok=True)
            inst = ModInstaller(r2, ThunderstoreClient(os.path.join(tmp, "rt")))
            game = {"label": "bomb-rush-cyberfunk", "internalFolderName": "BombRushCyberfunk", "packageLoader": "bepinex"}

            zip_path = os.path.join(tmp, "custom.zip")
            with open(zip_path, "wb") as f:
                f.write(_zip_bytes({
                    "MyPack/track.mp3": b"audio",
                    "MyPack/readme.txt": b"Put into BepInEx/config/BombRushRadio",
                }))

            info = inst.inspect_gamebanana_zip(game, "Default", zip_path, game_dir=game_dir)
            self.assertEqual(info["totalFiles"], 2)
            self.assertIsNone(info["matchedRule"])
            self.assertIn("BombRushRadio", info["readme"])
            self.assertTrue(any(p["targetMode"] == "game" for p in info["presets"]))

            # Extract manually into custom profile subfolder
            detail = {"modId": 321, "name": "Radio Pack", "owner": "DJ", "version": "1"}
            fentry = {"fileId": 654, "filename": "custom.zip", "version": "1"}
            res = inst.install_gamebanana_manual(
                game,
                "Default",
                detail,
                fentry,
                zip_path=zip_path,
                target_mode="profile",
                target_rel_path="BepInEx/config/BombRushRadio",
                unwrap_top_dir=True,
                game_dir=game_dir,
            )
            self.assertEqual(res["filesInstalled"], 2)
            pdir = r2.profile_dir("BombRushCyberfunk", "Default")
            self.assertTrue(os.path.isfile(os.path.join(pdir, "BepInEx", "config", "BombRushRadio", "track.mp3")))

            # Uninstall removes manually extracted files
            inst.uninstall_gamebanana_mod(game, "Default", 321, game_dir=game_dir)
            self.assertFalse(os.path.isfile(os.path.join(pdir, "BepInEx", "config", "BombRushRadio", "track.mp3")))

            # Also verify game-dir manual extraction + cleanup
            res2 = inst.install_gamebanana_manual(
                game,
                "Default",
                detail,
                fentry,
                zip_path=zip_path,
                target_mode="game",
                target_rel_path="CustomAssets",
                unwrap_top_dir=True,
                game_dir=game_dir,
            )
            self.assertEqual(res2["filesInstalled"], 2)
            self.assertTrue(os.path.isfile(os.path.join(game_dir, "CustomAssets", "track.mp3")))
            inst.uninstall_gamebanana_mod(game, "Default", 321, game_dir=game_dir)
            self.assertFalse(os.path.isfile(os.path.join(game_dir, "CustomAssets", "track.mp3")))


if __name__ == "__main__":
    unittest.main()
