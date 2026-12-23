// Built from src/*.js by scripts/build_frontend.py — edit src/ instead of dist/index.js.

// --- 01_api.js ---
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

// --- 02_utils.js ---
function toast(title, body = "") {
  try {
    toaster.toast({ title, body });
  } catch (e) {
    console.warn("DeckyThunder toast error:", e);
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below if CEF restricts clipboard outside gesture
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function formatSpeed(bps) {
  if (!bps || bps <= 0) return "";
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(0)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

function formatDownloads(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n || 0);
}

function formatDate(isoStr) {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr.slice(0, 10);
    return d.toISOString().slice(0, 10);
  } catch {
    return String(isoStr).slice(0, 10);
  }
}

function formatBatchSummary(prefix, res) {
  const parts = [prefix];
  if (res?.missing?.length) {
    parts.push(`Missing: ${res.missing.slice(0, 3).join(", ")}${res.missing.length > 3 ? ` (+${res.missing.length - 3})` : ""}`);
  }
  if (res?.failed?.length) {
    parts.push(`Failed (${res.failed.length}): ${res.failed.slice(0, 2).map((f) => f.name).join(", ")}`);
  }
  return parts.join(" | ");
}

function ThunderIcon() {
  return h(
    "svg",
    {
      width: "1em",
      height: "1em",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
    h("polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" })
  );
}

function isModdedLaunchString(opts) {
  if (!opts || typeof opts !== "string") return false;
  return (
    opts.includes("--r2profile") ||
    opts.includes("--doorstop-") ||
    opts.includes("--melonloader.basedir") ||
    opts.includes("--rom_modding_root_folder") ||
    opts.includes("--pak-dir") ||
    opts.includes("--mod-dir") ||
    opts.includes("linux_wrapper.sh")
  );
}

async function applyModdedArgsToSteam(community, profileName, appid) {
  const currentOpts = getCurrentSteamLaunchOptions(appid) || null;
  const prep = await applySteamLaunch(community, profileName, currentOpts);
  if (!prep || !prep.ok) {
    throw new Error(prep?.error || "Failed to apply launch options");
  }
  setSteamLaunchOptions(appid, prep.launchOptions);
  return prep;
}

// --- 03_components.js ---
function ModThumbnail({ src, alt, size = 48 }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return h(
      "div",
      {
        style: {
          width: `${size}px`,
          height: `${size}px`,
          minWidth: `${size}px`,
          borderRadius: "6px",
          background: "rgba(255,255,255,0.08)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: `${Math.max(12, Math.round(size * 0.36))}px`,
          fontWeight: 700,
          color: "rgba(255,255,255,0.55)",
        },
      },
      (alt || "?").slice(0, 2).toUpperCase()
    );
  }

  return h("img", {
    src,
    alt: alt || "",
    loading: "lazy",
    onError: () => setFailed(true),
    style: {
      width: `${size}px`,
      height: `${size}px`,
      minWidth: `${size}px`,
      borderRadius: "6px",
      objectFit: "cover",
      background: "rgba(0,0,0,0.25)",
    },
  });
}

function TextInputModal({
  title,
  description,
  placeholder = "",
  defaultValue = "",
  okText = "Confirm",
  cancelText = "Cancel",
  onOK,
  closeModal,
}) {
  const [val, setVal] = React.useState(defaultValue);
  return h(
    window.DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h("div", { style: { fontSize: "18px", fontWeight: 700, marginBottom: "8px" } }, title),
    description &&
      h(
        "div",
        { style: { fontSize: "13px", opacity: 0.85, marginBottom: "12px", lineHeight: 1.4 } },
        description
      ),
    h(window.DFL.TextField, {
      value: val,
      placeholder,
      onChange: (e) => setVal(e?.target?.value ?? ""),
      style: { width: "100%", marginBottom: "16px", boxSizing: "border-box" },
    }),
    h(
      window.DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", justifyContent: "flex-end" },
      },
      h(window.DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, cancelText),
      h(
        window.DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto" },
          onClick: () => {
            closeModal?.();
            onOK?.(val);
          },
        },
        okText
      )
    )
  );
}

function CodeDisplayModal({ title, subtitle, value, warnings = [], closeModal }) {
  const [copied, setCopied] = React.useState(false);
  return h(
    window.DFL.ModalRoot,
    { onCancel: closeModal, onOK: closeModal, closeModal },
    h("div", { style: { fontSize: "18px", fontWeight: 700, marginBottom: "6px" } }, title),
    subtitle &&
      h("div", { style: { fontSize: "13px", opacity: 0.8, marginBottom: "10px" } }, subtitle),
    h("pre", { className: "dt-pre-box", style: { maxHeight: "220px", marginBottom: "10px" } }, value),
    warnings.length > 0 &&
      h(
        "div",
        { style: { color: "#e8b93a", fontSize: "12px", marginBottom: "10px", lineHeight: 1.4 } },
        warnings.map((w, i) => h("div", { key: i }, `Warning: ${w}`))
      ),
    h(
      window.DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", justifyContent: "flex-end" },
      },
      h(
        window.DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto" },
          onClick: async () => {
            const ok = await copyText(value);
            setCopied(ok);
            toast(ok ? "Copied to clipboard" : "Copy manually from box above");
          },
        },
        copied ? "Copied!" : "Copy"
      ),
      h(window.DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
    )
  );
}

function ScrollableTextBox({ text, maxHeight = "260px", fontSize = "12px", label = "" }) {
  const DFL = window.DFL;
  const boxRef = React.useRef(null);

  const scrollBy = (delta) => {
    const el = boxRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, el.scrollTop + delta);
  };

  // Steam GamepadUI direction codes: 0=UP, 1=DOWN, 2=LEFT, 3=RIGHT
  const handleDirection = (e) => {
    const el = boxRef.current;
    if (!el || el.scrollHeight <= el.clientHeight + 2) return;
    const dir = e?.detail?.button;
    if (dir === 0 && el.scrollTop > 0) {
      scrollBy(-72);
      e.preventDefault?.();
      e.stopPropagation?.();
    } else if (dir === 1 && el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
      scrollBy(72);
      e.preventDefault?.();
      e.stopPropagation?.();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      scrollBy(56);
    } else if (e.key === "ArrowUp") {
      scrollBy(-56);
    } else if (e.key === "PageDown") {
      scrollBy(200);
    } else if (e.key === "PageUp") {
      scrollBy(-200);
    }
  };

  return h(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: "4px" } },
    h(
      "div",
      { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" } },
      label && h("div", { style: { fontSize: "12px", fontWeight: 700, opacity: 0.85 } }, label),
      h(
        "div",
        { style: { fontSize: "11px", opacity: 0.6 } },
        "Focus box & use D-pad / buttons to scroll"
      )
    ),
    h(
      DFL.Focusable,
      {
        className: "dt-scroll-box",
        focusClassName: "dt-focused",
        tabIndex: 0,
        onGamepadDirection: handleDirection,
        onKeyDown: handleKeyDown,
        style: {
          border: "1px solid rgba(255, 255, 255, 0.16)",
          borderRadius: "6px",
          background: "rgba(0, 0, 0, 0.45)",
          outline: "none",
          overflow: "hidden",
        },
      },
      h(
        "pre",
        {
          ref: boxRef,
          style: {
            maxHeight,
            overflowY: "auto",
            padding: "10px",
            margin: 0,
            fontSize,
            fontFamily: "monospace",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            userSelect: "text",
            lineHeight: 1.45,
            boxSizing: "border-box",
          },
        },
        text
      )
    ),
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "8px", justifyContent: "flex-end" },
      },
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto", padding: "3px 12px", fontSize: "11px" },
          onClick: () => scrollBy(-180),
        },
        "Scroll Up"
      ),
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto", padding: "3px 12px", fontSize: "11px" },
          onClick: () => scrollBy(180),
        },
        "Scroll Down"
      )
    )
  );
}

function ModDetailsModal({ community, profile, fullName, onInstallVersion, closeModal }) {
  const DFL = window.DFL;
  const [detail, setDetail] = React.useState(null);
  const [selectedVer, setSelectedVer] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [err, setErr] = React.useState("");
  const [installing, setInstalling] = React.useState(false);

  const loadDetail = React.useCallback(
    async (ver = null) => {
      setLoading(true);
      setErr("");
      try {
        const res = await getModDetails(community, profile, fullName, ver);
        if (!res || !res.ok) throw new Error(res?.error || "Failed to load details");
        setDetail(res);
        setSelectedVer(res.selectedVersion || "");
      } catch (e) {
        setErr(String(e?.message || e));
      } finally {
        setLoading(false);
      }
    },
    [community, profile, fullName]
  );

  React.useEffect(() => {
    loadDetail(null);
  }, [loadDetail]);

  const versions = detail?.versions || [];
  const deps = detail?.dependencies || [];
  const dependents = detail?.dependents || [];

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h(
      "div",
      { style: { minWidth: "520px", maxWidth: "740px", maxHeight: "75vh", display: "flex", flexDirection: "column", gap: "10px" } },
      loading && !detail
        ? h("div", { style: { padding: "16px", opacity: 0.85 } }, "Loading mod details...")
        : err
        ? h("div", { className: "dt-warning-banner" }, err)
        : detail && [
            h(
              "div",
              { key: "hdr", style: { display: "flex", gap: "12px", alignItems: "center" } },
              h(ModThumbnail, { src: detail.icon, alt: detail.name, size: 60 }),
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h(
                  "div",
                  { style: { fontSize: "19px", fontWeight: 700, wordBreak: "break-word" } },
                  detail.name
                ),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.78, marginTop: "2px" } },
                  `by ${detail.owner} • ${formatDownloads(detail.downloads)} DL • Rating ${detail.rating} • ${formatBytes(detail.fileSize)}`
                ),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                  [
                    detail.installed ? `Installed: v${detail.installedVersion}` : "Not installed",
                    detail.isDeprecated ? "DEPRECATED" : null,
                    (detail.categories || []).slice(0, 3).join(", ") || null,
                  ]
                    .filter(Boolean)
                    .join(" • ")
                )
              )
            ),
            h(
              "div",
              { key: "desc", style: { fontSize: "13px", opacity: 0.9, lineHeight: 1.4 } },
              detail.description
            ),
            versions.length > 0 &&
              h(DFL.DropdownItem, {
                key: "ver",
                label: "Version to Install",
                rgOptions: versions.map((v) => ({
                  data: v.version,
                  label: `v${v.version}${v.version === detail.latestVersion ? " (Latest)" : ""}${v.version === detail.installedVersion ? " (Installed)" : ""}${!v.isActive ? " [inactive]" : ""} — ${formatDate(v.dateCreated)}`,
                })),
                selectedOption: selectedVer,
                onChange: (o) => {
                  setSelectedVer(o.data);
                  loadDetail(o.data);
                },
              }),
            h(
              "div",
              { key: "body", style: { overflowY: "auto", maxHeight: "34vh", display: "flex", flexDirection: "column", gap: "8px" } },
              deps.length > 0 &&
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.85 } },
                  h("strong", null, `Dependencies (${deps.length}): `),
                  deps.join(", ")
                ),
              dependents.length > 0 &&
                h(
                  "div",
                  { style: { fontSize: "12px", color: "#f5d370" } },
                  h("strong", null, `Required by (${dependents.length} installed): `),
                  dependents.join(", ")
                ),
              detail.readme
                ? h(ScrollableTextBox, {
                    label: "README",
                    text: detail.readme,
                    maxHeight: "260px",
                    fontSize: "11px",
                  })
                : h(
                    "div",
                    { style: { fontSize: "12px", opacity: 0.65 } },
                    "No local README cached yet. Install this package to view its bundled README."
                  )
            ),
          ],
      h(
        DFL.Focusable,
        {
          "flow-children": "horizontal",
          style: { display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "6px", flexWrap: "wrap" },
        },
        detail?.packageUrl &&
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              onClick: async () => {
                const ok = await copyText(detail.packageUrl);
                toast(ok ? "Thunderstore URL copied" : detail.packageUrl);
              },
            },
            "Copy Link"
          ),
        detail &&
          selectedVer &&
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              disabled: installing,
              style: { width: "auto", color: "#66c0f4" },
              onClick: async () => {
                setInstalling(true);
                try {
                  closeModal?.();
                  await onInstallVersion?.(detail.fullName, selectedVer);
                } finally {
                  setInstalling(false);
                }
              },
            },
            detail.installedVersion === selectedVer
              ? `Reinstall v${selectedVer}`
              : detail.installed
              ? `Switch to v${selectedVer}`
              : `Install v${selectedVer}`
          ),
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
      )
    )
  );
}

function UninstallConfirmModal({ mod, profile, impact, onConfirm, closeModal }) {
  const DFL = window.DFL;
  const dependents = impact?.dependents || [];
  const orphans = impact?.removableOrphans || [];
  const [removeOrphans, setRemoveOrphans] = React.useState(false);

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h("div", { style: { fontSize: "18px", fontWeight: 700, marginBottom: "8px" } }, `Uninstall ${mod.displayName}?`),
    h(
      "div",
      { style: { fontSize: "13px", opacity: 0.88, marginBottom: "10px", lineHeight: 1.4 } },
      `Remove ${mod.name} from profile "${profile}". User config files will be preserved.`
    ),
    dependents.length > 0 &&
      h(
        "div",
        { className: "dt-warning-banner" },
        `Warning: ${dependents.length} installed mod(s) depend on this package: ${dependents.join(", ")}. Removing it may break them.`
      ),
    orphans.length > 0 &&
      h(DFL.ToggleField, {
        label: `Also remove ${orphans.length} unused dependenc${orphans.length === 1 ? "y" : "ies"}`,
        description: orphans.join(", "),
        checked: removeOrphans,
        onChange: setRemoveOrphans,
      }),
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "12px" },
      },
      h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Cancel"),
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto", color: dependents.length > 0 ? "#f5d370" : undefined },
          onClick: () => {
            closeModal?.();
            onConfirm?.(removeOrphans);
          },
        },
        dependents.length > 0 ? "Uninstall Anyway" : "Uninstall"
      )
    )
  );
}

