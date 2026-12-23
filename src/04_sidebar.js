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
