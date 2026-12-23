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