function GameBananaGameLinkModal({ community, displayName, currentGame, onLinked, closeModal }) {
  const DFL = window.DFL;
  const [searchText, setSearchText] = React.useState(displayName || "");
  const [matches, setMatches] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState("");

  const runSearch = React.useCallback(
    async (q = null) => {
      setLoading(true);
      setErr("");
      try {
        const res = await gbMatchGame(community, q);
        if (!res?.ok) throw new Error(res?.error || "Search failed");
        setMatches(res.matches || []);
      } catch (e) {
        setErr(String(e?.message || e));
      } finally {
        setLoading(false);
      }
    },
    [community]
  );

  React.useEffect(() => {
    runSearch(displayName || "");
  }, []);

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h(
      "div",
      { style: { minWidth: "460px", maxWidth: "680px", maxHeight: "72vh", display: "flex", flexDirection: "column", gap: "10px" } },
      h("div", { style: { fontSize: "18px", fontWeight: 700 } }, `Link GameBanana Game — ${displayName}`),
      currentGame &&
        h(
          "div",
          { style: { fontSize: "12px", opacity: 0.78 } },
          `Currently linked: ${currentGame.name} (ID ${currentGame.gameId})`
        ),
      h(
        DFL.Focusable,
        {
          "flow-children": "horizontal",
          style: { display: "flex", gap: "8px", alignItems: "center" },
        },
        h(
          "div",
          { className: "dt-search-wrap" },
          h(DFL.TextField, {
            value: searchText,
            placeholder: "Search GameBanana game name...",
            onChange: (e) => setSearchText(e?.target?.value ?? ""),
            style: { width: "100%", boxSizing: "border-box" },
          })
        ),
        h(
          DFL.DialogButton,
          {
            className: "dt-btn-auto",
            style: { width: "auto" },
            disabled: loading,
            onClick: () => runSearch(searchText),
          },
          loading ? "Searching..." : "Search"
        )
      ),
      err && h("div", { className: "dt-warning-banner" }, err),
      h(
        "div",
        { style: { overflowY: "auto", maxHeight: "40vh", display: "flex", flexDirection: "column", gap: "8px" } },
        !loading && matches.length === 0 && h("div", { style: { opacity: 0.75, fontSize: "13px" } }, "No matching GameBanana games found."),
        matches.map((m) =>
          h(
            DFL.Focusable,
            {
              key: m.gameId,
              className: "dt-card",
              focusClassName: "dt-focused",
              style: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "8px 12px" },
            },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 } },
              m.iconUrl && h(ModThumbnail, { src: m.iconUrl, alt: m.name, size: 36 }),
              h(
                "div",
                { style: { minWidth: 0 } },
                h("div", { style: { fontWeight: 600, fontSize: "14px" } }, m.name),
                h("div", { style: { fontSize: "11px", opacity: 0.7 } }, `ID ${m.gameId}`)
              )
            ),
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto" },
                onClick: async () => {
                  const res = await gbSetGameMapping(community, m.gameId, m.name, m.iconUrl || "");
                  if (!res?.ok) {
                    toast("Link Failed", res?.error || "Unknown error");
                    return;
                  }
                  toast("GameBanana Linked", `${displayName} -> ${m.name}`);
                  closeModal?.();
                  onLinked?.(res.selected);
                },
              },
              currentGame?.gameId === m.gameId ? "Linked" : "Select"
            )
          )
        )
      ),
      h(
        DFL.Focusable,
        { "flow-children": "horizontal", style: { display: "flex", justifyContent: "flex-end", gap: "8px" } },
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
      )
    )
  );
}

function ManualExtractModal({ community, profile, staged, onInstalled, closeModal }) {
  const DFL = window.DFL;
  const presets = staged?.presets || [{ label: "Profile Root", targetMode: "profile", targetRelPath: "" }];
  const [presetIdx, setPresetIdx] = React.useState(0);
  const [customRel, setCustomRel] = React.useState(presets[0]?.targetRelPath || "");
  const [unwrapTop, setUnwrapTop] = React.useState(true);
  const [committing, setCommitting] = React.useState(false);
  const committedRef = React.useRef(false);

  const selectedPreset = presets[presetIdx] || presets[0];

  const handleCancel = () => {
    if (!committedRef.current && staged?.token) {
      gbDiscardStaged(staged.token).catch(() => {});
    }
    closeModal?.();
  };

  const handleInstall = async () => {
    setCommitting(true);
    try {
      const res = await gbCommitManualInstall(
        community,
        profile,
        staged.token,
        selectedPreset.targetMode || "profile",
        customRel,
        unwrapTop
      );
      if (!res?.ok) throw new Error(res?.error || "Manual extraction failed");
      committedRef.current = true;
      toast("Installed Manually", `${staged.modName} (${res.filesInstalled} files)`);
      closeModal?.();
      await onInstalled?.(res);
    } catch (e) {
      toast("Extract Failed", String(e?.message || e));
    } finally {
      setCommitting(false);
    }
  };

  const entries = staged?.entries || [];

  return h(
    DFL.ModalRoot,
    { onCancel: handleCancel, closeModal: handleCancel },
    h(
      "div",
      { style: { minWidth: "540px", maxWidth: "760px", maxHeight: "78vh", display: "flex", flexDirection: "column", gap: "10px" } },
      h("div", { style: { fontSize: "18px", fontWeight: 700 } }, `Manual Extract — ${staged?.modName || staged?.filename}`),
      h(
        "div",
        { style: { fontSize: "12px", opacity: 0.78 } },
        `${staged?.filename} • ${staged?.totalFiles || 0} files (${formatBytes(staged?.totalBytes || 0)})`
      ),
      staged?.matchedRule
        ? h(
            "div",
            { className: "dt-info-banner", style: { margin: 0 } },
            `Matched rule: ${staged.matchedRule.label} -> ${staged.matchedRule.targetDir}`
          )
        : h(
            "div",
            { className: "dt-warning-banner", style: { margin: 0 } },
            "No JSON routing rule matched this archive. Choose the destination folder below (check the README if included)."
          ),
      h(DFL.DropdownItem, {
        label: "Destination Preset",
        rgOptions: presets.map((p, idx) => ({ data: idx, label: p.label })),
        selectedOption: presetIdx,
        onChange: (o) => {
          const i = Number(o.data);
          setPresetIdx(i);
          setCustomRel(presets[i]?.targetRelPath || "");
        },
      }),
      h(
        DFL.Field,
        {
          label: `Target Subfolder (relative to ${selectedPreset.targetMode === "game" ? "Game Dir" : "Profile Dir"})`,
          childrenLayout: "below",
          childrenContainerWidth: "max",
        },
        h(DFL.TextField, {
          value: customRel,
          placeholder: "e.g. BepInEx/config/CrewBoom (leave blank for root)",
          onChange: (e) => setCustomRel(e?.target?.value ?? ""),
          style: { width: "100%", boxSizing: "border-box" },
        })
      ),
      h(DFL.ToggleField, {
        label: "Strip single top-level wrapper folder",
        description: "Unwraps archives like MyMod_v1/... into the destination directly.",
        checked: unwrapTop,
        onChange: setUnwrapTop,
      }),
      h(
        "div",
        { style: { overflowY: "auto", maxHeight: "34vh", display: "flex", flexDirection: "column", gap: "8px" } },
        h(ScrollableTextBox, {
          label: `Archive Contents (${entries.length}${staged?.totalFiles > entries.length ? ` of ${staged.totalFiles}` : ""})`,
          text: entries.join("\n") || "(empty)",
          maxHeight: "140px",
          fontSize: "11px",
        }),
        staged?.readme &&
          h(ScrollableTextBox, {
            label: "Bundled README",
            text: staged.readme,
            maxHeight: "160px",
            fontSize: "11px",
          })
      ),
      h(
        DFL.Focusable,
        { "flow-children": "horizontal", style: { display: "flex", gap: "10px", justifyContent: "flex-end" } },
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, disabled: committing, onClick: handleCancel }, "Cancel"),
        h(
          DFL.DialogButton,
          { className: "dt-btn-auto", style: { width: "auto", color: "#a4d007" }, disabled: committing, onClick: handleInstall },
          committing ? "Extracting..." : "Extract & Install"
        )
      )
    )
  );
}

function showManualExtract(opts) {
  window.DFL.showModal(h(ManualExtractModal, opts));
}

function GameBananaDetailsModal({ community, profile, modId, onInstallFile, onManualExtract, closeModal }) {
  const DFL = window.DFL;
  const [detail, setDetail] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr("");
    gbGetModDetails(community, profile, modId)
      .then((res) => {
        if (cancelled) return;
        if (!res?.ok) throw new Error(res?.error || "Failed to load GameBanana mod");
        setDetail(res);
      })
      .catch((e) => {
        if (!cancelled) setErr(String(e?.message || e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [community, profile, modId]);

  const files = detail?.files || [];

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h(
      "div",
      { style: { minWidth: "520px", maxWidth: "740px", maxHeight: "76vh", display: "flex", flexDirection: "column", gap: "10px" } },
      loading
        ? h("div", { style: { padding: "16px", opacity: 0.85 } }, "Loading GameBanana mod...")
        : err
        ? h("div", { className: "dt-warning-banner" }, err)
        : detail && [
            h(
              "div",
              { key: "hdr", style: { display: "flex", gap: "12px", alignItems: "center" } },
              h(ModThumbnail, { src: detail.icon, alt: detail.name, size: 60 }),
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h("div", { style: { fontSize: "19px", fontWeight: 700, wordBreak: "break-word" } }, detail.name),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.78, marginTop: "2px" } },
                  `GameBanana • by ${detail.owner}${detail.version ? ` • v${detail.version}` : ""} • ${formatDownloads(detail.downloads)} DL • ${detail.likes} likes`
                ),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                  [
                    detail.category || null,
                    detail.installed ? `Installed: ${detail.installedFile}` : "Not installed",
                    detail.isObsolete ? "OBSOLETE" : null,
                  ]
                    .filter(Boolean)
                    .join(" • ")
                )
              )
            ),
            h(
              "div",
              { key: "body", style: { overflowY: "auto", maxHeight: "48vh", display: "flex", flexDirection: "column", gap: "10px" } },
              h(
                "div",
                null,
                h("div", { style: { fontSize: "12px", fontWeight: 700, marginBottom: "6px", opacity: 0.85 } }, `Downloadable Files (${files.length})`),
                files.length === 0
                  ? h("div", { style: { fontSize: "12px", opacity: 0.7 } }, "No files attached to this submission.")
                  : files.map((f) =>
                      h(
                        DFL.Focusable,
                        {
                          key: f.fileId,
                          className: "dt-card",
                          focusClassName: "dt-focused",
                          style: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "8px 10px", marginBottom: "6px" },
                        },
                        h(
                          "div",
                          { style: { minWidth: 0, flex: 1 } },
                          h("div", { style: { fontWeight: 600, fontSize: "13px", wordBreak: "break-word" } }, f.filename),
                          h(
                            "div",
                            { style: { fontSize: "11px", opacity: 0.75, marginTop: "2px" } },
                            [
                              formatBytes(f.fileSize),
                              f.version ? `v${f.version}` : null,
                              f.isArchived ? "Archived" : null,
                              !f.isZip ? "Unsupported (.7z/.rar — .zip only in MVP)" : null,
                            ]
                              .filter(Boolean)
                              .join(" • ")
                          ),
                          f.description && h("div", { style: { fontSize: "11px", opacity: 0.7, marginTop: "2px" } }, f.description)
                        ),
                        h(
                          DFL.Focusable,
                          {
                            "flow-children": "horizontal",
                            style: { display: "flex", gap: "6px", flexShrink: 0 },
                          },
                          f.isZip &&
                            onManualExtract &&
                            h(
                              DFL.DialogButton,
                              {
                                className: "dt-btn-auto",
                                style: { width: "auto" },
                                onClick: () => {
                                  closeModal?.();
                                  onManualExtract(detail.modId, f.fileId, detail.name, f.filename);
                                },
                              },
                              "Manual..."
                            ),
                          h(
                            DFL.DialogButton,
                            {
                              className: "dt-btn-auto",
                              disabled: !f.isZip,
                              style: { width: "auto", color: f.isZip ? "#66c0f4" : undefined },
                              onClick: () => {
                                closeModal?.();
                                onInstallFile?.(detail.modId, f.fileId, detail.name, f.filename, f.fileSize || 0);
                              },
                            },
                            !f.isZip
                              ? "Non-ZIP"
                              : detail.installedFileId === f.fileId
                              ? "Re-queue"
                              : "Add to Queue"
                          )
                        )
                      )
                    )
              ),
              detail.bodyText &&
                h(ScrollableTextBox, {
                  label: "Description",
                  text: detail.bodyText,
                  maxHeight: "240px",
                  fontSize: "11px",
                }),
            ),
          ],
      h(
        DFL.Focusable,
        { "flow-children": "horizontal", style: { display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "4px" } },
        detail?.profileUrl &&
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              onClick: async () => {
                const ok = await copyText(detail.profileUrl);
                toast(ok ? "GameBanana URL copied" : detail.profileUrl);
              },
            },
            "Copy Link"
          ),
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
      )
    )
  );
}

function showGameBananaGameLink(opts) {
  window.DFL.showModal(h(GameBananaGameLinkModal, opts));
}

function showGameBananaDetails(opts) {
  window.DFL.showModal(h(GameBananaDetailsModal, opts));
}

function showTextInput(opts) {
  window.DFL.showModal(h(TextInputModal, opts));
}

function showCodeModal(opts) {
  window.DFL.showModal(h(CodeDisplayModal, opts));
}

function showModDetails(opts) {
  window.DFL.showModal(h(ModDetailsModal, opts));
}

function showUninstallConfirm(opts) {
  window.DFL.showModal(h(UninstallConfirmModal, opts));
}

function confirmAction(title, text, okText, onOK) {
  window.DFL.showModal(
    h(window.DFL.ConfirmModal, {
      strTitle: title,
      strDescription: text,
      strOKButtonText: okText,
      strCancelButtonText: "Cancel",
      onOK,
    })
  );
}

// Always reserves space for both the Steam top bar and the Big Picture bottom footer bar.
const Screen = ({ children }) =>
  h(
    "div",
    {
      style: {
        marginTop: "var(--basicui-header-height, 40px)",
        height:
          "calc(100% - var(--basicui-header-height, 40px) - var(--gamepadui-current-footer-height, 42px))",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      },
    },
    h("style", null, FOCUS_STYLE_CSS),
    children
  );

const ScrollBody = ({ children }) =>
  h(
    "div",
    {
      style: {
        height: "100%",
        overflowY: "auto",
        padding: "4px 2.8vw 112px",
        boxSizing: "border-box",
      },
    },
    h(window.DFL.DialogBody, null, children)
  );

function ProgressBanner({ progress }) {
  if (!progress?.active && !progress?.message) return null;
  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 20;
  return h(
    "div",
    { className: "dt-progress-bar" },
    h("div", null, progress.message || "Working..."),
    h(
      "div",
      { className: "dt-progress-track" },
      h("div", { className: "dt-progress-fill", style: { width: `${pct}%` } })
    )
  );
}

function QueueSummaryBar({ queueState, onOpenDownloads }) {
  if (!queueState) return null;
  const active = queueState.activeCount || 0;
  const queued = queueState.queuedCount || 0;
  if (active === 0 && queued === 0) return null;
  const speedStr = formatSpeed(queueState.totalSpeedBps);
  const activeJobs = (queueState.jobs || []).filter(
    (j) => j.status === "downloading" || j.status === "installing"
  );
  const avgPct =
    activeJobs.length > 0
      ? Math.round(activeJobs.reduce((acc, j) => acc + (j.percent || 0), 0) / activeJobs.length)
      : 0;
  const summary = [
    `${active} active`,
    queued > 0 ? `${queued} queued` : null,
    speedStr || null,
    activeJobs.length === 1 ? `${activeJobs[0].title}: ${activeJobs[0].message}` : null,
  ]
    .filter(Boolean)
    .join(" • ");

  return h(
    "div",
    {
      className: "dt-progress-bar",
      style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", cursor: "pointer" },
      onClick: onOpenDownloads,
    },
    h(
      "div",
      { style: { flex: 1, minWidth: 0 } },
      h(
        "div",
        { style: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } },
        `Downloads: ${summary}`
      ),
      h(
        "div",
        { className: "dt-progress-track" },
        h("div", { className: "dt-progress-fill", style: { width: `${Math.max(4, avgPct)}%` } })
      )
    ),
    h(
      window.DFL.DialogButton,
      {
        className: "dt-btn-auto",
        style: { width: "auto", padding: "4px 12px", fontSize: "12px" },
        onClick: (e) => {
          e?.stopPropagation?.();
          onOpenDownloads?.();
        },
      },
      "View Queue"
    )
  );
}

function WarningBanner({ text }) {
  if (!text) return null;
  return h("div", { className: "dt-warning-banner" }, text);
}

