const React = window.SP_REACT;
const manifest = { name: "DeckyThunder" };
const API_VERSION = 2;
const internalAPIConnection =
  window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;

if (!internalAPIConnection) {
  throw new Error("[@decky/api]: Failed to connect to Decky Loader.");
}

let api;
try {
  api = internalAPIConnection.connect(API_VERSION, manifest.name);
} catch {
  api = internalAPIConnection.connect(1, manifest.name);
}

const callable = api.callable;
const routerHook = api.routerHook;
const toaster = api.toaster;
const openFilePicker = api.openFilePicker;
const definePlugin = (fn) => (...args) => fn(...args);

const FULL_ROUTE = "/decky-thunder";

// Backend RPCs
const getBootstrap = callable("get_bootstrap");
const setLastCommunity = callable("set_last_community");
const getGameState = callable("get_game_state");
const checkGameUpdates = callable("check_game_updates");
const getOperationProgress = callable("get_operation_progress");
const selectProfile = callable("select_profile");
const createProfile = callable("create_profile");
const cloneProfile = callable("clone_profile");
const renameProfile = callable("rename_profile");
const deleteProfile = callable("delete_profile");
const browseMods = callable("browse_mods");
const getModDetails = callable("get_mod_details");
const installMod = callable("install_mod");
const updateAllMods = callable("update_all_mods");
const toggleMod = callable("toggle_mod");
const setAllModsEnabled = callable("set_all_mods_enabled");
const getUninstallImpact = callable("get_uninstall_impact");
const uninstallMod = callable("uninstall_mod");
const importProfileCode = callable("import_profile_code");
const importProfileFile = callable("import_profile_file");
const exportProfileCode = callable("export_profile_code");
const exportProfileFile = callable("export_profile_file");
const listConfigFiles = callable("list_config_files");
const readConfigFile = callable("read_config_file");
const saveConfigFile = callable("save_config_file");
const listLoaderLogs = callable("list_loader_logs");
const readLoaderLog = callable("read_loader_log");
const getStorageStats = callable("get_storage_stats");
const cleanUnusedCache = callable("clean_unused_cache");
const gbMatchGame = callable("gb_match_game");
const gbSetGameMapping = callable("gb_set_game_mapping");
const gbBrowseMods = callable("gb_browse_mods");
const gbGetModDetails = callable("gb_get_mod_details");
const gbInstallMod = callable("gb_install_mod");
const gbToggleMod = callable("gb_toggle_mod");
const gbUninstallMod = callable("gb_uninstall_mod");
const gbGetRules = callable("gb_get_rules");
const gbStageInspect = callable("gb_stage_inspect");
const gbCommitManualInstall = callable("gb_commit_manual_install");
const gbDiscardStaged = callable("gb_discard_staged");
const gbQueueInstall = callable("gb_queue_install");
const getDownloadQueue = callable("get_download_queue");
const cancelDownloadJob = callable("cancel_download_job");
const retryDownloadJob = callable("retry_download_job");
const clearFinishedDownloads = callable("clear_finished_downloads");
const prepareLaunch = callable("prepare_launch");
const applySteamLaunch = callable("apply_steam_launch");
const restoreSteamLaunch = callable("restore_steam_launch");
const saveVanillaBackup = callable("save_vanilla_backup");
const clearVanillaBackup = callable("clear_vanilla_backup");
const setDataDir = callable("set_data_dir");
const setUiPrefs = callable("set_ui_prefs");
const refreshCaches = callable("refresh_caches");

const h = React.createElement;

