"""Unit tests for py_modules.launcher."""

import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from py_modules.launcher import (
    build_launch_info,
    detect_proton_status,
    get_loader_proxy_stems,
    merge_launch_options,
    profile_referenced_in_launch_options,
    strip_mod_launch_options,
)
from py_modules.r2_store import R2Store


class TestLauncher(unittest.TestCase):
    def test_merge_preserves_lsfg_and_custom_env_and_args(self):
        existing = 'PROTON_USE_WINED3D=1 ~/lsfg %command% -windowed'
        mod_args = 'WINEDLLOVERRIDES="winhttp=n,b" %command% --doorstop-enabled true --doorstop-target-assembly "/home/deck/BepInEx.Preloader.dll" --r2profile "Coop"'
        merged = merge_launch_options(existing, mod_args, proxy_stems=("winhttp", "version"))
        self.assertIn("PROTON_USE_WINED3D=1", merged)
        self.assertIn('WINEDLLOVERRIDES="winhttp=n,b"', merged)
        self.assertIn("~/lsfg", merged)
        self.assertIn("-windowed", merged)
        self.assertIn('--r2profile Coop', merged)

    def test_merge_deduplicates_existing_mod_args_on_profile_switch(self):
        existing = 'WINEDLLOVERRIDES="foo=n,b;winhttp=n,b" ~/lsfg %command% -dx11 --doorstop-enabled true --r2profile "OldProfile"'
        mod_args = 'WINEDLLOVERRIDES="winhttp=n,b" %command% --doorstop-enabled true --r2profile "NewProfile"'
        merged = merge_launch_options(existing, mod_args, proxy_stems=("winhttp",))
        self.assertIn("foo=n,b;winhttp=n,b", merged)
        self.assertNotIn("OldProfile", merged)
        self.assertIn("NewProfile", merged)
        self.assertEqual(merged.count("--r2profile"), 1)

    def test_strip_mod_launch_options_keeps_user_args(self):
        opts = 'WINEDLLOVERRIDES="foo=n,b;winhttp=n,b" ~/lsfg %command% -vulkan --doorstop-enabled true --doorstop-target-assembly "/x/BepInEx.Preloader.dll" --r2profile "Default"'
        stripped = strip_mod_launch_options(opts, proxy_stems=("winhttp", "version"))
        self.assertIn('WINEDLLOVERRIDES="foo=n,b"', stripped)
        self.assertNotIn("winhttp=n,b", stripped)
        self.assertIn("~/lsfg", stripped)
        self.assertIn("-vulkan", stripped)
        self.assertNotIn("--doorstop", stripped)
        self.assertNotIn("--r2profile", stripped)

    def test_profile_referenced_in_launch_options(self):
        opts = 'WINEDLLOVERRIDES="winhttp=n,b" %command% --doorstop-enabled true --r2profile "Testing"'
        self.assertTrue(profile_referenced_in_launch_options(opts, "Testing"))
        self.assertFalse(profile_referenced_in_launch_options(opts, "Default"))

        ml_opts = 'WINEDLLOVERRIDES="version=n,b" %command% --melonloader.basedir "/home/deck/.config/r2modmanPlus-local/Game/profiles/MyModpack"'
        self.assertTrue(
            profile_referenced_in_launch_options(
                ml_opts,
                "MyModpack",
                "/home/deck/.config/r2modmanPlus-local/Game/profiles/MyModpack",
            )
        )

    def test_detect_proton_status_warns_on_linux_elf_without_exe(self):
        with tempfile.TemporaryDirectory() as tmp:
            elf = os.path.join(tmp, "game.x86_64")
            with open(elf, "wb") as f:
                f.write(b"\x7fELF" + b"\x00" * 32)
            game_rec = {"packageLoader": "bepinex", "steamFolderName": "MyGame"}
            installed = {"install_path": tmp}
            res = detect_proton_status(game_rec, installed)
            self.assertEqual(res["status"], "warning")
            self.assertTrue(res["hasLinuxElf"])
            self.assertFalse(res["hasWindowsExe"])

    def test_detect_proton_status_ok_with_windows_exe(self):
        with tempfile.TemporaryDirectory() as tmp:
            exe = os.path.join(tmp, "MyGame.exe")
            with open(exe, "wb") as f:
                f.write(b"MZ" + b"\x00" * 32)
            game_rec = {"packageLoader": "bepinex", "steamFolderName": "MyGame"}
            installed = {"install_path": tmp}
            res = detect_proton_status(game_rec, installed)
            self.assertEqual(res["status"], "ok")
            self.assertTrue(res["hasWindowsExe"])

    def test_build_launch_info_all_supported_loaders(self):
        with tempfile.TemporaryDirectory() as tmp:
            r2 = R2Store(os.path.join(tmp, "r2"))
            game_dir = os.path.join(tmp, "game")
            os.makedirs(game_dir)
            with open(os.path.join(game_dir, "game.exe"), "wb") as f:
                f.write(b"MZ")

            expected_flags = {
                "bepinex": "--doorstop-enabled",
                "melonloader": "--melonloader.basedir",
                "shimloader": "--pak-dir",
                "lovely": "--mod-dir",
                "return-of-modding": "--rom_modding_root_folder",
            }
            for loader, flag in expected_flags.items():
                game_rec = {
                    "internalFolderName": f"Test_{loader}",
                    "steamFolderName": "game",
                    "packageLoader": loader,
                }
                r2.ensure_profile(game_rec["internalFolderName"], "Default")
                info = build_launch_info(game_rec, {"install_path": game_dir}, r2, "Default", sync_shims=False)
                self.assertIn(flag, info["launchOptions"], f"Missing flag for {loader}")
                self.assertEqual(info["packageLoader"], loader)

    def test_get_loader_proxy_stems(self):
        self.assertIn("winmm", get_loader_proxy_stems("lovely"))
        self.assertIn("dwmapi", get_loader_proxy_stems("shimloader"))
        self.assertIn("d3d12", get_loader_proxy_stems("return-of-modding"))


if __name__ == "__main__":
    unittest.main()