function PaginationRow({ page, totalPages, loading, onPageChange }) {
  const DFL = window.DFL;
  if (!totalPages || totalPages <= 1) return null;
  return h(
    DFL.Field,
    {
      label: `Page ${page} of ${totalPages}`,
      childrenContainerWidth: "fixed",
    },
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", alignItems: "center" },
      },
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          disabled: page <= 1 || loading,
          style: { width: "auto", minWidth: "100px" },
          onClick: () => onPageChange(Math.max(1, page - 1)),
        },
        "Previous"
      ),
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          disabled: page >= totalPages || loading,
          style: { width: "auto", minWidth: "100px" },
          onClick: () => onPageChange(Math.min(totalPages, page + 1)),
        },
        "Next"
      )
    )
  );
}

// --- 04_sidebar.js ---
// ==================== Quick Access Menu (QAM) ====================
function SidebarContent() {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [boot, setBoot] = useState(null);
  const [community, setCommunity] = useState("");
  const [gameState, setGameState] = useState(null);
  const [queueState, setQueueState] = useState(null);
  const [busy, setBusy] = useState("");

  const loadAll = useCallback(async (requestedCommunity = null) => {
    const b = await getBootstrap();
    setBoot(b);
    if (!b || !b.ok) return;
    const chosen = requestedCommunity || b.activeCommunity || (b.games[0]?.community ?? "");
    setCommunity(chosen);
    if (chosen) {
      const gs = await getGameState(chosen, false);
      setGameState(gs);
    } else {
      setGameState(null);
    }
  }, []);

  useEffect(() => {
    loadAll();
    getDownloadQueue().then((r) => {
      if (r?.ok) setQueueState(r);
    }).catch(() => {});
  }, [loadAll]);

  const withBusy = async (label, fn) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast("DeckyThunder Error", String(e?.message || e));
    } finally {
      setBusy("");
    }
  };

  if (!boot) {
    return h(
      DFL.PanelSection,
      null,
      h(DFL.PanelSectionRow, null, h(DFL.Field, { label: "Loading DeckyThunder..." }))
    );
  }

  if (!boot.ok) {
    return h(
      DFL.PanelSection,
      { title: "Error" },
      h(DFL.PanelSectionRow, null, h(DFL.Field, { label: "Load failed", description: boot.error }))
    );
  }

  const games = boot.games || [];
  const activeGame = games.find((g) => g.community === community);
  const profiles = gameState?.profiles || activeGame?.profiles || ["Default"];
  const activeProfile = gameState?.activeProfile || activeGame?.activeProfile || "Default";
  const mods = gameState?.mods || [];
  const enabledCount = mods.filter((m) => m.enabled).length;
  const appid = gameState?.appid || activeGame?.appid || "";
  const recPack = gameState?.recommendedLoaderPack;
  const loaderReady = gameState?.launch?.loaderReady ?? true;
  const protonWarn = gameState?.protonStatus?.status === "warning" ? gameState.protonStatus.message : "";
  const autoSync = boot?.uiPrefs?.autoSyncOnProfileSwitch ?? false;

  const currentSteamOpts =
    (appid ? getCurrentSteamLaunchOptions(appid) : "") || gameState?.currentLaunchOptions || "";
  const isModdedActive = isModdedLaunchString(currentSteamOpts);

  return h(
    React.Fragment,
    null,
    h(
      DFL.PanelSection,
      { title: "Game & Profile" },
      games.length === 0
        ? h(
            DFL.PanelSectionRow,
            null,
            h(DFL.Field, {
              label: "No supported Steam games found",
              description: "Install a Thunderstore-supported game in Steam, or check Settings.",
            })
          )
        : [
            h(
              DFL.PanelSectionRow,
              { key: "game-select" },
              h(DFL.DropdownItem, {
                label: "Game",
                disabled: !!busy,
                rgOptions: games.map((g) => ({
                  data: g.community,
                  label: `${g.displayName} (${g.enabledModCount}/${g.modCount})`,
                })),
                selectedOption: community,
                onChange: (opt) =>
                  withBusy("switch", async () => {
                    await setLastCommunity(opt.data);
                    await loadAll(opt.data);
                  }),
              })
            ),
            h(
              DFL.PanelSectionRow,
              { key: "profile-select" },
              h(DFL.DropdownItem, {
                label: "Profile",
                description: `${enabledCount} of ${mods.length} mods enabled${gameState?.updatesChecked && gameState?.updatesCount ? ` • ${gameState.updatesCount} updates` : ""}${autoSync ? " • Auto-sync ON" : ""}`,
                disabled: !!busy || !community,
                rgOptions: profiles.map((p) => ({ data: p, label: p })),
                selectedOption: activeProfile,
                onChange: (opt) =>
                  withBusy("profile", async () => {
                    const r = await selectProfile(community, opt.data);
                    if (!r.ok) throw new Error(r.error);
                    if (r.syncedLaunchOptions && r.appid) {
                      setSteamLaunchOptions(r.appid, r.syncedLaunchOptions);
                    }
                    await loadAll(community);
                    toast(
                      "Profile Selected",
                      `${activeGame?.displayName || community}: ${opt.data}${r.syncedLaunchOptions ? " (Steam args synced)" : ""}`
                    );
                  }),
              })
            ),
            h(
              DFL.PanelSectionRow,
              { key: "profile-create" },
              h(
                DFL.ButtonItem,
                {
                  layout: "below",
                  disabled: !!busy || !community,
                  description: "Quickly add & switch to a new profile",
                  onClick: () =>
                    showTextInput({
                      title: "New Profile",
                      description: `Create a profile for ${activeGame?.displayName || community}:`,
                      placeholder: "Profile name (e.g. Testing)",
                      okText: "Create",
                      onOK: (name) => {
                        const trimmed = (name || "").trim();
                        if (!trimmed) return;
                        withBusy("profile-create", async () => {
                          const r = await createProfile(community, trimmed);
                          if (!r.ok) throw new Error(r.error);
                          if (r.syncedLaunchOptions && r.appid) {
                            setSteamLaunchOptions(r.appid, r.syncedLaunchOptions);
                          }
                          await loadAll(community);
                          toast("Profile Created", `${r.activeProfile || trimmed}`);
                        });
                      },
                    }),
                },
                busy === "profile-create" ? "Creating..." : "New Profile"
              )
            ),
            !loaderReady &&
              recPack?.fullName &&
              h(
                DFL.PanelSectionRow,
                { key: "install-loader" },
                h(
                  DFL.ButtonItem,
                  {
                    layout: "below",
                    disabled: !!busy,
                    description: `Loader not ready — install ${recPack.fullName}`,
                    onClick: () =>
                      withBusy("loader", async () => {
                        const r = await installMod(community, activeProfile, recPack.fullName, recPack.version || null);
                        if (!r.ok) throw new Error(r.error);
                        await loadAll(community);
                        toast("Loader Installed", recPack.fullName);
                      }),
                  },
                  busy === "loader" ? "Installing Loader..." : `Install ${recPack.fullName.split("-").pop()}`
                )
              ),
          ]
    ),

    community &&
      h(
        DFL.PanelSection,
        { title: "Steam Launch" },
        protonWarn &&
          h(
            DFL.PanelSectionRow,
            null,
            h(DFL.Field, {
              label: "Proton Warning",
              description: protonWarn,
            })
          ),
        h(
          DFL.PanelSectionRow,
          null,
          h(DFL.Field, {
            label: "Steam Launch Mode",
            description: isModdedActive
              ? `Modded args set in Steam (${activeProfile})`
              : "Vanilla (unmodded launch options)",
          })
        ),
        h(
          DFL.PanelSectionRow,
          null,
          h(
            DFL.ButtonItem,
            {
              layout: "below",
              disabled: !!busy,
              description: "Sync shims, set launch args, and start game now",
              onClick: () =>
                withBusy("launch", async () => {
                  const prep = await applyModdedArgsToSteam(community, activeProfile, appid);
                  DFL.Navigation?.CloseSideMenus?.();
                  const launched = launchSteamGame(appid);
                  if (prep.warnings?.length) {
                    toast("Modded Launch Warning", prep.warnings[0]);
                  } else if (launched) {
                    toast("Launching Modded", `${activeGame?.displayName} [${activeProfile}]`);
                  } else {
                    toast("Launch Args Applied", "Opened game page — press Play to launch");
                  }
                }),
            },
            busy === "launch" ? "Preparing..." : `Launch Modded (${activeProfile})`
          )
        ),
        h(
          DFL.PanelSectionRow,
          null,
          h(
            DFL.ButtonItem,
            {
              layout: "below",
              disabled: !!busy,
              description: "Merge mod args into Steam Launch Options (keeps lsfg/custom args)",
              onClick: () =>
                withBusy("apply", async () => {
                  const prep = await applyModdedArgsToSteam(community, activeProfile, appid);
                  await loadAll(community);
                  toast(
                    "Steam Launch Args Applied",
                    prep.warnings?.[0] || `Ready for ${activeProfile}`
                  );
                }),
            },
            busy === "apply" ? "Applying..." : "Apply Modded Args to Steam"
          )
        ),
        h(
          DFL.PanelSectionRow,
          null,
          h(
            DFL.ButtonItem,
            {
              layout: "below",
              disabled: !!busy || !isModdedActive,
              description: "Remove only DeckyThunder's mod args (keeps lsfg/custom args)",
              onClick: () =>
                withBusy("vanilla", async () => {
                  const r = await restoreSteamLaunch(String(appid), currentSteamOpts, community);
                  if (!r.ok) throw new Error(r.error);
                  setSteamLaunchOptions(appid, r?.restored ?? "");
                  await loadAll(community);
                  toast("Mod Args Removed", activeGame?.displayName || community);
                }),
            },
            "Remove Modded Args"
          )
        ),
        h(
          DFL.PanelSectionRow,
          null,
          h(
            DFL.ButtonItem,
            {
              layout: "below",
              disabled: !!busy,
              onClick: () =>
                withBusy("copy", async () => {
                  const prep = await prepareLaunch(community, activeProfile, currentSteamOpts);
                  if (!prep.ok) throw new Error(prep.error);
                  const ok = await copyText(prep.launchOptions);
                  if (ok) toast("Launch Options Copied");
                  showCodeModal({
                    title: `Launch Options (${activeProfile})`,
                    subtitle: `Mode: ${prep.mode} | Loader ready: ${(prep.loaderReady ?? prep.preloaderExists) ? "Yes" : "No"}`,
                    value: prep.launchOptions,
                    warnings: prep.warnings || [],
                  });
                }),
            },
            "View / Copy Launch Args"
          )
        )
      ),

    h(
      DFL.PanelSection,
      { title: "Manager" },
      h(
        DFL.PanelSectionRow,
        null,
        h(
          DFL.ButtonItem,
          {
            layout: "below",
            description: "Browse mods, view logs, manage profiles & share codes",
            onClick: () => {
              DFL.Navigation?.Navigate?.(FULL_ROUTE);
              DFL.Navigation?.CloseSideMenus?.();
            },
          },
          "Open Full Mod Manager"
        )
      ),
      (queueState?.activeCount || 0) + (queueState?.queuedCount || 0) > 0 &&
        h(
          DFL.PanelSectionRow,
          null,
          h(DFL.Field, {
            label: "Active Downloads",
            description: `${queueState.activeCount || 0} active, ${queueState.queuedCount || 0} queued${queueState.totalSpeedBps ? ` (${formatSpeed(queueState.totalSpeedBps)})` : ""}`,
          })
        ),
      h(
        DFL.PanelSectionRow,
        null,
        h(DFL.Field, {
          label: "Shared r2modman Folder",
          description: boot.dataDir,
        })
      ),
      h(
        DFL.PanelSectionRow,
        null,
        h(DFL.Field, {
          label: "DeckyThunder Version",
          description: `v${boot.pluginVersion || "0.4.0"}`,
        })
      )
    )
  );
}

