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
