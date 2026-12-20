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
const selectProfile = callable("select_profile");
const createProfile = callable("create_profile");
const deleteProfile = callable("delete_profile");
const browseMods = callable("browse_mods");
const installMod = callable("install_mod");
const updateAllMods = callable("update_all_mods");
const toggleMod = callable("toggle_mod");
const setAllModsEnabled = callable("set_all_mods_enabled");
const uninstallMod = callable("uninstall_mod");
const importProfileCode = callable("import_profile_code");
const exportProfileCode = callable("export_profile_code");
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
  padding-left: 18px !important;
  padding-right: 18px !important;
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
`;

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
        // Must call as a method on SteamClient.Apps so CefV8 receives the `this` object!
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
        // Must call directly on SteamClient.Apps (`this` binding required by CefV8)!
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

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function formatDownloads(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n || 0);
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
    {
      onCancel: closeModal,
      closeModal,
    },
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
    h(
      "pre",
      {
        style: {
          background: "rgba(0,0,0,0.45)",
          border: "1px solid rgba(255,255,255,0.16)",
          borderRadius: "6px",
          padding: "10px",
          fontSize: "12px",
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
          userSelect: "text",
          marginBottom: "10px",
        },
      },
      value
    ),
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

function showTextInput(opts) {
  window.DFL.showModal(h(TextInputModal, opts));
}

function showCodeModal(opts) {
  window.DFL.showModal(h(CodeDisplayModal, opts));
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
  const prep = await applySteamLaunch(community, profileName);
  if (!prep || !prep.ok) {
    throw new Error(prep?.error || "Failed to apply launch options");
  }
  const currentOpts = getCurrentSteamLaunchOptions(appid);
  if (currentOpts && !isModdedLaunchString(currentOpts)) {
    await saveVanillaBackup(String(appid), currentOpts);
  }
  setSteamLaunchOptions(appid, prep.launchOptions);
  return prep;
}

// ==================== Quick Access Menu (QAM) ====================
function SidebarContent() {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [boot, setBoot] = useState(null);
  const [community, setCommunity] = useState("");
  const [gameState, setGameState] = useState(null);
  const [busy, setBusy] = useState("");

  const loadAll = useCallback(async (requestedCommunity = null) => {
    const b = await getBootstrap();
    setBoot(b);
    if (!b || !b.ok) return;
    const chosen = requestedCommunity || b.activeCommunity || (b.games[0]?.community ?? "");
    setCommunity(chosen);
    if (chosen) {
      const gs = await getGameState(chosen);
      setGameState(gs);
    } else {
      setGameState(null);
    }
  }, []);

  useEffect(() => {
    loadAll();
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
                description: `${enabledCount} of ${mods.length} mods enabled`,
                disabled: !!busy || !community,
                rgOptions: profiles.map((p) => ({ data: p, label: p })),
                selectedOption: activeProfile,
                onChange: (opt) =>
                  withBusy("profile", async () => {
                    const r = await selectProfile(community, opt.data);
                    if (!r.ok) throw new Error(r.error);
                    await loadAll(community);
                    toast("Profile Selected", `${activeGame?.displayName || community}: ${opt.data}`);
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
                          await loadAll(community);
                          toast("Profile Created", `${r.activeProfile || trimmed}`);
                        });
                      },
                    }),
                },
                busy === "profile-create" ? "Creating..." : "New Profile"
              )
            ),
          ]
    ),

    community &&
      h(
        DFL.PanelSection,
        { title: "Steam Launch" },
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
              description: "Write profile launch args into Steam Properties",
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
              description: "Revert Steam Launch Options back to vanilla",
              onClick: () =>
                withBusy("vanilla", async () => {
                  const r = await restoreSteamLaunch(String(appid));
                  if (!r.ok) throw new Error(r.error);
                  setSteamLaunchOptions(appid, r?.restored || "");
                  await loadAll(community);
                  toast("Restored Vanilla Launch", activeGame?.displayName || community);
                }),
            },
            "Restore Vanilla Args"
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
                  const prep = await prepareLaunch(community, activeProfile);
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
            description: "Browse Thunderstore, manage mods & import/export profile codes",
            onClick: () => {
              DFL.Navigation?.Navigate?.(FULL_ROUTE);
              DFL.Navigation?.CloseSideMenus?.();
            },
          },
          "Open Full Mod Manager"
        )
      ),
      h(
        DFL.PanelSectionRow,
        null,
        h(DFL.Field, {
          label: "Shared r2modman Folder",
          description: boot.dataDir,
        })
      )
    )
  );
}

// ==================== Full-Page Manager ====================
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

function InstalledModsTab({ community, gameState, uiPrefs, busy, runTask, onRefresh, onUpdateUiPrefs }) {
  const DFL = window.DFL;
  const [filter, setFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");

  const mods = gameState?.mods || [];
  const profile = gameState?.activeProfile || "Default";
  const updatesCount = gameState?.updatesCount ?? mods.filter((m) => m.hasUpdate).length;
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";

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
                toast("Mod Updated", `${m.displayName} -> v${m.latestVersion}`);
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
            minWidth: compact ? "82px" : "90px",
            flex: compact ? "1 1 0" : "0 0 auto",
          },
          onClick: () =>
            confirmAction(
              "Uninstall Mod",
              `Remove ${m.displayName} (${m.name}) from profile "${profile}"? User config files will be preserved.`,
              "Uninstall",
              () =>
                runTask(`rm-${m.name}`, async () => {
                  const r = await uninstallMod(community, profile, m.name);
                  if (!r.ok) throw new Error(r.error);
                  toast("Mod Uninstalled", m.displayName);
                  await onRefresh();
                })
            ),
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
      updatesCount > 0 &&
        h(
          DFL.Field,
          {
            label: `${updatesCount} Mod Update${updatesCount === 1 ? "" : "s"} Available`,
            description: "Updates all outdated mods in this profile to their latest Thunderstore releases.",
            childrenContainerWidth: "fixed",
          },
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              disabled: !!busy,
              style: { width: "auto", minWidth: "130px", color: "#66c0f4" },
              onClick: () =>
                runTask("update-all", async () => {
                  toast("Updating Mods...", `Checking and updating ${updatesCount} mod(s)`);
                  const r = await updateAllMods(community, profile);
                  if (!r.ok) throw new Error(r.error);
                  toast(
                    "Update All Complete",
                    `${r.updatedCount || 0} mod(s) updated in "${profile}".`
                  );
                  await onRefresh();
                }),
            },
            busy === "update-all" ? "Updating..." : `Update All (${updatesCount})`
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
    )
  );
}

function BrowseTab({ community, gameState, uiPrefs, busy, runTask, onRefresh, onUpdateUiPrefs }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;
  const profile = gameState?.activeProfile || "Default";
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";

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
      if (!community) return;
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
          force
        );
        setCatalog(res);
      } catch (e) {
        setCatalog({ ok: false, error: String(e) });
      } finally {
        setLoading(false);
      }
    },
    [community, profile, sortBy, category, filterMode, showNsfw, viewMode, page, appliedQuery]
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
    loadCatalog(page, appliedQuery, false);
  }, [community, profile, sortBy, category, filterMode, showNsfw, viewMode, page, appliedQuery]);

  const items = catalog?.items || [];
  const categories = catalog?.categories || [];

  const triggerSearch = () => {
    setPage(1);
    setAppliedQuery(query);
  };

  const renderInstallButton = (item, fullWidth = false) => {
    const btnLabel =
      busy === `inst-${item.fullName}`
        ? "Installing..."
        : item.hasUpdate
        ? `Update (${item.latestVersion})`
        : item.installed
        ? "Reinstall"
        : "Install";

    return h(
      DFL.DialogButton,
      {
        disabled: !!busy,
        style: fullWidth ? { width: "100%" } : { minWidth: "128px" },
        onClick: () =>
          runTask(`inst-${item.fullName}`, async () => {
            const r = await installMod(community, profile, item.fullName, item.latestVersion);
            if (!r.ok) throw new Error(r.error);
            const count = r.installed?.length || 0;
            toast(
              "Installed",
              `${item.name} (+${Math.max(0, count - 1)} dependencies).${
                r.missing?.length ? ` Missing: ${r.missing.join(", ")}` : ""
              }`
            );
            await onRefresh();
            await loadCatalog(page, appliedQuery, false);
          }),
      },
      btnLabel
    );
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
      null,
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
                renderInstallButton(item, true)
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
              renderInstallButton(item, false)
            );
          }),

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

function ProfilesTab({ community, gameState, busy, runTask, onRefresh }) {
  const DFL = window.DFL;
  const profiles = gameState?.profiles || ["Default"];
  const activeProfile = gameState?.activeProfile || "Default";
  const appid = gameState?.appid || "";
  const launch = gameState?.launch;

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
                      `${r.profileName}: ${r.installed.length} installed, ${r.configsWritten} config files`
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
          label: `Export Active Profile ("${activeProfile}")`,
          description: "Uploads mods.yml + config files as an r2modman share code.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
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
                });
              }),
          },
          busy === "export-code" ? "Uploading..." : "Export Share Code"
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
              style: { display: "flex", gap: "8px" },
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
                      await onRefresh();
                    }),
                },
                "Select"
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
                      `Permanently delete profile "${p}" and its mods/configs?`,
                      "Delete",
                      () =>
                        runTask(`del-${p}`, async () => {
                          const r = await deleteProfile(community, p);
                          if (!r.ok) throw new Error(r.error);
                          toast("Profile Deleted", p);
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

function SettingsTab({ boot, community, uiPrefs, busy, runTask, onFullReload, onUpdateUiPrefs }) {
  const DFL = window.DFL;
  const candidates = boot?.dataDirCandidates || [];
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";

  return h(
    ScrollBody,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, "Display & Layout"),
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

function FullManagerPage() {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [boot, setBoot] = useState(null);
  const [community, setCommunity] = useState("");
  const [gameState, setGameState] = useState(null);
  const [uiPrefs, setUiPrefsState] = useState({ showThumbnails: true, viewMode: "list" });
  const [tab, setTab] = useState("installed");
  const [busy, setBusy] = useState("");

  const loadAll = useCallback(async (requestedCommunity = null) => {
    const b = await getBootstrap();
    setBoot(b);
    if (!b || !b.ok) return;
    if (b.uiPrefs) setUiPrefsState(b.uiPrefs);
    const chosen = requestedCommunity || b.activeCommunity || (b.games[0]?.community ?? "");
    setCommunity(chosen);
    if (chosen) {
      const gs = await getGameState(chosen);
      setGameState(gs);
    } else {
      setGameState(null);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const runTask = async (tag, fn) => {
    setBusy(tag);
    try {
      await fn();
    } catch (e) {
      toast("DeckyThunder Error", String(e?.message || e));
    } finally {
      setBusy("");
    }
  };

  const handleUpdateUiPrefs = async (patch) => {
    const next = { ...uiPrefs, ...patch };
    setUiPrefsState(next);
    try {
      const res = await setUiPrefs(
        patch.showThumbnails !== undefined ? patch.showThumbnails : null,
        patch.viewMode !== undefined ? patch.viewMode : null
      );
      if (res?.ok && res.uiPrefs) setUiPrefsState(res.uiPrefs);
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
              await selectProfile(community, o.data);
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
            title: `Installed (${gameState?.mods?.length || 0})`,
            content: h(InstalledModsTab, {
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
            }),
          },
          {
            id: "browse",
            title: "Browse Thunderstore",
            content: h(BrowseTab, {
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
            }),
          },
          {
            id: "profiles",
            title: "Profiles & Codes",
            content: h(ProfilesTab, {
              community,
              gameState,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
            }),
          },
          {
            id: "settings",
            title: "Settings",
            content: h(SettingsTab, {
              boot,
              community,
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