// --- 05_tab_installed.js ---
function InstalledModsTab({
  community,
  gameState,
  uiPrefs,
  busy,
  runTask,
  onRefresh,
  onUpdateUiPrefs,
  checkingUpdates,
  onCheckUpdates,
  onQueueChanged,
}) {
  const DFL = window.DFL;
  const [filter, setFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");

  const mods = gameState?.mods || [];
  const gbMods = gameState?.gbMods || [];
  const profile = gameState?.activeProfile || "Default";
  const updatesCount = gameState?.updatesCount ?? mods.filter((m) => m.hasUpdate).length;
  const updatesChecked = gameState?.updatesChecked ?? false;
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";
  const recPack = gameState?.recommendedLoaderPack;
  const loaderReady = gameState?.launch?.loaderReady ?? true;
  const protonWarn = gameState?.protonStatus?.status === "warning" ? gameState.protonStatus.message : "";

  const q = filter.trim().toLowerCase();
  const visible = mods.filter((m) => {
    if (statusFilter === "enabled" && !m.enabled) return false;
    if (statusFilter === "disabled" && m.enabled) return false;
    if (statusFilter === "updates" && !m.hasUpdate) return false;
    if (!q) return true;
    return (
      m.displayName.toLowerCase().includes(q) ||
      m.name.toLowerCase().includes(q) ||
      m.authorName.toLowerCase().includes(q)
    );
  });

  const handleUninstallClick = async (m) => {
    try {
      const impact = await getUninstallImpact(community, profile, m.name);
      showUninstallConfirm({
        mod: m,
        profile,
        impact: impact?.ok ? impact : { dependents: [], removableOrphans: [] },
        onConfirm: (removeOrphans) =>
          runTask(`rm-${m.name}`, async () => {
            const r = await uninstallMod(community, profile, m.name, removeOrphans);
            if (!r.ok) throw new Error(r.error);
            const removedCount = r.removedAll?.length || 1;
            toast(
              "Mod Uninstalled",
              removedCount > 1
                ? `${m.displayName} (+${removedCount - 1} unused dependencies)`
                : m.displayName
            );
            await onRefresh();
          }),
      });
    } catch (e) {
      toast("Uninstall Check Failed", String(e?.message || e));
    }
  };

  const openDetails = (m) => {
    showModDetails({
      community,
      profile,
      fullName: m.name,
      onInstallVersion: (fn, ver) =>
        runTask(`inst-${fn}`, async () => {
          const r = await installMod(community, profile, fn, ver);
          if (!r.ok) throw new Error(r.error);
          toast("Version Installed", formatBatchSummary(`${fn} -> v${ver}`, r));
          await onRefresh();
        }),
    });
  };

  const renderModActions = (m, compact = false) =>
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: compact ? "wrap" : "nowrap" },
      },
      m.hasUpdate &&
        h(
          DFL.DialogButton,
          {
            className: compact ? undefined : "dt-btn-auto",
            disabled: !!busy,
            style: {
              width: compact ? undefined : "auto",
              minWidth: compact ? "96px" : "112px",
              flex: compact ? "1 1 100%" : "0 0 auto",
              color: "#66c0f4",
            },
            onClick: () =>
              runTask(`upd-${m.name}`, async () => {
                const r = await installMod(community, profile, m.name, m.latestVersion);
                if (!r.ok) throw new Error(r.error);
                toast("Mod Updated", formatBatchSummary(`${m.displayName} -> v${m.latestVersion}`, r));
                await onRefresh();
              }),
          },
          busy === `upd-${m.name}` ? "Updating..." : `Update -> ${m.latestVersion}`
        ),
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: {
            width: compact ? undefined : "auto",
            minWidth: compact ? "74px" : "80px",
            flex: compact ? "1 1 0" : "0 0 auto",
          },
          onClick: () => openDetails(m),
        },
        "Details"
      ),
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: {
            width: compact ? undefined : "auto",
            minWidth: compact ? "86px" : "96px",
            flex: compact ? "1 1 0" : "0 0 auto",
            color: m.enabled ? "#a4d007" : "#bbb",
          },
          onClick: () =>
            runTask(`toggle-${m.name}`, async () => {
              const r = await toggleMod(community, profile, m.name, !m.enabled);
              if (!r.ok) throw new Error(r.error);
              await onRefresh();
            }),
        },
        m.enabled ? "Enabled" : "Disabled"
      ),
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: {
            width: compact ? undefined : "auto",
            minWidth: compact ? "80px" : "86px",
            flex: compact ? "1 1 0" : "0 0 auto",
          },
          onClick: () => handleUninstallClick(m),
        },
        "Remove"
      )
    );

  return h(
    ScrollBody,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(
        DFL.DialogControlsSectionHeader,
        null,
        `Profile "${profile}" — ${mods.length} Installed${updatesCount ? ` (${updatesCount} updates)` : ""}`
      ),
      protonWarn && h(WarningBanner, { text: protonWarn }),
      !loaderReady &&
        recPack?.fullName &&
        h(
          DFL.Field,
          {
            label: `Modloader Not Ready (${gameState?.packageLoader || "loader"})`,
            description: `Recommended pack: ${recPack.fullName}${recPack.version ? ` v${recPack.version}` : ""}`,
            childrenContainerWidth: "fixed",
          },
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              disabled: !!busy,
              style: { width: "auto", color: "#66c0f4" },
              onClick: () =>
                runTask("install-loader-pack", async () => {
                  const r = await installMod(community, profile, recPack.fullName, recPack.version || null);
                  if (!r.ok) throw new Error(r.error);
                  toast("Loader Pack Installed", formatBatchSummary(recPack.fullName, r));
                  await onRefresh();
                }),
            },
            busy === "install-loader-pack" ? "Installing..." : "Install Loader Pack"
          )
        ),
      h(
        DFL.Field,
        {
          label: updatesCount > 0
            ? `${updatesCount} Mod Update${updatesCount === 1 ? "" : "s"} Available`
            : updatesChecked
            ? "All Mods Up to Date"
            : "Update Check Pending",
          description: updatesCount > 0
            ? "Updates all outdated mods in this profile to their latest Thunderstore releases."
            : "Check Thunderstore for newer releases of installed mods.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.Focusable,
          {
            "flow-children": "horizontal",
            style: { display: "flex", gap: "8px", alignItems: "center" },
          },
          updatesCount > 0 &&
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                disabled: !!busy,
                style: { width: "auto", minWidth: "130px", color: "#66c0f4" },
                onClick: () =>
                  runTask("update-all", async () => {
                    toast("Updating Mods...", `Checking and updating ${updatesCount} mod(s)`);
                    const r = await updateAllMods(community, profile, false);
                    if (!r.ok) throw new Error(r.error);
                    toast(
                      "Update All Complete",
                      formatBatchSummary(`${r.updatedCount || 0} updated in "${profile}"`, r)
                    );
                    await onRefresh();
                  }),
              },
              busy === "update-all" ? "Updating..." : `Update All (${updatesCount})`
            ),
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              disabled: !!busy || checkingUpdates,
              style: { width: "auto", minWidth: "120px" },
              onClick: () => onCheckUpdates(true),
            },
            checkingUpdates ? "Checking..." : "Check Updates"
          )
        )
      ),
      mods.length > 0 &&
        h(
          DFL.Field,
          {
            label: "Bulk Toggle Mods",
            description: "Enable or disable all plugins at once (keeps modloader pack active).",
            childrenContainerWidth: "fixed",
          },
          h(
            DFL.Focusable,
            {
              "flow-children": "horizontal",
              style: { display: "flex", gap: "8px", alignItems: "center" },
            },
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                disabled: !!busy,
                style: { width: "auto", minWidth: "110px" },
                onClick: () =>
                  runTask("enable-all", async () => {
                    const r = await setAllModsEnabled(community, profile, true);
                    if (!r.ok) throw new Error(r.error);
                    toast("Mods Enabled", `Enabled ${r.changedCount || 0} mod(s) in "${profile}".`);
                    await onRefresh();
                  }),
              },
              busy === "enable-all" ? "Enabling..." : "Enable All"
            ),
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                disabled: !!busy,
                style: { width: "auto", minWidth: "110px" },
                onClick: () =>
                  runTask("disable-all", async () => {
                    const r = await setAllModsEnabled(community, profile, false);
                    if (!r.ok) throw new Error(r.error);
                    toast("Mods Disabled", `Disabled ${r.changedCount || 0} mod(s) in "${profile}".`);
                    await onRefresh();
                  }),
              },
              busy === "disable-all" ? "Disabling..." : "Disable All"
            )
          )
        ),
      h(
        DFL.Field,
        {
          label: "Filter installed mods",
          description: filter || statusFilter !== "all" ? `Showing ${visible.length} of ${mods.length}` : undefined,
          childrenLayout: "below",
          childrenContainerWidth: "max",
        },
        h(
          DFL.Focusable,
          {
            "flow-children": "horizontal",
            style: { display: "flex", gap: "8px", width: "100%", alignItems: "center" },
          },
          h(
            "div",
            { className: "dt-search-wrap", style: { flex: "1 1 0%", minWidth: "180px" } },
            h(DFL.TextField, {
              value: filter,
              placeholder: "Filter by name or author...",
              onChange: (e) => setFilter(e?.target?.value ?? ""),
              style: { width: "100%", boxSizing: "border-box" },
            })
          ),
          filter &&
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto", flex: "0 0 auto", minWidth: "84px" },
                onClick: () => setFilter(""),
              },
              "Clear"
            )
        )
      ),
      h(DFL.DropdownItem, {
        label: "Status Filter",
        rgOptions: [
          { data: "all", label: "All Installed Mods" },
          { data: "updates", label: `Updates Available (${updatesCount})` },
          { data: "enabled", label: "Enabled Only" },
          { data: "disabled", label: "Disabled Only" },
        ],
        selectedOption: statusFilter,
        onChange: (o) => setStatusFilter(o.data),
      }),
      h(DFL.DropdownItem, {
        label: "Layout",
        rgOptions: [
          { data: "list", label: "List View" },
          { data: "grid", label: "Grid View" },
        ],
        selectedOption: viewMode,
        onChange: (o) => onUpdateUiPrefs({ viewMode: o.data }),
      }),
      h(DFL.ToggleField, {
        label: "Show Mod Thumbnails",
        checked: showThumbs,
        onChange: (val) => onUpdateUiPrefs({ showThumbnails: val }),
      })
    ),

    h(
      DFL.DialogControlsSection,
      null,
      visible.length === 0
        ? h(DFL.Field, {
            label: mods.length === 0 ? "No mods installed in this profile" : "No matching mods",
            description:
              mods.length === 0
                ? "Switch to the Browse Thunderstore tab or import a share code in Profiles."
                : "Clear your filter to see all installed mods.",
            focusable: true,
          })
        : viewMode === "grid"
        ? h(
            DFL.Focusable,
            {
              style: {
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: "12px",
                marginTop: "6px",
              },
            },
            visible.map((m) =>
              h(
                DFL.Focusable,
                {
                  key: m.name,
                  className: "dt-card",
                  focusClassName: "dt-focused",
                },
                h(
                  "div",
                  { style: { display: "flex", gap: "10px", alignItems: "flex-start" } },
                  showThumbs && h(ModThumbnail, { src: m.icon, alt: m.displayName, size: 52 }),
                  h(
                    "div",
                    { style: { minWidth: 0, flex: 1 } },
                    h(
                      "div",
                      { style: { fontWeight: 700, fontSize: "14px", wordBreak: "break-word" } },
                      m.displayName
                    ),
                    h(
                      "div",
                      { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                      `v${m.version}${m.hasUpdate ? ` -> v${m.latestVersion}` : ""} • by ${m.authorName || "Unknown"}`
                    )
                  )
                ),
                h(
                  "div",
                  {
                    style: {
                      fontSize: "12px",
                      opacity: 0.85,
                      lineHeight: 1.35,
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    },
                  },
                  m.description || m.name
                ),
                renderModActions(m, true)
              )
            )
          )
        : visible.map((m) =>
            h(
              DFL.Field,
              {
                key: m.name,
                label: h(
                  "div",
                  { style: { display: "flex", alignItems: "center", gap: "10px" } },
                  showThumbs && h(ModThumbnail, { src: m.icon, alt: m.displayName, size: 42 }),
                  h(
                    "span",
                    null,
                    `${m.displayName} v${m.version}${m.hasUpdate ? ` (Update: v${m.latestVersion})` : ""}`
                  )
                ),
                description: `by ${m.authorName || "Unknown"} — ${m.description || m.name}`,
                childrenContainerWidth: "fixed",
              },
              renderModActions(m, false)
            )
          )
    ),

    gbMods.length > 0 &&
      h(
        DFL.DialogControlsSection,
        null,
        h(DFL.DialogControlsSectionHeader, null, `GameBanana Mods (${gbMods.length}) — local to this profile`),
        gbMods.map((gm) =>
          h(
            DFL.Field,
            {
              key: `gb-${gm.modId}`,
              label: h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: "10px" } },
                showThumbs && h(ModThumbnail, { src: gm.icon, alt: gm.name, size: 42 }),
                h("span", null, `[GB] ${gm.name}${gm.version ? ` v${gm.version}` : ""}`)
              ),
              description: `by ${gm.authorName || "Unknown"} • ${gm.filename} (${gm.fileCount || 0} files)`,
              childrenContainerWidth: "fixed",
            },
            h(
              DFL.Focusable,
              {
                "flow-children": "horizontal",
                style: { display: "flex", alignItems: "center", gap: "8px" },
              },
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  disabled: !!busy,
                  style: { width: "auto", minWidth: "78px" },
                  onClick: () =>
                    showGameBananaDetails({
                      community,
                      profile,
                      modId: gm.modId,
                      onInstallFile: async (mid, fid, name, fname, fsize) => {
                        const r = await gbQueueInstall(community, profile, mid, fid, name, fname, fsize || 0);
                        if (!r?.ok) {
                          toast("Queue Failed", r?.error || "Unknown error");
                          return;
                        }
                        toast(r.alreadyQueued ? "Already in Queue" : "Added to Queue", `${name} (${fname})`);
                        await onQueueChanged?.();
                      },
                      onManualExtract: (mid, fid, name, fname) =>
                        runTask(`gb-stage-${mid}`, async () => {
                          toast("Downloading to Inspect...", fname);
                          const staged = await gbStageInspect(community, profile, mid, fid);
                          if (!staged?.ok) throw new Error(staged?.error || "Failed to inspect archive");
                          showManualExtract({
                            community,
                            profile,
                            staged,
                            onInstalled: () => onRefresh(),
                          });
                        }),
                    }),
                },
                "Details"
              ),
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  disabled: !!busy,
                  style: { width: "auto", minWidth: "92px", color: gm.enabled ? "#a4d007" : "#bbb" },
                  onClick: () =>
                    runTask(`gb-tog-${gm.modId}`, async () => {
                      const r = await gbToggleMod(community, profile, gm.modId, !gm.enabled);
                      if (!r.ok) throw new Error(r.error);
                      await onRefresh();
                    }),
                },
                gm.enabled ? "Enabled" : "Disabled"
              ),
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  disabled: !!busy,
                  style: { width: "auto", minWidth: "84px" },
                  onClick: () =>
                    confirmAction(
                      "Remove GameBanana Mod",
                      `Remove ${gm.name} from profile "${profile}"? User config files will be preserved.`,
                      "Remove",
                      () =>
                        runTask(`gb-rm-${gm.modId}`, async () => {
                          const r = await gbUninstallMod(community, profile, gm.modId);
                          if (!r.ok) throw new Error(r.error);
                          toast("GameBanana Mod Removed", gm.name);
                          await onRefresh();
                        })
                    ),
                },
                "Remove"
              )
            )
          )
        )
      )
  );
}

