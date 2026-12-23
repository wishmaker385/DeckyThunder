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