const FOCUS_STYLE_CSS = `
.dt-card {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  box-sizing: border-box;
  transition: transform 0.12s ease, border-color 0.12s ease, background 0.12s ease;
}
.dt-card.dt-focused,
.dt-card:focus-within {
  background: rgba(255, 255, 255, 0.11);
  border-color: #ffffff;
}
button.DialogButton.dt-btn-auto,
.dt-btn-auto {
  width: auto !important;
  flex: 0 0 auto !important;
  padding-left: 16px !important;
  padding-right: 16px !important;
}
.dt-search-wrap {
  flex: 1 1 0% !important;
  min-width: 180px !important;
}
.dt-search-wrap > div,
.dt-search-wrap input {
  width: 100% !important;
  box-sizing: border-box !important;
}
.dt-tabs-wrap > div {
  height: 100% !important;
  display: flex !important;
  flex-direction: column !important;
  min-height: 0 !important;
}
.dt-tabs-wrap > div > div:last-child {
  flex: 1 1 auto !important;
  min-height: 0 !important;
  overflow: hidden !important;
}
.dt-warning-banner {
  background: rgba(232, 185, 58, 0.14);
  border: 1px solid rgba(232, 185, 58, 0.45);
  color: #f5d370;
  border-radius: 8px;
  padding: 10px 14px;
  margin: 8px 0;
  font-size: 13px;
  line-height: 1.4;
}
.dt-info-banner {
  background: rgba(102, 192, 244, 0.12);
  border: 1px solid rgba(102, 192, 244, 0.4);
  color: #9bd4f7;
  border-radius: 8px;
  padding: 10px 14px;
  margin: 8px 0;
  font-size: 13px;
  line-height: 1.4;
}
.dt-progress-bar {
  background: rgba(26, 159, 255, 0.16);
  border-bottom: 1px solid rgba(102, 192, 244, 0.35);
  padding: 6px 2.8vw;
  font-size: 12px;
  color: #bfe4ff;
  flex-shrink: 0;
}
.dt-progress-track {
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.12);
  margin-top: 4px;
  overflow: hidden;
}
.dt-progress-fill {
  height: 100%;
  background: #66c0f4;
  transition: width 0.2s ease;
}
.dt-pre-box {
  background: rgba(0, 0, 0, 0.45);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 6px;
  padding: 10px;
  font-size: 12px;
  font-family: monospace;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
  overflow-y: auto;
  box-sizing: border-box;
  outline: none;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.dt-scroll-box.dt-focused,
.dt-scroll-box:focus,
.dt-scroll-box:focus-within {
  border-color: #ffffff;
  background: rgba(0, 0, 0, 0.62);
}
`;

function getCurrentSteamLaunchOptions(appid) {
  try {
    const details = window.appDetailsStore?.GetAppDetails?.(Number(appid));
    return details?.strLaunchOptions || "";
  } catch {
    return "";
  }
}

function setSteamLaunchOptions(appid, launchOptions) {
  for (const ctx of [window, window.opener]) {
    try {
      if (typeof ctx?.SteamClient?.Apps?.SetAppLaunchOptions === "function") {
        const res = ctx.SteamClient.Apps.SetAppLaunchOptions(Number(appid), launchOptions);
        if (res && typeof res.catch === "function") {
          res.catch((err) => console.warn("DeckyThunder SetAppLaunchOptions rejected:", err));
        }
        return true;
      }
    } catch (e) {
      console.warn("DeckyThunder SetAppLaunchOptions fallback:", e);
    }
  }
  return false;
}

function launchSteamGame(appid) {
  for (const ctx of [window, window.opener]) {
    try {
      if (typeof ctx?.SteamClient?.Apps?.RunGame === "function") {
        const res = ctx.SteamClient.Apps.RunGame(String(appid), "", -1, 100);
        if (res && typeof res.catch === "function") {
          res.catch((err) => console.warn("DeckyThunder RunGame rejected:", err));
        }
        return true;
      }
    } catch (e) {
      console.warn("DeckyThunder RunGame fallback:", e);
    }
  }
  for (const ctx of [window, window.opener]) {
    try {
      if (typeof ctx?.SteamClient?.URL?.ExecuteSteamURL === "function") {
        const res = ctx.SteamClient.URL.ExecuteSteamURL(`steam://rungameid/${appid}`);
        if (res && typeof res.catch === "function") {
          res.catch((err) => console.warn("DeckyThunder ExecuteSteamURL rejected:", err));
        }
        return true;
      }
    } catch (e) {
      console.warn("DeckyThunder ExecuteSteamURL fallback:", e);
    }
  }
  window.DFL?.Navigation?.Navigate?.(`/library/app/${appid}`);
  return false;
}