// --- 06_tab_browse.js ---
function GameBananaBrowseSection({ community, gameState, uiPrefs, busy, runTask, onRefresh, onUpdateUiPrefs, onQueueChanged }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;
  const profile = gameState?.activeProfile || "Default";
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";

  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [sortBy, setSortBy] = useState("downloads");
  const [categoryId, setCategoryId] = useState("");
  const [showNsfw, setShowNsfw] = useState(false);
  const [page, setPage] = useState(1);
  const [gbGame, setGbGame] = useState(gameState?.gbGame || null);
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setGbGame(gameState?.gbGame || null);
    setPage(1);
    setCategoryId("");
  }, [community, gameState?.gbGame?.gameId]);

  const loadCatalog = useCallback(
    async (targetPage = page, targetQuery = appliedQuery) => {
      if (!community) return;
      setLoading(true);
      try {
        const res = await gbBrowseMods(
          community,
          profile,
          targetQuery,
          sortBy,
          categoryId,
          targetPage,
          viewMode === "grid" ? 18 : 15,
          showNsfw
        );
        if (res?.ok && res.gbGame) setGbGame(res.gbGame);
        setCatalog(res);
      } catch (e) {
        setCatalog({ ok: false, error: String(e) });
      } finally {
        setLoading(false);
      }
    },
    [community, profile, sortBy, categoryId, showNsfw, viewMode, page, appliedQuery]
  );

  // Auto-match once when switching to GameBanana on an unlinked game
  useEffect(() => {
    if (!community || gbGame?.gameId) return;
    let cancelled = false;
    setLoading(true);
    gbMatchGame(community, null)
      .then((res) => {
        if (cancelled) return;
        if (res?.ok && res.selected) {
          setGbGame(res.selected);
        } else {
          setCatalog({ ok: true, needsLink: true, items: [], categories: [], total: 0, page: 1, totalPages: 1 });
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [community, gbGame?.gameId]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (query !== appliedQuery) {
        setPage(1);
        setAppliedQuery(query);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query, appliedQuery]);

  useEffect(() => {
    if (gbGame?.gameId) {
      loadCatalog(page, appliedQuery);
    }
  }, [community, profile, gbGame?.gameId, sortBy, categoryId, showNsfw, viewMode, page, appliedQuery]);

  const openLinkModal = () => {
    showGameBananaGameLink({
      community,
      displayName: gameState?.displayName || community,
      currentGame: gbGame,
      onLinked: (selected) => {
        setGbGame(selected);
        setCategoryId("");
        setPage(1);
        onRefresh();
      },
    });
  };

  const openDetails = (item) => {
    showGameBananaDetails({
      community,
      profile,
      modId: item.modId,
      onInstallFile: async (mid, fid, name, fname, fsize) => {
        const r = await gbQueueInstall(community, profile, mid, fid, name, fname, fsize || 0);
        if (!r?.ok) {
          toast("Queue Failed", r?.error || "Unknown error");
          return;
        }
        toast(
          r.alreadyQueued ? "Already in Queue" : "Added to Download Queue",
          `${name} (${fname})`
        );
        await onQueueChanged?.();
      },
      onManualExtract: (mid, fid, name, fname) =>
        runTask(`gb-stage-${mid}`, async () => {
          toast("Downloading to Inspect...", fname);
          const staged = await gbStageInspect(community, profile, mid, fid);
          if (!staged?.ok) throw new Error(staged?.error || "Failed to inspect archive");
          showManualExtract({
            community,
            profile,
            staged,
            onInstalled: async () => {
              await onRefresh();
              await loadCatalog(page, appliedQuery);
            },
          });
        }),
    });
  };

  const items = catalog?.items || [];
  const categories = catalog?.categories || [];

  const renderActions = (item, compact = false) =>
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "8px", alignItems: "center", width: compact ? "100%" : "auto" },
      },
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: compact ? { flex: "1 1 0", color: "#66c0f4" } : { width: "auto", minWidth: "128px", color: "#66c0f4" },
          onClick: () => openDetails(item),
        },
        busy === `gb-inst-${item.modId}`
          ? "Installing..."
          : item.installed
          ? "Files / Reinstall"
          : "Details / Files"
      )
    );

  return h(
    React.Fragment,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(
        DFL.Field,
        {
          label: gbGame ? `GameBanana Game: ${gbGame.name}` : "GameBanana Game Not Linked",
          description: gbGame
            ? `ID ${gbGame.gameId} — .zip installs are supported in MVP (.7z/.rar flagged in file picker)`
            : "Link this Steam game to its GameBanana page to browse and install mods.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
            className: "dt-btn-auto",
            style: { width: "auto" },
            disabled: !!busy,
            onClick: openLinkModal,
          },
          gbGame ? "Change Game" : "Link Game"
        )
      ),
      gbGame && [
        h(
          DFL.Field,
          {
            key: "gb-search",
            label: "Search GameBanana",
            childrenLayout: "below",
            childrenContainerWidth: "max",
          },
          h(
            DFL.Focusable,
            {
              "flow-children": "horizontal",
              style: { display: "flex", gap: "8px", width: "100%", alignItems: "center" },
            },
            h(
              "div",
              { className: "dt-search-wrap", style: { flex: "1 1 0%", minWidth: "180px" } },
              h(DFL.TextField, {
                value: query,
                placeholder: "Search GameBanana mods...",
                onChange: (e) => setQuery(e?.target?.value ?? ""),
                onKeyDown: (e) => {
                  if (e.key === "Enter") {
                    setPage(1);
                    setAppliedQuery(query);
                  }
                },
                style: { width: "100%", boxSizing: "border-box" },
              })
            ),
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto", minWidth: "96px" },
                onClick: () => {
                  setPage(1);
                  setAppliedQuery(query);
                },
              },
              "Search"
            ),
            (appliedQuery || query) &&
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  style: { width: "auto", minWidth: "84px" },
                  onClick: () => {
                    setQuery("");
                    setPage(1);
                    setAppliedQuery("");
                  },
                },
                "Clear"
              )
          )
        ),
        !appliedQuery &&
          h(DFL.DropdownItem, {
            key: "gb-cat",
            label: "Category",
            rgOptions: [
              { data: "", label: "All Categories" },
              ...categories.map((c) => ({ data: c.id, label: `${c.name} (${c.count})` })),
            ],
            selectedOption: categoryId,
            onChange: (o) => {
              setPage(1);
              setCategoryId(o.data);
            },
          }),
        !appliedQuery &&
          h(DFL.DropdownItem, {
            key: "gb-sort",
            label: "Sort By",
            rgOptions: [
              { data: "downloads", label: "Most Downloaded" },
              { data: "rating", label: "Most Liked" },
              { data: "updated", label: "Recently Updated" },
              { data: "newest", label: "Newest" },
              { data: "views", label: "Most Viewed" },
            ],
            selectedOption: sortBy,
            onChange: (o) => {
              setPage(1);
              setSortBy(o.data);
            },
          }),
        h(DFL.DropdownItem, {
          key: "gb-layout",
          label: "Layout",
          rgOptions: [
            { data: "list", label: "List View" },
            { data: "grid", label: "Grid View" },
          ],
          selectedOption: viewMode,
          onChange: (o) => {
            setPage(1);
            onUpdateUiPrefs({ viewMode: o.data });
          },
        }),
        h(DFL.ToggleField, {
          key: "gb-thumbs",
          label: "Show Mod Thumbnails",
          checked: showThumbs,
          onChange: (val) => onUpdateUiPrefs({ showThumbnails: val }),
        }),
        h(DFL.ToggleField, {
          key: "gb-nsfw",
          label: "Show Rated / NSFW Submissions",
          checked: showNsfw,
          onChange: (val) => {
            setPage(1);
            setShowNsfw(val);
          },
        }),
      ]
    ),

    gbGame &&
      h(
        DFL.DialogControlsSection,
        null,
        h(
          DFL.DialogControlsSectionHeader,
          null,
          loading
            ? "Fetching GameBanana mods..."
            : catalog?.ok
            ? `${catalog.total} submissions (Page ${catalog.page} of ${catalog.totalPages})`
            : "GameBanana Catalog"
        ),
        catalog && !catalog.ok && h(DFL.Field, { label: "Failed to load GameBanana", description: catalog.error }),
        catalog?.ok &&
          h(PaginationRow, {
            page: catalog.page,
            totalPages: catalog.totalPages,
            loading,
            onPageChange: (p) => setPage(p),
          }),
        items.length === 0 &&
          !loading &&
          catalog?.ok &&
          h(DFL.Field, {
            label: "No mods matched your filters",
            description: "Try clearing search or enabling rated/NSFW submissions.",
            focusable: true,
          }),
        viewMode === "grid"
          ? h(
              DFL.Focusable,
              {
                style: {
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                  gap: "12px",
                  margin: "8px 0",
                },
              },
              items.map((item) =>
                h(
                  DFL.Focusable,
                  { key: item.modId, className: "dt-card", focusClassName: "dt-focused" },
                  h(
                    "div",
                    { style: { display: "flex", gap: "10px", alignItems: "flex-start" } },
                    showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 56 }),
                    h(
                      "div",
                      { style: { minWidth: 0, flex: 1 } },
                      h("div", { style: { fontWeight: 700, fontSize: "14px", wordBreak: "break-word" } }, item.name),
                      h(
                        "div",
                        { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                        `${item.version ? `v${item.version} • ` : ""}${item.owner}`
                      ),
                      h(
                        "div",
                        { style: { fontSize: "11px", opacity: 0.65, marginTop: "2px" } },
                        `${formatDownloads(item.downloads)} DL • ${item.likes} likes${item.category ? ` • ${item.category}` : ""}`
                      )
                    )
                  ),
                  item.installed &&
                    h(
                      "div",
                      { style: { fontSize: "11px", color: "#a4d007" } },
                      `Installed: ${item.installedFile}`
                    ),
                  renderActions(item, true)
                )
              )
            )
          : items.map((item) =>
              h(
                DFL.Field,
                {
                  key: item.modId,
                  label: h(
                    "div",
                    { style: { display: "flex", alignItems: "center", gap: "10px" } },
                    showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 48 }),
                    h(
                      "div",
                      null,
                      h("div", { style: { fontWeight: 600 } }, item.name),
                      h(
                        "div",
                        { style: { fontSize: "12px", opacity: 0.72 } },
                        `${item.version ? `v${item.version} • ` : ""}by ${item.owner} • ${formatDownloads(item.downloads)} DL • ${item.likes} likes${item.category ? ` • ${item.category}` : ""}`
                      )
                    )
                  ),
                  description: item.installed
                    ? `[Installed: ${item.installedFile}] ${item.description || item.profileUrl}`
                    : item.description || item.profileUrl,
                  childrenContainerWidth: "fixed",
                },
                renderActions(item, false)
              )
            ),
        catalog?.ok &&
          h(PaginationRow, {
            page: catalog.page,
            totalPages: catalog.totalPages,
            loading,
            onPageChange: (p) => setPage(p),
          })
      )
  );
}

function BrowseTab({ community, gameState, uiPrefs, busy, runTask, onRefresh, onUpdateUiPrefs, onQueueChanged }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;
  const profile = gameState?.activeProfile || "Default";
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";
  const includeDeprecated = uiPrefs?.includeDeprecated ?? false;

  const [source, setSource] = useState("thunderstore");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [sortBy, setSortBy] = useState("downloads");
  const [category, setCategory] = useState("");
  const [filterMode, setFilterMode] = useState("all");
  const [showNsfw, setShowNsfw] = useState(false);
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadCatalog = useCallback(
    async (targetPage = page, targetQuery = appliedQuery, force = false) => {
      if (!community || source !== "thunderstore") return;
      setLoading(true);
      try {
        const res = await browseMods(
          community,
          profile,
          targetQuery,
          sortBy,
          category,
          filterMode,
          targetPage,
          viewMode === "grid" ? 18 : 15,
          showNsfw,
          force,
          includeDeprecated
        );
        setCatalog(res);
      } catch (e) {
        setCatalog({ ok: false, error: String(e) });
      } finally {
        setLoading(false);
      }
    },
    [community, profile, source, sortBy, category, filterMode, showNsfw, includeDeprecated, viewMode, page, appliedQuery]
  );

  useEffect(() => {
    setPage(1);
    setCategory("");
  }, [community]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (query !== appliedQuery) {
        setPage(1);
        setAppliedQuery(query);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query, appliedQuery]);

  useEffect(() => {
    if (source === "thunderstore") {
      loadCatalog(page, appliedQuery, false);
    }
  }, [community, profile, source, sortBy, category, filterMode, showNsfw, includeDeprecated, viewMode, page, appliedQuery]);

  const items = catalog?.items || [];
  const categories = catalog?.categories || [];

  const triggerSearch = () => {
    setPage(1);
    setAppliedQuery(query);
  };

  const installSpecificVersion = (fullName, version, labelName = null) =>
    runTask(`inst-${fullName}`, async () => {
      const r = await installMod(community, profile, fullName, version);
      if (!r.ok) throw new Error(r.error);
      const count = r.installed?.length || 0;
      toast(
        "Installed",
        formatBatchSummary(`${labelName || fullName} v${version} (+${Math.max(0, count - 1)} deps)`, r)
      );
      await onRefresh();
      await loadCatalog(page, appliedQuery, false);
    });

  const openDetails = (item) => {
    showModDetails({
      community,
      profile,
      fullName: item.fullName,
      onInstallVersion: (fn, ver) => installSpecificVersion(fn, ver, item.name),
    });
  };

  const renderActions = (item, compact = false) => {
    const btnLabel =
      busy === `inst-${item.fullName}`
        ? "Installing..."
        : item.hasUpdate
        ? `Update (${item.latestVersion})`
        : item.installed
        ? "Reinstall"
        : "Install";

    return h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "8px", alignItems: "center", width: compact ? "100%" : "auto" },
      },
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: compact ? { flex: "1 1 0" } : { width: "auto", minWidth: "82px" },
          onClick: () => openDetails(item),
        },
        "Details"
      ),
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: compact ? { flex: "1 1 0", color: "#66c0f4" } : { width: "auto", minWidth: "120px", color: "#66c0f4" },
          onClick: () => installSpecificVersion(item.fullName, item.latestVersion, item.name),
        },
        btnLabel
      )
    );
  };

  return h(
    ScrollBody,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DropdownItem, {
        label: "Mod Source",
        rgOptions: [
          { data: "thunderstore", label: "Thunderstore (r2modman-compatible)" },
          { data: "gamebanana", label: "GameBanana (Beta, .zip only)" },
        ],
        selectedOption: source,
        onChange: (o) => setSource(o.data),
      })
    ),

    source === "gamebanana"
      ? h(GameBananaBrowseSection, {
          community,
          gameState,
          uiPrefs,
          busy,
          runTask,
          onRefresh,
          onUpdateUiPrefs,
          onQueueChanged,
        })
      : [
          h(
            DFL.DialogControlsSection,
            { key: "ts-filters" },
            h(
              DFL.DialogControlsSectionHeader,
              null,
              `Thunderstore Catalog — ${gameState?.displayName || community}`
            ),
            h(
              DFL.Field,
              {
                label: "Search Packages",
                childrenLayout: "below",
                childrenContainerWidth: "max",
              },
              h(
                DFL.Focusable,
                {
                  "flow-children": "horizontal",
                  style: { display: "flex", gap: "8px", width: "100%", alignItems: "center" },
                },
                h(
                  "div",
                  { className: "dt-search-wrap", style: { flex: "1 1 0%", minWidth: "180px" } },
                  h(DFL.TextField, {
                    value: query,
                    placeholder: "Search mods, authors, categories...",
                    onChange: (e) => setQuery(e?.target?.value ?? ""),
                    onKeyDown: (e) => {
                      if (e.key === "Enter") triggerSearch();
                    },
                    style: { width: "100%", boxSizing: "border-box" },
                  })
                ),
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto", flex: "0 0 auto", minWidth: "96px" },
                    onClick: triggerSearch,
                  },
                  "Search"
                ),
                (appliedQuery || query) &&
                  h(
                    DFL.DialogButton,
                    {
                      className: "dt-btn-auto",
                      style: { width: "auto", flex: "0 0 auto", minWidth: "84px" },
                      onClick: () => {
                        setQuery("");
                        setPage(1);
                        setAppliedQuery("");
                      },
                    },
                    "Clear"
                  )
              )
            ),
            h(DFL.DropdownItem, {
              label: "Category",
              rgOptions: [
                { data: "", label: "All Categories" },
                ...categories.map((c) => ({ data: c, label: c })),
              ],
              selectedOption: category,
              onChange: (o) => {
                setPage(1);
                setCategory(o.data);
              },
            }),
            h(DFL.DropdownItem, {
              label: "Filter",
              rgOptions: [
                { data: "all", label: "All Packages" },
                { data: "installed", label: "Installed in Profile" },
                { data: "updates", label: "Updates Available" },
                { data: "pinned", label: "Pinned / Featured" },
              ],
              selectedOption: filterMode,
              onChange: (o) => {
                setPage(1);
                setFilterMode(o.data);
              },
            }),
            h(DFL.DropdownItem, {
              label: "Sort By",
              rgOptions: [
                { data: "downloads", label: "Most Downloaded" },
                { data: "rating", label: "Highest Rated" },
                { data: "updated", label: "Recently Updated" },
                { data: "name", label: "Name (A-Z)" },
              ],
              selectedOption: sortBy,
              onChange: (o) => {
                setPage(1);
                setSortBy(o.data);
              },
            }),
            h(DFL.DropdownItem, {
              label: "Layout",
              rgOptions: [
                { data: "list", label: "List View" },
                { data: "grid", label: "Grid View" },
              ],
              selectedOption: viewMode,
              onChange: (o) => {
                setPage(1);
                onUpdateUiPrefs({ viewMode: o.data });
              },
            }),
            h(DFL.ToggleField, {
              label: "Show Mod Thumbnails",
              checked: showThumbs,
              onChange: (val) => onUpdateUiPrefs({ showThumbnails: val }),
            }),
            h(DFL.ToggleField, {
              label: "Include Deprecated Packages",
              checked: includeDeprecated,
              onChange: (val) => {
                setPage(1);
                onUpdateUiPrefs({ includeDeprecated: val });
              },
            }),
            h(DFL.ToggleField, {
              label: "Show NSFW Packages",
              checked: showNsfw,
              onChange: (val) => {
                setPage(1);
                setShowNsfw(val);
              },
            })
          ),

          h(
            DFL.DialogControlsSection,
            { key: "ts-results" },
            h(
              DFL.DialogControlsSectionHeader,
              null,
              loading
                ? "Fetching Thunderstore packages..."
                : catalog?.ok
                ? `${catalog.total} packages (Page ${catalog.page} of ${catalog.totalPages})`
                : "Catalog"
            ),
            catalog &&
              !catalog.ok &&
              h(DFL.Field, { label: "Failed to load catalog", description: catalog.error }),

            catalog?.ok &&
              h(PaginationRow, {
                page: catalog.page,
                totalPages: catalog.totalPages,
                loading,
                onPageChange: (p) => setPage(p),
              }),

            items.length === 0 &&
              !loading &&
              catalog?.ok &&
              h(DFL.Field, {
                label: "No packages matched your filters",
                description: "Try clearing search, category, or filter options.",
                focusable: true,
              }),

            viewMode === "grid"
              ? h(
                  DFL.Focusable,
                  {
                    style: {
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                      gap: "12px",
                      margin: "8px 0",
                    },
                  },
                  items.map((item) => {
                    const depCount = item.dependencies?.length || 0;
                    const catBadge = (item.categories || []).slice(0, 2).join(", ");
                    return h(
                      DFL.Focusable,
                      {
                        key: item.fullName,
                        className: "dt-card",
                        focusClassName: "dt-focused",
                      },
                      h(
                        "div",
                        { style: { display: "flex", gap: "10px", alignItems: "flex-start" } },
                        showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 56 }),
                        h(
                          "div",
                          { style: { minWidth: 0, flex: 1 } },
                          h(
                            "div",
                            { style: { fontWeight: 700, fontSize: "14px", wordBreak: "break-word" } },
                            item.name
                          ),
                          h(
                            "div",
                            { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                            `v${item.latestVersion} • ${item.owner}`
                          ),
                          h(
                            "div",
                            { style: { fontSize: "11px", opacity: 0.65, marginTop: "2px" } },
                            `${formatDownloads(item.downloads)} DL • ${formatBytes(item.fileSize)}${
                              depCount ? ` • ${depCount} deps` : ""
                            }`
                          )
                        )
                      ),
                      h(
                        "div",
                        {
                          style: {
                            fontSize: "12px",
                            opacity: 0.85,
                            lineHeight: 1.35,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          },
                        },
                        item.description || item.fullName
                      ),
                      (item.installed || catBadge) &&
                        h(
                          "div",
                          { style: { fontSize: "11px", opacity: 0.8, color: item.installed ? "#a4d007" : "#9bb4d4" } },
                          [
                            item.installed
                              ? `Installed v${item.installedVersion}${item.hasUpdate ? " (Update)" : ""}`
                              : null,
                            catBadge || null,
                          ]
                            .filter(Boolean)
                            .join(" • ")
                        ),
                      renderActions(item, true)
                    );
                  })
                )
              : items.map((item) => {
                  const depCount = item.dependencies?.length || 0;
                  const catText = (item.categories || []).slice(0, 3).join(", ");
                  const metaLine = `v${item.latestVersion} • by ${item.owner} • ${formatDownloads(
                    item.downloads
                  )} DL • ${formatBytes(item.fileSize)}${
                    depCount ? ` • ${depCount} dep${depCount === 1 ? "" : "s"}` : ""
                  }${catText ? ` • ${catText}` : ""}`;
                  const statusDesc = item.installed
                    ? `[Installed v${item.installedVersion}${item.hasUpdate ? " -> Update available" : ""}] ${item.description}`
                    : item.description;

                  return h(
                    DFL.Field,
                    {
                      key: item.fullName,
                      label: h(
                        "div",
                        { style: { display: "flex", alignItems: "center", gap: "10px" } },
                        showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 48 }),
                        h(
                          "div",
                          null,
                          h("div", { style: { fontWeight: 600 } }, item.name),
                          h("div", { style: { fontSize: "12px", opacity: 0.72 } }, metaLine)
                        )
                      ),
                      description: statusDesc,
                      childrenContainerWidth: "fixed",
                    },
                    renderActions(item, false)
                  );
                }),

            catalog?.ok &&
              h(PaginationRow, {
                page: catalog.page,
                totalPages: catalog.totalPages,
                loading,
                onPageChange: (p) => setPage(p),
              })
          ),
        ]
  );
}

