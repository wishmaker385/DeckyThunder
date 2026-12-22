"""Unit tests for py_modules.config_editor and py_modules.logs."""

import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from py_modules.config_editor import (
    list_config_files,
    parse_bepinex_cfg,
    read_config_file,
    save_config_file,
    update_bepinex_cfg,
)
from py_modules.logs import list_loader_logs, read_loader_log


SAMPLE_CFG = """## Settings file was created by plugin Sample v1.0.0

[General]

## Enable the awesome feature.
# Setting type: Boolean
# Default value: true
EnableFeature = true

## Pick a difficulty mode.
# Setting type: Difficulty
# Default value: Normal
# Acceptable values: Easy, Normal, Hard
Mode = Normal

## Multiplier for damage.
# Setting type: Single
# Default value: 1.5
# Acceptable value range: From 0.5 to 5
DamageMult = 1.5
"""


class TestConfigAndLogs(unittest.TestCase):
    def test_parse_bepinex_cfg_controls(self):
        sections = parse_bepinex_cfg(SAMPLE_CFG)
        self.assertEqual(len(sections), 1)
        entries = {e["key"]: e for e in sections[0]["entries"]}
        self.assertEqual(entries["EnableFeature"]["controlType"], "bool")
        self.assertEqual(entries["Mode"]["controlType"], "enum")
        self.assertEqual(entries["Mode"]["options"], ["Easy", "Normal", "Hard"])
        self.assertEqual(entries["DamageMult"]["controlType"], "number")
        self.assertEqual(entries["DamageMult"]["min"], 0.5)
        self.assertEqual(entries["DamageMult"]["max"], 5.0)

    def test_update_bepinex_cfg_preserves_comments(self):
        updated = update_bepinex_cfg(
            SAMPLE_CFG,
            [
                {"section": "General", "key": "EnableFeature", "value": "false"},
                {"section": "General", "key": "Mode", "value": "Hard"},
            ],
        )
        self.assertIn("## Enable the awesome feature.", updated)
        self.assertIn("EnableFeature = false", updated)
        self.assertIn("Mode = Hard", updated)
        self.assertIn("DamageMult = 1.5", updated)

    def test_config_list_read_save_and_traversal_block(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg_dir = os.path.join(tmp, "BepInEx", "config")
            os.makedirs(cfg_dir, exist_ok=True)
            cfg_path = os.path.join(cfg_dir, "sample.cfg")
            with open(cfg_path, "w", encoding="utf-8") as f:
                f.write(SAMPLE_CFG)

            files = list_config_files(tmp, "bepinex")
            self.assertEqual(len(files), 1)
            self.assertEqual(files[0]["format"], "bepinex_cfg")

            loaded = read_config_file(tmp, files[0]["relPath"])
            self.assertEqual(loaded["format"], "bepinex_cfg")

            save_config_file(tmp, files[0]["relPath"], cfg_updates=[{"section": "General", "key": "Mode", "value": "Easy"}])
            reloaded = read_config_file(tmp, files[0]["relPath"])
            self.assertIn("Mode = Easy", reloaded["content"])

            with self.assertRaises(ValueError):
                read_config_file(tmp, "../../etc/passwd")

    def test_log_discovery_and_filtering(self):
        with tempfile.TemporaryDirectory() as tmp:
            pdir = os.path.join(tmp, "profile")
            gdir = os.path.join(tmp, "game")
            os.makedirs(os.path.join(pdir, "BepInEx"), exist_ok=True)
            os.makedirs(gdir, exist_ok=True)
            log_file = os.path.join(pdir, "BepInEx", "LogOutput.log")
            with open(log_file, "w", encoding="utf-8") as f:
                f.write(
                    "[Info   :BepInEx] Starting\n"
                    "[Warning:MyMod] Careful!\n"
                    "[Error  :MyMod] NullReferenceException: boom\n"
                    "[Info   :BepInEx] Done\n"
                )

            logs = list_loader_logs(pdir, gdir, "bepinex")
            self.assertEqual(len(logs), 1)
            err_only = read_loader_log(logs[0]["path"], [pdir, gdir], max_lines=50, level_filter="error")
            self.assertEqual(err_only["errorCount"], 1)
            self.assertEqual(err_only["warnCount"], 1)
            self.assertIn("NullReferenceException", err_only["content"])
            self.assertNotIn("Starting", err_only["content"])

            with self.assertRaises(ValueError):
                read_loader_log("/etc/hosts", [pdir, gdir])


if __name__ == "__main__":
    unittest.main()