// --- 07_tab_profiles.js ---
function ProfilesTab({ community, gameState, busy, runTask, onRefresh, boot }) {
  const DFL = window.DFL;
  const profiles = gameState?.profiles || ["Default"];
  const activeProfile = gameState?.activeProfile || "Default";
  const appid = gameState?.appid || "";
  const launch = gameState?.launch;
  const protonWarn = gameState?.protonStatus?.status === "warning" ? gameState.protonStatus.message : "";

  return h(
    ScrollBody,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, "Profile Actions & Share Codes"),
      h(
        DFL.Field,
        {
          label: "Create New Profile",
          description: "Creates a new empty r2modman-compatible profile directory.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
            disabled: !!busy,
            onClick: () =>
              showTextInput({
                title: "Create Profile",
                description: "Enter a profile name (shared with r2modman):",
                placeholder: "e.g. Co-op Pack",
                okText: "Create",
                onOK: (name) => {
                  if (!name.trim()) return;
                  runTask("create-prof", async () => {
                    const r = await createProfile(community, name.trim());
                    if (!r.ok) throw new Error(r.error);
                    if (r.syncedLaunchOptions && r.appid) {
                      setSteamLaunchOptions(r.appid, r.syncedLaunchOptions);
                    }
                    toast("Profile Created", r.activeProfile);
                    await onRefresh();
                  });
                },
              }),
          },
          "New Profile"
        )
      ),
      h(
        DFL.Field,
        {
          label: "Import r2modman Share Code",
          description: "Downloads mods & config files from a Thunderstore profile UUID code.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
            disabled: !!busy,
            onClick: () =>
              showTextInput({
                title: "Import Share Code",
                description: "Paste an r2modman profile code (e.g. 01948a...):",
                placeholder: "Profile share code UUID",
                okText: "Import",
                onOK: (code) => {
                  if (!code.trim()) return;
                  runTask("import-code", async () => {
                    toast("Importing Profile...", "Downloading manifest and packages");
                    const r = await importProfileCode(community, code.trim(), null);
                    if (!r.ok) throw new Error(r.error);
                    toast(
                      "Profile Imported",
                      formatBatchSummary(`${r.profileName}: ${r.installed.length} installed, ${r.configsWritten} configs`, r)
                    );
                    await onRefresh();
                  });
                },
              }),
          },
          busy === "import-code" ? "Importing..." : "Import Code"
        )
      ),
      h(
        DFL.Field,
        {
          label: "Import Local .r2z File",
          description: "Import a backup archive from disk (works offline and >20 MB).",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
            disabled: !!busy,
            onClick: async () => {
              try {
                const picked = await openFilePicker(0, boot?.dataDir || "/home", true, false, undefined, ["r2z", "zip"]);
                const chosen = picked?.realpath || picked?.path;
                if (!chosen) return;
                await runTask("import-file", async () => {
                  toast("Importing .r2z...", chosen);
                  const r = await importProfileFile(community, chosen, null);
                  if (!r.ok) throw new Error(r.error);
                  toast(
                    "Profile Imported",
                    formatBatchSummary(`${r.profileName}: ${r.installed.length} installed, ${r.configsWritten} configs`, r)
                  );
                  await onRefresh();
                });
              } catch {
                // Cancelled picker
              }
            },
          },
          busy === "import-file" ? "Importing..." : "Import .r2z"
        )
      ),
      h(
        DFL.Field,
        {
          label: `Export Active Profile ("${activeProfile}")`,
          description: "Share online as a Thunderstore code or save a local .r2z backup file.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.Focusable,
          {
            "flow-children": "horizontal",
            style: { display: "flex", gap: "8px" },
          },
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              disabled: !!busy,
              onClick: () =>
                runTask("export-code", async () => {
                  const r = await exportProfileCode(community, activeProfile);
                  if (!r.ok) throw new Error(r.error);
                  await copyText(r.code);
                  showCodeModal({
                    title: `Profile Exported: ${activeProfile}`,
                    subtitle: `${r.modCount} mods, ${r.configCount} config files (${formatBytes(
                      r.sizeBytes
                    )}) — compatible with r2modman`,
                    value: r.code,
                    warnings: r.skippedGameBanana
                      ? [`${r.skippedGameBanana} GameBanana mod(s) are not included in Thunderstore share codes.`]
                      : [],
                  });
                }),
            },
            busy === "export-code" ? "Uploading..." : "Share Code"
          ),
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              disabled: !!busy,
              onClick: () =>
                runTask("export-file", async () => {
                  const r = await exportProfileFile(community, activeProfile, null);
                  if (!r.ok) throw new Error(r.error);
                  toast("Backup Saved", `${r.filePath} (${formatBytes(r.sizeBytes)})`);
                  showCodeModal({
                    title: `Local Backup Saved: ${activeProfile}`,
                    subtitle: `${r.modCount} mods, ${r.configCount} config files (${formatBytes(r.sizeBytes)})`,
                    value: r.filePath,
                    warnings: r.skippedGameBanana
                      ? [`${r.skippedGameBanana} GameBanana mod(s) are not included in .r2z exports.`]
                      : [],
                  });
                }),
            },
            busy === "export-file" ? "Saving..." : "Save .r2z"
          )
        )
      )
    ),

    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, `Profiles for ${gameState?.displayName || community}`),
      profiles.map((p) => {
        const isActive = p === activeProfile;
        return h(
          DFL.Field,
          {
            key: p,
            label: isActive ? `${p} (Active)` : p,
            childrenContainerWidth: "fixed",
          },
          h(
            DFL.Focusable,
            {
              "flow-children": "horizontal",
              style: { display: "flex", gap: "8px", flexWrap: "wrap" },
            },
            !isActive &&
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  style: { width: "auto" },
                  disabled: !!busy,
                  onClick: () =>
                    runTask(`sel-${p}`, async () => {
                      const r = await selectProfile(community, p);
                      if (!r.ok) throw new Error(r.error);
                      if (r.syncedLaunchOptions && r.appid) {
                        setSteamLaunchOptions(r.appid, r.syncedLaunchOptions);
                      }
                      await onRefresh();
                    }),
                },
                "Select"
              ),
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto" },
                disabled: !!busy,
                onClick: () =>
                  showTextInput({
                    title: `Clone "${p}"`,
                    description: "Enter a name for the cloned profile:",
                    defaultValue: `${p}-copy`,
                    okText: "Clone",
                    onOK: (name) => {
                      const trimmed = (name || "").trim();
                      if (!trimmed) return;
                      runTask(`clone-${p}`, async () => {
                        const r = await cloneProfile(community, p, trimmed);
                        if (!r.ok) throw new Error(r.error);
                        toast("Profile Cloned", r.profileName);
                        await onRefresh();
                      });
                    },
                  }),
              },
              "Clone"
            ),
            p !== "Default" &&
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  style: { width: "auto" },
                  disabled: !!busy,
                  onClick: () =>
                    showTextInput({
                      title: `Rename "${p}"`,
                      description: "Enter a new profile name (updates Steam launch args if active):",
                      defaultValue: p,
                      okText: "Rename",
                      onOK: (name) => {
                        const trimmed = (name || "").trim();
                        if (!trimmed || trimmed === p) return;
                        runTask(`ren-${p}`, async () => {
                          const r = await renameProfile(community, p, trimmed);
                          if (!r.ok) throw new Error(r.error);
                          if (r.updatedLaunchOptions && r.appid) {
                            setSteamLaunchOptions(r.appid, r.updatedLaunchOptions);
                          }
                          toast("Profile Renamed", `${p} -> ${r.profileName}`);
                          await onRefresh();
                        });
                      },
                    }),
                },
                "Rename"
              ),
            p !== "Default" &&
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  style: { width: "auto" },
                  disabled: !!busy,
                  onClick: () =>
                    confirmAction(
                      "Delete Profile",
                      `Permanently delete profile "${p}" and its mods/configs? Stale Steam launch args pointing to this profile will also be cleaned.`,
                      "Delete",
                      () =>
                        runTask(`del-${p}`, async () => {
                          const r = await deleteProfile(community, p);
                          if (!r.ok) throw new Error(r.error);
                          if (r.cleanedSteamArgs && r.appid) {
                            setSteamLaunchOptions(r.appid, r.restoredLaunchOptions ?? "");
                          }
                          toast(
                            "Profile Deleted",
                            r.cleanedSteamArgs ? `${p} (cleaned Steam launch args)` : p
                          );
                          await onRefresh();
                        })
                    ),
                },
                "Delete"
              )
          )
        );
      })
    ),

    launch &&
      h(
        DFL.DialogControlsSection,
        null,
        h(DFL.DialogControlsSectionHeader, null, "Steam Launch Options"),
        protonWarn && h(WarningBanner, { text: protonWarn }),
        h(DFL.Field, {
          label: `Detected Mode: ${launch.mode}`,
          description: launch.launchOptions,
        }),
        h(
          DFL.Field,
          { label: "Actions", childrenContainerWidth: "fixed" },
          h(
            DFL.Focusable,
            {
              "flow-children": "horizontal",
              style: { display: "flex", gap: "8px" },
            },
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto" },
                disabled: !!busy || !appid,
                onClick: () =>
                  runTask("apply-full", async () => {
                    const prep = await applyModdedArgsToSteam(community, activeProfile, appid);
                    toast("Steam Launch Args Applied", prep.warnings?.[0] || activeProfile);
                    await onRefresh();
                  }),
              },
              "Apply to Steam"
            ),
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto" },
                disabled: !!busy || !appid,
                onClick: () =>
                  runTask("launch-full", async () => {
                    await applyModdedArgsToSteam(community, activeProfile, appid);
                    launchSteamGame(appid);
                  }),
              },
              "Launch Modded"
            )
          )
        )
      )
  );
}

// --- 08_tab_tools.js ---
function ConfigEditorSection({ community, profile, busy, runTask }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [files, setFiles] = useState([]);
  const [selectedRel, setSelectedRel] = useState("");
  const [loaded, setLoaded] = useState(null);
  const [draftValues, setDraftValues] = useState({});
  const [rawText, setRawText] = useState("");
  const [rawMode, setRawMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filterText, setFilterText] = useState("");

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listConfigFiles(community, profile);
      if (res?.ok) {
        const list = res.files || [];
        setFiles(list);
        if (list.length > 0 && !list.some((f) => f.relPath === selectedRel)) {
          setSelectedRel(list[0].relPath);
        } else if (list.length === 0) {
          setSelectedRel("");
          setLoaded(null);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [community, profile, selectedRel]);

  useEffect(() => {
    setSelectedRel("");
    setLoaded(null);
    loadList();
  }, [community, profile]);

  const loadFile = useCallback(async (relPath) => {
    if (!relPath) {
      setLoaded(null);
      return;
    }
    setLoading(true);
    try {
      const res = await readConfigFile(community, profile, relPath);
      if (!res?.ok) throw new Error(res?.error || "Failed to read config");
      setLoaded(res);
      setRawText(res.content || "");
      setRawMode(res.format !== "bepinex_cfg");
      const init = {};
      for (const sec of res.sections || []) {
        for (const ent of sec.entries || []) {
          init[`${sec.name}::${ent.key}`] = ent.value;
        }
      }
      setDraftValues(init);
    } catch (e) {
      toast("Config Load Error", String(e?.message || e));
      setLoaded(null);
    } finally {
      setLoading(false);
    }
  }, [community, profile]);

  useEffect(() => {
    if (selectedRel) loadFile(selectedRel);
  }, [selectedRel, loadFile]);

  const handleSave = () =>
    runTask("save-cfg", async () => {
      if (!selectedRel) return;
      if (rawMode || loaded?.format !== "bepinex_cfg") {
        const r = await saveConfigFile(community, profile, selectedRel, rawText, null);
        if (!r.ok) throw new Error(r.error);
      } else {
        const updates = [];
        for (const sec of loaded.sections || []) {
          for (const ent of sec.entries || []) {
            const k = `${sec.name}::${ent.key}`;
            if (draftValues[k] !== undefined && draftValues[k] !== ent.value) {
              updates.push({ section: sec.name, key: ent.key, value: String(draftValues[k]) });
            }
          }
        }
        if (updates.length === 0) {
          toast("No Changes", "Edit a setting before saving.");
          return;
        }
        const r = await saveConfigFile(community, profile, selectedRel, null, updates);
        if (!r.ok) throw new Error(r.error);
      }
      toast("Config Saved", selectedRel);
      await loadFile(selectedRel);
    });

  const q = filterText.trim().toLowerCase();

  return h(
    React.Fragment,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, `Mod Configs — ${profile}`),
      files.length === 0 && !loading
        ? h(DFL.Field, {
            label: "No config files found yet",
            description: "Launch the game once with your mods enabled so configs are generated.",
            focusable: true,
          })
        : [
            h(DFL.DropdownItem, {
              key: "cfg-pick",
              label: "Config File",
              rgOptions: files.map((f) => ({
                data: f.relPath,
                label: `${f.name} (${formatBytes(f.sizeBytes)})`,
              })),
              selectedOption: selectedRel,
              onChange: (o) => setSelectedRel(o.data),
            }),
            h(
              DFL.Field,
              { key: "cfg-actions", label: "Actions", childrenContainerWidth: "fixed" },
              h(
                DFL.Focusable,
                {
                  "flow-children": "horizontal",
                  style: { display: "flex", gap: "8px", flexWrap: "wrap" },
                },
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto" },
                    disabled: !!busy || loading,
                    onClick: loadList,
                  },
                  "Refresh"
                ),
                loaded?.format === "bepinex_cfg" &&
                  h(
                    DFL.DialogButton,
                    {
                      className: "dt-btn-auto",
                      style: { width: "auto" },
                      disabled: !!busy || !loaded,
                      onClick: () => setRawMode(!rawMode),
                    },
                    rawMode ? "Structured View" : "Raw Text"
                  ),
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto", color: "#a4d007" },
                    disabled: !!busy || !loaded,
                    onClick: handleSave,
                  },
                  busy === "save-cfg" ? "Saving..." : "Save Config"
                )
              )
            ),
            !rawMode &&
              loaded?.format === "bepinex_cfg" &&
              h(
                DFL.Field,
                { key: "cfg-filter", label: "Filter settings", childrenLayout: "below", childrenContainerWidth: "max" },
                h(DFL.TextField, {
                  value: filterText,
                  placeholder: "Filter by section, key, or description...",
                  onChange: (e) => setFilterText(e?.target?.value ?? ""),
                  style: { width: "100%", boxSizing: "border-box" },
                })
              ),
          ]
    ),

    loaded &&
      (rawMode || loaded.format !== "bepinex_cfg"
        ? h(
            DFL.DialogControlsSection,
            null,
            h(DFL.DialogControlsSectionHeader, null, `Raw Editor — ${selectedRel}`),
            h("textarea", {
              value: rawText,
              onChange: (e) => setRawText(e?.target?.value ?? ""),
              style: {
                width: "100%",
                minHeight: "340px",
                boxSizing: "border-box",
                background: "rgba(0,0,0,0.45)",
                color: "#eaeaea",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: "6px",
                padding: "10px",
                fontFamily: "monospace",
                fontSize: "12px",
                resize: "vertical",
              },
            })
          )
        : (loaded.sections || []).map((sec) => {
            const entries = (sec.entries || []).filter((ent) => {
              if (!q) return true;
              return (
                sec.name.toLowerCase().includes(q) ||
                ent.key.toLowerCase().includes(q) ||
                (ent.description || "").toLowerCase().includes(q)
              );
            });
            if (entries.length === 0) return null;
            return h(
              DFL.DialogControlsSection,
              { key: sec.name },
              h(DFL.DialogControlsSectionHeader, null, `[${sec.name}]`),
              entries.map((ent) => {
                const draftKey = `${sec.name}::${ent.key}`;
                const curVal = draftValues[draftKey] ?? ent.value;
                const desc = [
                  ent.description,
                  ent.defaultValue ? `(Default: ${ent.defaultValue})` : null,
                  ent.acceptableRange ? `[${ent.acceptableRange}]` : null,
                ]
                  .filter(Boolean)
                  .join(" ");

                if (ent.controlType === "bool") {
                  return h(DFL.ToggleField, {
                    key: draftKey,
                    label: ent.key,
                    description: desc,
                    checked: String(curVal).toLowerCase() === "true",
                    onChange: (checked) =>
                      setDraftValues((prev) => ({ ...prev, [draftKey]: checked ? "true" : "false" })),
                  });
                }
                if (ent.controlType === "enum" && ent.options?.length > 0) {
                  return h(DFL.DropdownItem, {
                    key: draftKey,
                    label: ent.key,
                    description: desc,
                    rgOptions: ent.options.map((opt) => ({ data: opt, label: opt })),
                    selectedOption: curVal,
                    onChange: (o) => setDraftValues((prev) => ({ ...prev, [draftKey]: o.data })),
                  });
                }
                return h(
                  DFL.Field,
                  {
                    key: draftKey,
                    label: ent.key,
                    description: desc,
                    childrenLayout: "below",
                    childrenContainerWidth: "max",
                  },
                  h(DFL.TextField, {
                    value: String(curVal),
                    onChange: (e) =>
                      setDraftValues((prev) => ({ ...prev, [draftKey]: e?.target?.value ?? "" })),
                    style: { width: "100%", boxSizing: "border-box" },
                  })
                );
              })
            );
          }))
  );
}

function LogViewerSection({ community, profile }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [logs, setLogs] = useState([]);
  const [selectedPath, setSelectedPath] = useState("");
  const [levelFilter, setLevelFilter] = useState("all");
  const [maxLines, setMaxLines] = useState(300);
  const [logData, setLogData] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listLoaderLogs(community, profile);
      if (res?.ok) {
        const list = res.logs || [];
        setLogs(list);
        if (list.length > 0 && !list.some((l) => l.path === selectedPath)) {
          setSelectedPath(list[0].path);
        } else if (list.length === 0) {
          setSelectedPath("");
          setLogData(null);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [community, profile, selectedPath]);

  const loadLogContent = useCallback(async () => {
    if (!selectedPath) {
      setLogData(null);
      return;
    }
    setLoading(true);
    try {
      const res = await readLoaderLog(community, profile, selectedPath, maxLines, levelFilter);
      if (res?.ok) {
        setLogData(res);
      } else {
        toast("Log Read Error", res?.error || "Failed to read log");
      }
    } finally {
      setLoading(false);
    }
  }, [community, profile, selectedPath, maxLines, levelFilter]);

  useEffect(() => {
    setSelectedPath("");
    setLogData(null);
    loadList();
  }, [community, profile]);

  useEffect(() => {
    if (selectedPath) loadLogContent();
  }, [selectedPath, maxLines, levelFilter, loadLogContent]);

  return h(
    React.Fragment,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, `Loader Logs — ${profile}`),
      logs.length === 0 && !loading
        ? h(DFL.Field, {
            label: "No loader logs found",
            description: "Launch the modded game at least once to generate BepInEx, MelonLoader, UE4SS, or Lovely logs.",
            focusable: true,
          })
        : [
            h(DFL.DropdownItem, {
              key: "log-pick",
              label: "Log File",
              rgOptions: logs.map((l) => ({
                data: l.path,
                label: `${l.label} (${formatBytes(l.sizeBytes)})`,
              })),
              selectedOption: selectedPath,
              onChange: (o) => setSelectedPath(o.data),
            }),
            h(DFL.DropdownItem, {
              key: "log-level",
              label: "Severity Filter",
              rgOptions: [
                { data: "all", label: "All Lines" },
                { data: "warn", label: `Warnings & Errors (${(logData?.warnCount || 0) + (logData?.errorCount || 0)})` },
                { data: "error", label: `Errors Only (${logData?.errorCount || 0})` },
              ],
              selectedOption: levelFilter,
              onChange: (o) => setLevelFilter(o.data),
            }),
            h(DFL.DropdownItem, {
              key: "log-lines",
              label: "Tail Lines",
              rgOptions: [
                { data: 100, label: "Last 100 lines" },
                { data: 300, label: "Last 300 lines" },
                { data: 600, label: "Last 600 lines" },
                { data: 1200, label: "Last 1200 lines" },
              ],
              selectedOption: maxLines,
              onChange: (o) => setMaxLines(Number(o.data)),
            }),
            h(
              DFL.Field,
              {
                key: "log-actions",
                label: logData
                  ? `${logData.errorCount} errors, ${logData.warnCount} warnings in tail`
                  : "Actions",
                childrenContainerWidth: "fixed",
              },
              h(
                DFL.Focusable,
                {
                  "flow-children": "horizontal",
                  style: { display: "flex", gap: "8px" },
                },
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto" },
                    disabled: loading,
                    onClick: () => {
                      loadList();
                      loadLogContent();
                    },
                  },
                  loading ? "Loading..." : "Refresh"
                ),
                logData?.content &&
                  h(
                    DFL.DialogButton,
                    {
                      className: "dt-btn-auto",
                      style: { width: "auto" },
                      onClick: async () => {
                        const ok = await copyText(logData.content);
                        toast(ok ? "Log tail copied" : "Copy failed");
                      },
                    },
                    "Copy Tail"
                  )
              )
            ),
          ]
    ),
    logData &&
      h(
        DFL.DialogControlsSection,
        null,
        h(
          "pre",
          {
            className: "dt-pre-box",
            style: { maxHeight: "52vh", fontSize: "11px", lineHeight: 1.35 },
          },
          logData.content || "(No lines matched the selected filter)"
        )
      )
  );
}

function LogsTab({ community, gameState }) {
  const profile = gameState?.activeProfile || "Default";

  return h(
    ScrollBody,
    null,
    h(LogViewerSection, { community, profile })
  );
}

// --- 08b_tab_downloads.js ---
function DownloadsTab({ queueState, uiPrefs, onQueueAction, onUpdateUiPrefs }) {
  const DFL = window.DFL;
  const jobs = queueState?.jobs || [];
  const activeCount = queueState?.activeCount || 0;
  const queuedCount = queueState?.queuedCount || 0;
  const totalSpeed = formatSpeed(queueState?.totalSpeedBps);
  const finishedCount = jobs.filter(
    (j) => j.status === "completed" || j.status === "failed" || j.status === "cancelled"
  ).length;
  const maxConcurrent = uiPrefs?.gbMaxConcurrentDownloads ?? queueState?.maxConcurrency ?? 2;

  const statusColor = (status) => {
    if (status === "completed") return "#a4d007";
    if (status === "downloading" || status === "installing") return "#66c0f4";
    if (status === "failed") return "#ff7b72";
    if (status === "cancelled") return "#bbb";
    return "#f5d370";
  };

  return h(
    ScrollBody,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(
        DFL.DialogControlsSectionHeader,
        null,
        `Download Queue — ${activeCount} Active, ${queuedCount} Queued${totalSpeed ? ` (${totalSpeed})` : ""}`
      ),
      h(DFL.DropdownItem, {
        label: "Simultaneous GameBanana Downloads",
        description: "Higher values may trigger GameBanana rate limits (429). 2 is balanced.",
        rgOptions: [
          { data: 1, label: "1 at a time (Safest)" },
          { data: 2, label: "2 at a time (Balanced — Default)" },
          { data: 3, label: "3 at a time (Faster)" },
        ],
        selectedOption: maxConcurrent,
        onChange: (o) => onUpdateUiPrefs({ gbMaxConcurrentDownloads: Number(o.data) }),
      }),
      finishedCount > 0 &&
        h(
          DFL.Field,
          {
            label: `${finishedCount} Finished Job${finishedCount === 1 ? "" : "s"}`,
            description: "Remove completed, failed, and cancelled items from the queue view.",
            childrenContainerWidth: "fixed",
          },
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              onClick: async () => {
                await clearFinishedDownloads();
                await onQueueAction?.();
              },
            },
            "Clear Finished"
          )
        )
    ),

    h(
      DFL.DialogControlsSection,
      null,
      jobs.length === 0
        ? h(DFL.Field, {
            label: "Download queue is empty",
            description: "Queue GameBanana mods from Browse Mods -> Details / Files to download multiple files in the background.",
            focusable: true,
          })
        : jobs.map((job) => {
            const isPending = job.status === "queued" || job.status === "downloading" || job.status === "installing";
            const canRetry = job.status === "failed" || job.status === "cancelled";
            const speed = formatSpeed(job.speedBps);
            const pct = job.status === "completed" ? 100 : Math.max(0, Math.min(100, job.percent || 0));
            return h(
              DFL.Focusable,
              {
                key: job.jobId,
                className: "dt-card",
                focusClassName: "dt-focused",
                style: { marginBottom: "10px" },
              },
              h(
                "div",
                { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px" } },
                h(
                  "div",
                  { style: { minWidth: 0, flex: 1 } },
                  h("div", { style: { fontWeight: 700, fontSize: "14px", wordBreak: "break-word" } }, job.title),
                  h(
                    "div",
                    { style: { fontSize: "12px", opacity: 0.78, marginTop: "2px", wordBreak: "break-word" } },
                    [
                      job.source === "gamebanana" ? "GameBanana" : "Thunderstore",
                      job.profileName,
                      job.subtitle || null,
                    ]
                      .filter(Boolean)
                      .join(" • ")
                  ),
                  h(
                    "div",
                    { style: { fontSize: "12px", color: statusColor(job.status), marginTop: "4px" } },
                    `${job.status.toUpperCase()} — ${job.message}${speed ? ` • ${speed}` : ""}`
                  )
                ),
                h(
                  DFL.Focusable,
                  {
                    "flow-children": "horizontal",
                    style: { display: "flex", gap: "8px", flexShrink: 0 },
                  },
                  isPending &&
                    h(
                      DFL.DialogButton,
                      {
                        className: "dt-btn-auto",
                        style: { width: "auto" },
                        onClick: async () => {
                          await cancelDownloadJob(job.jobId);
                          await onQueueAction?.();
                        },
                      },
                      "Cancel"
                    ),
                  canRetry &&
                    h(
                      DFL.DialogButton,
                      {
                        className: "dt-btn-auto",
                        style: { width: "auto", color: "#66c0f4" },
                        onClick: async () => {
                          await retryDownloadJob(job.jobId);
                          await onQueueAction?.();
                        },
                      },
                      "Retry"
                    )
                )
              ),
              (isPending || job.status === "completed") &&
                h(
                  "div",
                  { className: "dt-progress-track", style: { marginTop: "6px" } },
                  h("div", {
                    className: "dt-progress-fill",
                    style: {
                      width: `${job.status === "queued" ? 0 : Math.max(3, pct)}%`,
                      background: job.status === "completed" ? "#a4d007" : "#66c0f4",
                    },
                  })
                )
            );
          })
    )
  );
}

// --- 09_tab_settings.js ---
function SettingsTab({ boot, community, gameState, uiPrefs, busy, runTask, onFullReload, onUpdateUiPrefs }) {
  const DFL = window.DFL;
  const [storage, setStorage] = React.useState(null);
  const [loadingStorage, setLoadingStorage] = React.useState(false);

  const candidates = boot?.dataDirCandidates || [];
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";
  const autoSync = uiPrefs?.autoSyncOnProfileSwitch ?? false;
  const showConfigEditor = uiPrefs?.showConfigEditor ?? false;
  const gbConcurrent = uiPrefs?.gbMaxConcurrentDownloads ?? 2;
  const profile = gameState?.activeProfile || "Default";

  const loadStorage = React.useCallback(async () => {
    if (!community) {
      setStorage(null);
      return;
    }
    setLoadingStorage(true);
    try {
      const res = await getStorageStats(community);
      if (res?.ok) setStorage(res);
    } finally {
      setLoadingStorage(false);
    }
  }, [community]);

  React.useEffect(() => {
    loadStorage();
  }, [loadStorage]);

  return h(
    ScrollBody,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, "Display & Behavior"),
      h(DFL.ToggleField, {
        label: "Show Mod Thumbnails",
        description: "Show package icons in the mod browser and installed list",
        checked: showThumbs,
        onChange: (val) => onUpdateUiPrefs({ showThumbnails: val }),
      }),
      h(DFL.DropdownItem, {
        label: "Default Mod View Layout",
        rgOptions: [
          { data: "list", label: "List View" },
          { data: "grid", label: "Grid View" },
        ],
        selectedOption: viewMode,
        onChange: (o) => onUpdateUiPrefs({ viewMode: o.data }),
      }),
      h(DFL.ToggleField, {
        label: "Auto-Sync Steam Launch Args on Profile Switch",
        description: "Automatically update Steam launch options & proxy shims whenever you switch profiles",
        checked: autoSync,
        onChange: (val) => onUpdateUiPrefs({ autoSyncOnProfileSwitch: val }),
      }),
      h(DFL.DropdownItem, {
        label: "Simultaneous GameBanana Downloads",
        description: "Keep at 2 to avoid rate limits (429) while speeding up slow GameBanana mirrors.",
        rgOptions: [
          { data: 1, label: "1 at a time (Safest)" },
          { data: 2, label: "2 at a time (Balanced — Default)" },
          { data: 3, label: "3 at a time (Faster)" },
        ],
        selectedOption: gbConcurrent,
        onChange: (o) => onUpdateUiPrefs({ gbMaxConcurrentDownloads: Number(o.data) }),
      }),
      h(DFL.Field, {
        label: "DeckyThunder Version",
        description: `v${boot?.pluginVersion || "0.4.0"}`,
        focusable: true,
      })
    ),

    community &&
      h(
        DFL.DialogControlsSection,
        null,
        h(DFL.DialogControlsSectionHeader, null, "Advanced"),
        h(DFL.ToggleField, {
          label: "Show Mod Config Editor",
          description: "Enable structured/raw editing of mod config files (.cfg, .ini, .toml, .json, etc.)",
          checked: showConfigEditor,
          onChange: (val) => onUpdateUiPrefs({ showConfigEditor: val }),
        })
      ),

    community && showConfigEditor && h(ConfigEditorSection, { community, profile, busy, runTask }),

    community &&
      h(
        DFL.DialogControlsSection,
        null,
        h(DFL.DialogControlsSectionHeader, null, "Disk Usage & Cache Cleanup"),
        h(DFL.Field, {
          label: "Package Cache Usage",
          description: loadingStorage
            ? "Calculating..."
            : storage
            ? `${formatBytes(storage.totalCacheBytes)} total • ${storage.unusedCacheCount} unused version(s) (${formatBytes(storage.unusedCacheBytes)} reclaimable)`
            : "Press Refresh to calculate",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.Focusable,
          {
            "flow-children": "horizontal",
            style: { display: "flex", gap: "8px" },
          },
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              disabled: !!busy || loadingStorage,
              onClick: loadStorage,
            },
            "Refresh"
          ),
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              disabled: !!busy || !storage || storage.unusedCacheCount === 0,
              onClick: () =>
                confirmAction(
                  "Clean Unused Cache",
                  `Delete ${storage.unusedCacheCount} cached package version(s) not used by any profile to free ${formatBytes(storage.unusedCacheBytes)}?`,
                  "Clean Cache",
                  () =>
                    runTask("clean-cache", async () => {
                      const r = await cleanUnusedCache(community);
                      if (!r.ok) throw new Error(r.error);
                      toast(
                        "Cache Cleaned",
                        `Removed ${r.removedCount} package version(s), freed ${formatBytes(r.reclaimedBytes)}`
                      );
                      await loadStorage();
                    })
                ),
            },
            busy === "clean-cache" ? "Cleaning..." : "Clean Unused"
          )
        )),
        storage?.profiles?.length > 0 &&
          h(DFL.Field, {
            label: `Profiles Total: ${formatBytes(storage.totalProfileBytes)}`,
            description: storage.profiles
              .map((p) => `${p.name}: ${formatBytes(p.sizeBytes)}`)
              .join(" • "),
            focusable: true,
          })
      ),

    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, "r2modman Shared Data Directory"),
      h(DFL.Field, {
        label: "Active r2modmanPlus-local Directory",
        description: boot?.dataDir || "Not resolved",
        focusable: true,
      }),
      candidates.map((c) =>
        h(
          DFL.Field,
          {
            key: c.kind,
            label: c.label,
            description: `${c.path} (${c.exists ? "Detected on disk" : "Not present yet"})`,
            childrenContainerWidth: "fixed",
          },
          h(
            DFL.DialogButton,
            {
              disabled: !!busy || boot?.dataDir === c.path,
              onClick: () =>
                runTask(`dir-${c.kind}`, async () => {
                  const r = await setDataDir(c.path);
                  if (!r.ok) throw new Error(r.error);
                  toast("Data Directory Updated", r.dataDir);
                  await onFullReload();
                }),
            },
            boot?.dataDir === c.path ? "Active" : "Use Path"
          )
        )
      ),
      h(
        DFL.Field,
        {
          label: "Custom Folder",
          description: "Pick a custom r2modmanPlus-local folder (e.g. on an SD card)",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
            disabled: !!busy,
            onClick: async () => {
              try {
                const picked = await openFilePicker(1, boot?.dataDir || "/home", false, true);
                const chosen = picked?.realpath || picked?.path;
                if (!chosen) return;
                await runTask("dir-pick", async () => {
                  const r = await setDataDir(chosen);
                  if (!r.ok) throw new Error(r.error);
                  toast("Data Directory Updated", r.dataDir);
                  await onFullReload();
                });
              } catch {
                // Cancelled picker
              }
            },
          },
          "Browse..."
        )
      )
    ),

    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, "Thunderstore Caches"),
      h(
        DFL.Field,
        {
          label: "Refresh Ecosystem & Package Cache",
          description: "Force-fetch latest Thunderstore game definitions and active game catalog.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
            disabled: !!busy,
            onClick: () =>
              runTask("refresh-cache", async () => {
                const r = await refreshCaches(community || null);
                if (!r.ok) throw new Error(r.error);
                toast("Caches Refreshed");
                await onFullReload();
              }),
          },
          busy === "refresh-cache" ? "Refreshing..." : "Refresh Now"
        )
      )
    )
  );
}

// --- 10_manager.js ---
function FullManagerPage() {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [boot, setBoot] = useState(null);
  const [community, setCommunity] = useState("");
  const [gameState, setGameState] = useState(null);
  const [uiPrefs, setUiPrefsState] = useState({
    showThumbnails: true,
    viewMode: "list",
    autoSyncOnProfileSwitch: false,
    includeDeprecated: false,
    showConfigEditor: false,
    gbMaxConcurrentDownloads: 2,
  });
  const [tab, setTab] = useState("installed");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null);
  const [queueState, setQueueState] = useState({ jobs: [], activeCount: 0, queuedCount: 0, totalSpeedBps: 0, maxConcurrency: 2 });
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const prevCompletedCountRef = React.useRef(0);

  const loadAll = useCallback(async (requestedCommunity = null) => {
    const b = await getBootstrap();
    setBoot(b);
    if (!b || !b.ok) return;
    if (b.uiPrefs) setUiPrefsState((prev) => ({ ...prev, ...b.uiPrefs }));
    const chosen = requestedCommunity || b.activeCommunity || (b.games[0]?.community ?? "");
    setCommunity(chosen);
    if (chosen) {
      const gs = await getGameState(chosen, false);
      setGameState(gs);
    } else {
      setGameState(null);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const refreshQueue = useCallback(async () => {
    try {
      const res = await getDownloadQueue();
      if (res?.ok) {
        setQueueState(res);
        const completed = (res.jobs || []).filter((j) => j.status === "completed").length;
        if (completed > prevCompletedCountRef.current && community) {
          prevCompletedCountRef.current = completed;
          const gs = await getGameState(community, false);
          if (gs?.ok) setGameState(gs);
        } else if (completed < prevCompletedCountRef.current) {
          prevCompletedCountRef.current = completed;
        }
      }
    } catch {
      // ignore transient queue poll errors
    }
  }, [community]);

  useEffect(() => {
    refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    const hasPending = (queueState?.activeCount || 0) > 0 || (queueState?.queuedCount || 0) > 0;
    if (!hasPending && tab !== "downloads") return;
    const timer = setInterval(refreshQueue, hasPending ? 1000 : 3000);
    return () => clearInterval(timer);
  }, [queueState?.activeCount, queueState?.queuedCount, tab, refreshQueue]);

  // Poll backend operation progress while a long-running task is active
  useEffect(() => {
    if (!busy) {
      setProgress(null);
      return;
    }
    const isLongOp =
      busy.startsWith("inst-") ||
      busy.startsWith("gb-inst-") ||
      busy.startsWith("gb-stage-") ||
      busy.startsWith("upd-") ||
      busy === "update-all" ||
      busy === "import-code" ||
      busy === "import-file" ||
      busy === "install-loader-pack";
    if (!isLongOp) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await getOperationProgress();
        if (!cancelled && res?.ok && (res.active || res.message)) {
          setProgress(res);
        }
      } catch {
        // ignore transient poll errors
      }
    };
    poll();
    const timer = setInterval(poll, 450);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [busy]);

  const handleCheckUpdates = useCallback(
    async (forceRefresh = false) => {
      if (!community) return;
      setCheckingUpdates(true);
      try {
        const res = await checkGameUpdates(community, forceRefresh);
        if (res?.ok) {
          setGameState((prev) => {
            if (!prev || prev.community !== community) return prev;
            const updMap = res.updates || {};
            const nextMods = (prev.mods || []).map((m) => ({
              ...m,
              latestVersion: updMap[m.name] || m.latestVersion,
              hasUpdate: Boolean(updMap[m.name]),
            }));
            return {
              ...prev,
              mods: nextMods,
              updatesCount: res.updatesCount ?? Object.keys(updMap).length,
              updatesChecked: res.checked ?? true,
              recommendedLoaderPack: res.recommendedLoaderPack || prev.recommendedLoaderPack,
            };
          });
          if (forceRefresh) {
            toast(
              "Update Check Complete",
              res.updatesCount ? `${res.updatesCount} update(s) available` : "All mods up to date"
            );
          }
        }
      } finally {
        setCheckingUpdates(false);
      }
    },
    [community]
  );

  // Run one non-blocking update check automatically when gameState loads without cached index
  useEffect(() => {
    if (gameState?.ok && !gameState.updatesChecked && !checkingUpdates) {
      handleCheckUpdates(false);
    }
  }, [gameState?.community, gameState?.updatesChecked]);

  const runTask = async (tag, fn) => {
    setBusy(tag);
    try {
      await fn();
    } catch (e) {
      toast("DeckyThunder Error", String(e?.message || e));
    } finally {
      setBusy("");
      setProgress(null);
    }
  };

  const handleUpdateUiPrefs = async (patch) => {
    const next = { ...uiPrefs, ...patch };
    setUiPrefsState(next);
    try {
      const res = await setUiPrefs(
        patch.showThumbnails !== undefined ? patch.showThumbnails : null,
        patch.viewMode !== undefined ? patch.viewMode : null,
        patch.autoSyncOnProfileSwitch !== undefined ? patch.autoSyncOnProfileSwitch : null,
        patch.includeDeprecated !== undefined ? patch.includeDeprecated : null,
        patch.showConfigEditor !== undefined ? patch.showConfigEditor : null,
        patch.gbMaxConcurrentDownloads !== undefined ? patch.gbMaxConcurrentDownloads : null
      );
      if (res?.ok && res.uiPrefs) setUiPrefsState((prev) => ({ ...prev, ...res.uiPrefs }));
    } catch {
      // keep optimistic UI state
    }
  };

  if (!boot) {
    return h(
      Screen,
      null,
      h(ScrollBody, null, h(DFL.Field, { label: "Loading DeckyThunder..." }))
    );
  }

  const games = boot.games || [];
  const headerBar =
    games.length > 0 &&
    h(
      "div",
      {
        style: {
          flexShrink: 0,
          display: "flex",
          gap: "12px",
          alignItems: "center",
          padding: "8px 2.8vw 4px",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        },
      },
      h(
        "div",
        { style: { flex: 2, minWidth: 0 } },
        h(DFL.DropdownItem, {
          label: "Game",
          rgOptions: games.map((g) => ({ data: g.community, label: g.displayName })),
          selectedOption: community,
          onChange: (o) =>
            runTask("hdr-game", async () => {
              await setLastCommunity(o.data);
              await loadAll(o.data);
            }),
        })
      ),
      h(
        "div",
        { style: { flex: 1, minWidth: 0 } },
        h(DFL.DropdownItem, {
          label: "Profile",
          rgOptions: (gameState?.profiles || ["Default"]).map((p) => ({ data: p, label: p })),
          selectedOption: gameState?.activeProfile || "Default",
          onChange: (o) =>
            runTask("hdr-prof", async () => {
              const r = await selectProfile(community, o.data);
              if (!r.ok) throw new Error(r.error);
              if (r.syncedLaunchOptions && r.appid) {
                setSteamLaunchOptions(r.appid, r.syncedLaunchOptions);
              }
              await loadAll(community);
            }),
        })
      )
    );

  if (games.length === 0) {
    return h(
      Screen,
      null,
      h(SettingsTab, {
        boot,
        community: "",
        uiPrefs,
        busy,
        runTask,
        onFullReload: () => loadAll(),
        onUpdateUiPrefs: handleUpdateUiPrefs,
      })
    );
  }

  return h(
    Screen,
    null,
    headerBar,
    h(ProgressBanner, { progress }),
    h(QueueSummaryBar, {
      queueState,
      onOpenDownloads: () => setTab("downloads"),
    }),
    h(
      "div",
      {
        className: "dt-tabs-wrap",
        style: {
          flex: 1,
          minHeight: 0,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        },
      },
      h(DFL.Tabs, {
        activeTab: tab,
        onShowTab: setTab,
        tabs: [
          {
            id: "installed",
            title: `Installed (${(gameState?.mods?.length || 0) + (gameState?.gbMods?.length || 0)})`,
            content: h(InstalledModsTab, {
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
              checkingUpdates,
              onCheckUpdates: handleCheckUpdates,
              onQueueChanged: refreshQueue,
            }),
          },
          {
            id: "browse",
            title: "Browse Mods",
            content: h(BrowseTab, {
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
              onQueueChanged: refreshQueue,
            }),
          },
          {
            id: "downloads",
            title:
              (queueState?.activeCount || 0) + (queueState?.queuedCount || 0) > 0
                ? `Downloads (${(queueState.activeCount || 0) + (queueState.queuedCount || 0)})`
                : "Downloads",
            content: h(DownloadsTab, {
              queueState,
              uiPrefs,
              onQueueAction: refreshQueue,
              onUpdateUiPrefs: handleUpdateUiPrefs,
            }),
          },
          {
            id: "profiles",
            title: "Profiles & Codes",
            content: h(ProfilesTab, {
              boot,
              community,
              gameState,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
            }),
          },
          {
            id: "logs",
            title: "Logs",
            content: h(LogsTab, {
              community,
              gameState,
            }),
          },
          {
            id: "settings",
            title: "Settings",
            content: h(SettingsTab, {
              boot,
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onFullReload: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
            }),
          },
        ],
      })
    )
  );
}

// --- 11_entry.js ---
export default definePlugin(() => {
  routerHook.addRoute(FULL_ROUTE, FullManagerPage, { exact: true });

  return {
    name: "DeckyThunder",
    titleView: h(
      "div",
      { className: window.DFL.staticClasses.Title },
      "DeckyThunder"
    ),
    content: h(SidebarContent, null),
    icon: h(ThunderIcon, null),
    onDismount() {
      routerHook.removeRoute(FULL_ROUTE);
    },
  };
});
